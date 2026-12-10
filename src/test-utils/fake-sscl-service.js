import { setTimeout as wait } from 'node:timers/promises'

import { createLogger } from '../common/helpers/logging/logger.js'
import { buildReply, fakeSsclReplyFaults } from './fake-sscl.js'
import { createFakeSsclFolders } from './fake-sscl-folders.js'
import { createFakeSsclInbox } from './fake-sscl-inbox.js'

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
 * @typedef {import('./fake-sscl-inbox.js').FakeSsclRecord} FakeSsclRecord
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
  const inbox = createFakeSsclInbox({
    folders,
    pushFolder: sftp.pushFolder,
    keys,
    maxFileBytes,
    now
  })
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

  return {
    records: inbox.records,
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
     * accepted one. A reply that fails is logged and the others are still sent.
     * @returns {Promise<FakeSsclRecord[]>} what was received this time
     */
    async processPushFolder() {
      const received = await inbox.takePushedFiles()
      for (const entry of received.filter(({ accepted }) => accepted)) {
        try {
          entry.replyFilename = await sendReply({
            about: entry.filename.replace(/\.dat\.pgp$/, '')
          })
        } catch (error) {
          logger.error(
            error,
            `Fake SSCL could not reply to ${JSON.stringify(entry.filename)}`
          )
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
