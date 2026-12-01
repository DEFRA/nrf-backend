import {
  chmod,
  chown,
  readFile,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import path from 'node:path'

import { toBase64 } from './base64.js'
import { generatePgpTestKeyPair } from './pgp-test-keys.js'
import { generateSshTestKeyPair } from './ssh-test-keys.js'

/**
 * @typedef {{
 *   ssh_host_ed25519_key: string,
 *   'backend.pub': string,
 *   'fake-sscl.pub': string,
 *   'fake-sscl.env': string,
 *   'backend.env': string
 * }} LocalSsclKeyFiles
 */

// Raise this when what any file holds changes (a setting added or renamed, a
// key type), so machines with older keys get new ones.
const keysVersion = 1
const versionLine = `# local-sscl-keys v${keysVersion}`
const envFileNames = ['backend.env', 'fake-sscl.env']
// Written last, so its presence means an earlier run finished.
const doneFile = 'backend.env'
const keyFileNames = [
  'ssh_host_ed25519_key',
  'backend.pub',
  'fake-sscl.pub',
  'fake-sscl.env',
  doneFile
]
// sshd in sscl-sftp refuses a host private key not owned by root.
const rootOwnedFile = 'ssh_host_ed25519_key'
// sscl-sftp reads the public keys as another user.
const publicFileMode = 0o644
const privateFileMode = 0o600

/**
 * @param {Record<string, string>} values
 */
const envFile = (values) =>
  [
    versionLine,
    ...Object.entries(values).map(([name, value]) => `${name}=${value}`)
  ].join('\n') + '\n'

/**
 * @param {string} file
 */
const isFile = (file) =>
  stat(file).then(
    (found) => found.isFile(),
    () => false
  )

/**
 * @param {string} file
 */
const isCurrentVersion = async (file) => {
  const [firstLine] = (await readFile(file, 'utf8')).split('\n')
  return firstLine === versionLine
}

/**
 * True when an earlier run finished and wrote what this version writes.
 * @param {string} dir
 */
const hasCurrentKeys = async (dir) => {
  const present = await Promise.all(
    keyFileNames.map((name) => isFile(path.join(dir, name)))
  )
  if (!present.every(Boolean)) {
    return false
  }
  const current = await Promise.all(
    envFileNames.map((name) => isCurrentVersion(path.join(dir, name)))
  )
  return current.every(Boolean)
}

/**
 * Throwaway SSH and PGP keys for the local stand-ins for SSCL: the sscl-sftp
 * container (MOVEit) and the fake-sscl container (SSCL's side). Local use
 * only: never use these keys anywhere else.
 *
 * - ssh_host_ed25519_key: sscl-sftp's SSH host key
 * - backend.pub, fake-sscl.pub: SSH client keys sscl-sftp accepts
 * - backend.env: the backend's SSCL keys
 * - fake-sscl.env: fake-sscl's keys
 * @returns {Promise<LocalSsclKeyFiles>}
 */
export async function generateLocalSsclKeys() {
  const host = generateSshTestKeyPair()
  const backendClient = generateSshTestKeyPair()
  const fakeSsclClient = generateSshTestKeyPair()
  const [nrf, ssclEncryption, ssclSigning] = await Promise.all([
    generatePgpTestKeyPair('NRF local'),
    generatePgpTestKeyPair('SSCL local encryption'),
    generatePgpTestKeyPair('SSCL local signing')
  ])

  return {
    ssh_host_ed25519_key: host.private,
    // One key per line: sscl-sftp joins them into authorized_keys.
    'backend.pub': `${backendClient.public}\n`,
    'fake-sscl.pub': `${fakeSsclClient.public}\n`,
    'fake-sscl.env': envFile({
      FAKE_SSCL_SFTP_HOST_KEY: toBase64(host.public),
      FAKE_SSCL_SFTP_PRIVATE_KEY: toBase64(fakeSsclClient.private),
      FAKE_SSCL_ENCRYPTION_PRIVATE_KEY: toBase64(ssclEncryption.privateKey),
      FAKE_SSCL_ENCRYPTION_PASSPHRASE: ssclEncryption.passphrase,
      FAKE_SSCL_SIGNING_PRIVATE_KEY: toBase64(ssclSigning.privateKey),
      FAKE_SSCL_SIGNING_PASSPHRASE: ssclSigning.passphrase,
      FAKE_SSCL_NRF_PUBLIC_KEY: toBase64(nrf.publicKey)
    }),
    'backend.env': envFile({
      SSCL_SFTP_HOST_KEY: toBase64(host.public),
      SSCL_SFTP_PRIVATE_KEY: toBase64(backendClient.private),
      SSCL_SFTP_PUBLIC_KEY: toBase64(backendClient.public),
      SSCL_PGP_NRF_PRIVATE_KEY: toBase64(nrf.privateKey),
      SSCL_PGP_NRF_PASSPHRASE: nrf.passphrase,
      SSCL_PGP_NRF_PUBLIC_KEY: toBase64(nrf.publicKey),
      SSCL_PGP_SSCL_ENCRYPTION_PUBLIC_KEY: toBase64(ssclEncryption.publicKey),
      SSCL_PGP_SSCL_SIGNING_PUBLIC_KEY: toBase64(ssclSigning.publicKey)
    })
  }
}

/**
 * Writes the keys from generateLocalSsclKeys into a folder, unless an earlier
 * run of this version already did. Public keys are readable by all, the rest by the owner only.
 * @param {{ dir: string }} params
 * @returns {Promise<boolean>} false when the keys were already there
 */
export async function writeLocalSsclKeys({ dir }) {
  if (await hasCurrentKeys(dir)) {
    return false
  }

  const files = await generateLocalSsclKeys()
  const tmpName = `${doneFile}.tmp`
  // Clears older keys, a run that died part way, and folders Docker made at mount paths.
  await Promise.all(
    [...keyFileNames, tmpName].map((name) =>
      rm(path.join(dir, name), { recursive: true, force: true })
    )
  )

  // Run as root on a folder the developer owns (Linux, WSL), hand the files
  // over so containers running as the developer can read them.
  const { uid, gid } = await stat(dir)
  const handOver = process.getuid?.() === 0 && uid !== 0
  /** @param {{ name: string, content: string, writeAs?: string }} params */
  const write = async ({ name, content, writeAs = name }) => {
    const file = path.join(dir, writeAs)
    const mode = name.endsWith('.pub') ? publicFileMode : privateFileMode
    // Created with its mode, so a private key is never readable by others,
    // then set again, as the umask can reduce it.
    await writeFile(file, content, { mode })
    await chmod(file, mode)
    if (handOver && name !== rootOwnedFile) {
      await chown(file, uid, gid)
    }
    return file
  }

  const { [doneFile]: done, ...rest } = files
  await Promise.all(
    Object.entries(rest).map(([name, content]) => write({ name, content }))
  )
  const tmp = await write({ name: doneFile, content: done, writeAs: tmpName })
  await rename(tmp, path.join(dir, doneFile))
  return true
}
