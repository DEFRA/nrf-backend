import path from 'node:path'
import SftpClient from 'ssh2-sftp-client'

import { createLogger } from '../common/helpers/logging/logger.js'
import { withTimeout } from '../common/helpers/with-timeout.js'
import { createHostVerifier } from '../common/helpers/sscl/host-key.js'

const logger = createLogger()

/** Covers connecting and all the work, where readyTimeout covers sign-in only. */
const sessionLimitMs = 15000

/** The library's defaults write to the console. */
const quietEvents = {
  error: (error) => logger.warn(error, 'Plain SFTP connection error'),
  end: () => {},
  close: () => {}
}

/**
 * @typedef {import('../services/sftp/sftp-client.js').SftpConnectionSettings} SftpConnectionSettings
 */

/**
 * Runs work with the plain SFTP library rather than an SFTP session, which
 * refuses unsafe names such as the fake SSCL's reply with spaces in its name.
 * @template T
 * @param {{ settings: SftpConnectionSettings, work: (client: SftpClient) => Promise<T> }} params
 * @returns {Promise<T>}
 */
export async function withPlainSftpClient({ settings, work }) {
  const { host, port, username, privateKey, hostKey, timeoutMs } = settings
  const client = new SftpClient('plain-sftp', quietEvents)

  const runSession = async () => {
    try {
      await client.connect({
        host,
        port,
        username,
        privateKey,
        hostVerifier: createHostVerifier(hostKey),
        readyTimeout: timeoutMs
      })
    } catch (error) {
      // The library leaves the connection open if sign-in works but the SFTP
      // session does not
      client.client.destroy()
      throw error
    }
    try {
      return await work(client)
    } finally {
      await client
        .end()
        .catch((error) => logger.error(error, 'Plain SFTP disconnect failed'))
    }
  }

  return withTimeout({
    timeoutMs: sessionLimitMs,
    work: runSession,
    makeError: () =>
      new Error(`Plain SFTP session timed out after ${sessionLimitMs}ms`),
    onTimeout: () => client.client.destroy()
  })
}

/**
 * Removes every file in a folder, whatever its name.
 * @param {{ client: SftpClient, folder: string }} params
 * @returns {Promise<string[]>} the names removed
 */
export async function emptySftpFolder({ client, folder }) {
  const entries = await client.list(folder)
  const filenames = entries
    .filter((entry) => entry.type === '-')
    .map((entry) => entry.name)
  for (const filename of filenames) {
    await client.delete(path.posix.join(folder, filename), true)
  }
  return filenames
}
