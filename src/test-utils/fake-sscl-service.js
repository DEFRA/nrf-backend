import path from 'node:path'
import SftpClient from 'ssh2-sftp-client'

import { createLogger } from '../common/helpers/logging/logger.js'
import { createHostVerifier } from '../common/helpers/sscl/host-key.js'
import { partialSuffix } from '../services/sftp/partial-suffix.js'
import { withSftpSession } from '../services/sftp/sftp-client.js'
import {
  buildReply,
  checkPushedFilename,
  fakeSsclReplyFaults,
  receivePushedFile
} from './fake-sscl.js'

const logger = createLogger()

/** Faults the service adds to those buildReply makes. */
export const fakeSsclServiceFaults = {
  noReply: 'no-reply',
  slowReply: 'slow-reply'
}

export const fakeSsclFaults = new Set([
  ...Object.values(fakeSsclReplyFaults),
  ...Object.values(fakeSsclServiceFaults)
])

/**
 * @param {string | undefined} fault - one of fakeSsclFaults, or undefined for none
 */
const assertKnownFault = (fault) => {
  if (fault !== undefined && !fakeSsclFaults.has(fault)) {
    throw new Error(`Unknown fake SSCL fault ${fault}`)
  }
}

/**
 * @typedef {import('../services/sftp/sftp-client.js').SftpSession} SftpSession
 * @typedef {import('../services/sftp/sftp-client.js').SftpFile} SftpFile
 */

/**
 * @typedef {{
 *   connection: Omit<import('../services/sftp/sftp-client.js').SftpConnectionSettings, 'username'>,
 *   pushUser: string,
 *   pushFolder: string,
 *   pullUser: string,
 *   pullFolder: string
 * }} FakeSsclSftpSettings
 */

/**
 * @typedef {{
 *   filename: string,
 *   receivedAt: string,
 *   size: number,
 *   accepted: boolean,
 *   problems: string[],
 *   replyFilename?: string
 * }} FakeSsclRecord
 */

/**
 * @param {number} ms
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * SSCL's side of the exchange over a real SFTP server, for the local
 * fake-sscl container: picks up what NRF pushes, checks it with the fake SSCL
 * rules, takes it out of the push folder as MOVEit does, and puts a reply in
 * the pull folder.
 * @param {{
 *   sftp: FakeSsclSftpSettings,
 *   keys: import('./fake-sscl.js').FakeSsclKeys,
 *   maxFileBytes: number,
 *   fault?: string,
 *   slowReplyMs?: number,
 *   now?: () => Date
 * }} params
 */
