import { generatePgpTestKeys } from './pgp-test-keys.js'
import { generateSshTestKeyPair } from './ssh-test-keys.js'

/**
 * @param {string} text
 */
const toBase64 = (text) => Buffer.from(text).toString('base64')

/**
 * @param {Record<string, string | number>} values
 */
const envFile = (values) =>
  Object.entries(values)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n') + '\n'

/**
 * Throwaway SSH and PGP keys for the local stand-ins for SSCL: the sscl-sftp
 * container (MOVEit) and the fake-sscl container (SSCL's side). Local use
 * only: never use these keys anywhere else.
 *
 * Returns the files to write to compose/sscl-sftp/keys, by name:
 * - ssh_host_ed25519_key: sscl-sftp's SSH host key
 * - backend.pub, fake-sscl.pub: SSH client keys sscl-sftp accepts
 * - backend.env: the backend's SSCL settings
 * - fake-sscl.env: fake-sscl's settings
 * @returns {Promise<Record<string, string>>}
 */
export async function generateLocalSsclKeys() {
  const host = generateSshTestKeyPair()
  const backendClient = generateSshTestKeyPair()
  const fakeSsclClient = generateSshTestKeyPair()
  const pgp = await generatePgpTestKeys()

  return {
    ssh_host_ed25519_key: host.private,
    // One key per line: sscl-sftp joins them into authorized_keys.
    'backend.pub': `${backendClient.public}\n`,
    'fake-sscl.pub': `${fakeSsclClient.public}\n`,
    'fake-sscl.env': envFile({
      FAKE_SSCL_SFTP_HOST_KEY: toBase64(host.public),
      FAKE_SSCL_SFTP_PRIVATE_KEY: toBase64(fakeSsclClient.private),
      FAKE_SSCL_ENCRYPTION_PRIVATE_KEY: toBase64(pgp.ssclEncryption.privateKey),
      FAKE_SSCL_ENCRYPTION_PASSPHRASE: pgp.ssclEncryption.passphrase,
      FAKE_SSCL_SIGNING_PRIVATE_KEY: toBase64(pgp.ssclSigning.privateKey),
      FAKE_SSCL_SIGNING_PASSPHRASE: pgp.ssclSigning.passphrase,
      FAKE_SSCL_NRF_PUBLIC_KEY: toBase64(pgp.nrf.publicKey)
    }),
    'backend.env': envFile({
      SSCL_SFTP_HOST: 'sscl-sftp',
      SSCL_SFTP_PORT: 22,
      SSCL_SFTP_HOST_KEY: toBase64(host.public),
      SSCL_SFTP_PRIVATE_KEY: toBase64(backendClient.private),
      SSCL_SFTP_PUBLIC_KEY: toBase64(backendClient.public),
      SSCL_PGP_NRF_PRIVATE_KEY: toBase64(pgp.nrf.privateKey),
      SSCL_PGP_NRF_PASSPHRASE: pgp.nrf.passphrase,
      SSCL_PGP_NRF_PUBLIC_KEY: toBase64(pgp.nrf.publicKey),
      SSCL_PGP_SSCL_ENCRYPTION_PUBLIC_KEY: toBase64(
        pgp.ssclEncryption.publicKey
      ),
      SSCL_PGP_SSCL_SIGNING_PUBLIC_KEY: toBase64(pgp.ssclSigning.publicKey)
    })
  }
}
