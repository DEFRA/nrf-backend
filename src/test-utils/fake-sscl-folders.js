import path from 'node:path'

import { withSftpSession } from '../services/sftp/sftp-client.js'
import { emptySftpFolder, withPlainSftpClient } from './plain-sftp-client.js'

/**
 * @typedef {import('../services/sftp/sftp-client.js').SftpSession} SftpSession
 * @typedef {import('../services/sftp/sftp-transport.js').SsclFile} SsclFile
 * @typedef {import('../services/sftp/sftp-transport.js').SftpTransportSettings} SftpTransportSettings
 */

/**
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
        work: (client) => emptySftpFolder({ client, folder: pullFolder })
      })
  }
}