export function createFakeSsclService({
  sftp,
  keys,
  maxFileBytes,
  fault,
  slowReplyMs = 30000,
  now = () => new Date()
}) {
  assertKnownFault(fault)
  /** @type {FakeSsclRecord[]} */
  const records = []
  const archivedNames = new Set()
  let currentFault = fault

  /**
   * @template T
   * @param {{ direction: 'push' | 'pull', work: (session: SftpSession) => Promise<T> }} params
   */
  const asUser = ({ direction, work }) =>
    withSftpSession({
      settings: {
        ...sftp.connection,
        username: direction === 'push' ? sftp.pushUser : sftp.pullUser
      },
      work
    })

  /**
   * Works on the pull folder with a plain SFTP client, which unlike NRF's
   * accepts any file name, so the fake can send names NRF must refuse.
   * @template T
   * @param {(client: SftpClient) => Promise<T>} work
   * @returns {Promise<T>}
   */
  const inPullFolderWithAnyName = async (work) => {
    const client = new SftpClient()
    const { host, port, privateKey, hostKey, timeoutMs } = sftp.connection
    await client.connect({
      host,
      port,
      username: sftp.pullUser,
      privateKey,
      hostVerifier: createHostVerifier(hostKey),
      readyTimeout: timeoutMs
    })
    try {
      return await work(client)
    } finally {
      await client.end()
    }
  }

  /**
   * @param {{ filename: string, data: Buffer }} reply
   */
  const putReply = (reply) =>
    currentFault === fakeSsclReplyFaults.oddName
      ? inPullFolderWithAnyName((client) =>
          client.put(
            reply.data,
            path.posix.join(sftp.pullFolder, reply.filename)
          )
        )
      : asUser({
          direction: 'pull',
          work: (session) =>
            session.upload({ folder: sftp.pullFolder, ...reply })
        })

  /**
   * @param {{ about: string }} params
   * @returns {Promise<string | undefined>} the reply's name, if one was sent
   */
  const sendReply = async ({ about }) => {
    if (currentFault === fakeSsclServiceFaults.noReply) {
      return undefined
    }
    if (currentFault === fakeSsclServiceFaults.slowReply) {
      await wait(slowReplyMs)
    }
    const reply = await buildReply({
      about,
      time: now(),
      keys,
      maxFileBytes,
      fault: currentFault
    })
    await putReply(reply)
    return reply.filename
  }

  /**
   * Checks a file without downloading one too large to accept.
   * @param {{ session: SftpSession, file: SftpFile }} params
   */
  const checkFile = async ({ session, file }) => {
    if (file.size > maxFileBytes) {
      return {
        accepted: false,
        problems: [
          ...checkPushedFilename({ filename: file.name, archivedNames }),
          `File is over ${maxFileBytes} bytes`
        ]
      }
    }
    const data = await session.download({
      folder: sftp.pushFolder,
      filename: file.name,
      maxBytes: maxFileBytes
    })
    return receivePushedFile({
      filename: file.name,
      data,
      keys,
      maxFileBytes,
      archivedNames
    })
  }

  /**
   * Records a pushed file, then takes it out of the push folder, so a failure
   * part way never loses a file that was not recorded.
   * @param {{ session: SftpSession, file: SftpFile }} params
   * @returns {Promise<FakeSsclRecord>}
   */
  const takeFile = async ({ session, file }) => {
    const { accepted, problems } = await checkFile({ session, file })
    archivedNames.add(file.name)
    const entry = {
      filename: file.name,
      receivedAt: now().toISOString(),
      size: file.size,
      accepted,
      problems
    }
    records.push(entry)
    await session.remove({ folder: sftp.pushFolder, filename: file.name })
    return entry
  }

  /**
   * @param {SftpSession} session
   * @returns {Promise<FakeSsclRecord[]>}
   */
  const takePushedFiles = async (session) => {
    const files = (await session.list(sftp.pushFolder)).filter(
      (file) => !file.name.endsWith(partialSuffix)
    )
    const taken = []
    for (const file of files) {
      taken.push(await takeFile({ session, file }))
    }
    return taken
  }

  return {
    records: () => [...records],
    fault: () => currentFault,
    /**
     * @param {string | undefined} next - one of fakeSsclFaults, or undefined for none
     */
    setFault(next) {
      assertKnownFault(next)
      currentFault = next
    },

    /** Puts one reply in the pull folder, as if SSCL had sent NRF a file. */
    sendStartupReply: () => sendReply({ about: 'startup' }),

    /**
     * Takes every complete file out of the push folder and replies to each
     * accepted one. Skips `.part` files, which NRF is still uploading. A reply
     * that fails is logged and the others are still sent.
     * @returns {Promise<FakeSsclRecord[]>} what was received this time
     */
    async processPushFolder() {
      const received = await asUser({
        direction: 'push',
        work: takePushedFiles
      })
      for (const entry of received.filter(({ accepted }) => accepted)) {
        try {
          entry.replyFilename = await sendReply({
            about: entry.filename.replace(/\.dat\.pgp$/, '')
          })
        } catch (error) {
          logger.error(error, `Fake SSCL could not reply to ${entry.filename}`)
        }
      }
      return received
    },

    /**
     * Removes every file from the pull folder, for example a faulty reply
     * NRF will never take, whatever its name.
     * @returns {Promise<string[]>} the names removed
     */
    clearPullFolder: () =>
      inPullFolderWithAnyName(async (client) => {
        const entries = await client.list(sftp.pullFolder)
        const names = entries
          .filter((entry) => entry.type === '-')
          .map((entry) => entry.name)
        for (const name of names) {
          await client.delete(path.posix.join(sftp.pullFolder, name))
        }
        return names
      })
  }
}
