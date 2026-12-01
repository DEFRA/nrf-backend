import SftpClient from 'ssh2-sftp-client'

import { createHostVerifier } from '../common/helpers/sscl/host-key.js'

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
  const client = new SftpClient()
  // The library closes a connection that fails to open, so only an open one
  // needs ending
  await client.connect({
    host,
    port,
    username,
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
