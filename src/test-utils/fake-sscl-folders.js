import path from 'node:path'

import { withSftpSession } from '../services/sftp/sftp-client.js'
import { withPlainSftpClient } from './plain-sftp-client.js'

/**
 * @typedef {import('../services/sftp/sftp-client.js').SftpSession} SftpSession
 * @typedef {import('../services/sftp/sftp-transport.js').SsclFile} SsclFile
 * @typedef {import('../services/sftp/sftp-transport.js').SftpTransportSettings} SftpTransportSettings
 */

/**
 * The fake SSCL's access to the push and pull folders.
 * @param {SftpTransportSettings} sftp
 */
export function createFakeSsclFolders({
  connection,
  pushUser,
  pushFolder,
  pullUser,
  pullFolder
}) {
  const push = { ...connection, username: pushUser }
  const pull = { ...connection, username: pullUser }

  return {
    /**
     * @template T
     * @param {(session: SftpSession) => Promise<T>} work
     * @returns {Promise<T>}
     */
    inPushFolder: (work) =>
      withSftpSession({
        settings: push,
        work
      }),

    /**
     * @param {string} filename
     */
    removePushedFileWithAnyName: (filename) =>
      withPlainSftpClient({
        settings: push,
        work: (client) =>
          client.delete(path.posix.join(pushFolder, filename), true)
      }),

    /**
     * @param {SsclFile} reply
     */
    putReply: (reply) =>
      withSftpSession({
        settings: pull,
        work: (session) => session.upload({ folder: pullFolder, ...reply })
      }),

    /**
     * @param {SsclFile} reply
     */
    putReplyWithAnyName: ({ filename, data }) =>
      withPlainSftpClient({
        settings: pull,
        work: (client) =>
          client.put(data, path.posix.join(pullFolder, filename))
      }),

    /**
     * @returns {Promise<string[]>} the names removed
     */
    clearPullFolder: () =>
      withPlainSftpClient({
        settings: pull,
        work: async (client) => {
          const entries = await client.list(pullFolder)
          const names = entries
            .filter((entry) => entry.type === '-')
            .map((entry) => entry.name)
          for (const name of names) {
            await client.delete(path.posix.join(pullFolder, name), true)
          }
          return names
        }
      })
  }
}
