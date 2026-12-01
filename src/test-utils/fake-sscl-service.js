import { setTimeout as wait } from 'node:timers/promises'

import { createLogger } from '../common/helpers/logging/logger.js'
import { partialSuffix } from '../services/sftp/partial-suffix.js'
import {
  buildReply,
  checkPushedFilename,
  fakeSsclReplyFaults,
  receivePushedFile,
  ssclPushFilenamePattern
} from './fake-sscl.js'
import { createFakeSsclFolders } from './fake-sscl-folders.js'

const logger = createLogger()

/** Faults the service adds to those buildReply makes. */
export const fakeSsclServiceFaults = {
  noReply: 'no-reply',
  /** Holds up taking later files too, as replies are sent one at a time. */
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
 *   sftp: import('../services/sftp/sftp-transport.js').SftpTransportSettings,
 *   keys: import('./fake-sscl.js').FakeSsclKeys,
 *   maxFileBytes: number,
 *   fault?: string,
 *   slowReplyMs?: number,
 *   now?: () => Date
 * }} FakeSsclServiceParams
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
 * @typedef {ReturnType<typeof createFakeSsclService>} FakeSsclService
 */

/**
 * SSCL's side of the exchange over a real SFTP server, for the local
 * fake-sscl container: picks up what NRF pushes, checks it with the fake SSCL
 * rules, takes it out of the push folder as MOVEit does, and puts a reply in
 * the pull folder.
 * @param {FakeSsclServiceParams} params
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
  const folders = createFakeSsclFolders(sftp)
  /** @type {FakeSsclRecord[]} */
  const records = []
  const archivedNames = new Set()
  let currentFault = fault

  /**
   * @param {{ about: string }} params
   * @returns {Promise<string | undefined>} the reply's name, if one was sent
   */
  const sendReply = async ({ about }) => {
    // Read once, as the fault can be changed while a reply is being sent.
    const replyFault = currentFault
    if (replyFault === fakeSsclServiceFaults.noReply) {
      return undefined
    }
    if (replyFault === fakeSsclServiceFaults.slowReply) {
      await wait(slowReplyMs)
    }
    const reply = await buildReply({
      about,
      time: now(),
      keys,
      maxFileBytes,
      fault: replyFault
    })
    await (replyFault === fakeSsclReplyFaults.oddName
      ? folders.putReplyWithAnyName(reply)
      : folders.putReply(reply))
    return reply.filename
  }

  /**
   * Checks a file, without downloading one too large to accept or one with a
   * bad name, which may not be safe to download.
   * @param {{ session: SftpSession, file: SftpFile }} params
   * @returns {Promise<Pick<FakeSsclRecord, 'accepted' | 'problems'>>}
   */
  const checkFile = async ({ session, file }) => {
    const problems = checkPushedFilename({ filename: file.name, archivedNames })
    if (file.size > maxFileBytes) {
      problems.push(`File is over ${maxFileBytes} bytes`)
      return { accepted: false, problems }
    }
    if (!ssclPushFilenamePattern.test(file.name)) {
      return { accepted: false, problems }
    }
    const data = await session.download({
      folder: sftp.pushFolder,
      filename: file.name,
      maxBytes: maxFileBytes,
      size: file.size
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
   * Takes a pushed file out of the push folder, then records it, so a file
   * that could not be removed is checked again and recorded only once.
   * @param {{ session: SftpSession, file: SftpFile }} params
   * @returns {Promise<FakeSsclRecord>}
   */
  const takeFile = async ({ session, file }) => {
    const { accepted, problems } = await checkFile({ session, file })
    await (ssclPushFilenamePattern.test(file.name)
      ? session.remove({ folder: sftp.pushFolder, filename: file.name })
      : folders.removePushedFileWithAnyName(file.name))
    archivedNames.add(file.name)
    const entry = {
      filename: file.name,
      receivedAt: now().toISOString(),
      size: file.size,
      accepted,
      problems
    }
    records.push(entry)
    return entry
  }

  /**
   * A file that cannot be taken is left, and the others are still taken.
   * @param {SftpSession} session
   * @returns {Promise<FakeSsclRecord[]>}
   */
  const takePushedFiles = async (session) => {
    const files = (await session.list(sftp.pushFolder)).filter(
      (file) => !file.name.endsWith(partialSuffix)
    )
    const taken = []
    for (const file of files) {
      try {
        taken.push(await takeFile({ session, file }))
      } catch (error) {
        logger.error(error, `Fake SSCL could not take ${file.name}`)
      }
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
      const received = await folders.inPushFolder(takePushedFiles)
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
    clearPullFolder: folders.clearPullFolder
  }
}
