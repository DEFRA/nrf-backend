import { fromBase64 } from './sscl-test-helpers.js'

const sftpPort = 22
const sftpTimeoutMs = 10000
const maxFileBytes = 20 * 1024 * 1024

/**
 * The fake SSCL service's settings from the environment: the keys from the
 * env file the sscl-keys service writes, the rest from the compose service.
 * @param {NodeJS.ProcessEnv} env
 * @returns {Parameters<typeof import('./fake-sscl-service.js').createFakeSsclService>[0]}
 */
export function fakeSsclSettingsFrom(env) {
  /**
   * @param {string} name
   */
  const required = (name) => {
    const value = env[name]
    if (!value) {
      throw new Error(`${name} is not set`)
    }
    return value
  }
  /**
   * @param {string} name
   */
  const key = (name) => fromBase64(required(name))

  return {
    sftp: {
      connection: {
        host: required('FAKE_SSCL_SFTP_HOST'),
        port: sftpPort,
        hostKey: key('FAKE_SSCL_SFTP_HOST_KEY'),
        privateKey: key('FAKE_SSCL_SFTP_PRIVATE_KEY'),
        timeoutMs: sftpTimeoutMs
      },
      pushUser: required('FAKE_SSCL_PUSH_USER'),
      pushFolder: required('FAKE_SSCL_PUSH_FOLDER'),
      pullUser: required('FAKE_SSCL_PULL_USER'),
      pullFolder: required('FAKE_SSCL_PULL_FOLDER')
    },
    keys: {
      encryptionPrivateKey: key('FAKE_SSCL_ENCRYPTION_PRIVATE_KEY'),
      encryptionPassphrase: required('FAKE_SSCL_ENCRYPTION_PASSPHRASE'),
      signingPrivateKey: key('FAKE_SSCL_SIGNING_PRIVATE_KEY'),
      signingPassphrase: required('FAKE_SSCL_SIGNING_PASSPHRASE'),
      nrfPublicKey: key('FAKE_SSCL_NRF_PUBLIC_KEY')
    },
    maxFileBytes,
    fault: env.FAKE_SSCL_FAULT || undefined
  }
}
