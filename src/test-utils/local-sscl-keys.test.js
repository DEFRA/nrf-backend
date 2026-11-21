import ssh2 from 'ssh2'

import { generateLocalSsclKeys } from './local-sscl-keys.js'
import { decryptAndVerify, encryptAndSign } from '../common/helpers/sscl/pgp.js'

const parseEnv = (text) =>
  Object.fromEntries(
    text
      .trim()
      .split('\n')
      .map((line) => {
        const at = line.indexOf('=')
        return [line.slice(0, at), line.slice(at + 1)]
      })
  )

const fromBase64 = (value) => Buffer.from(value, 'base64').toString()
const maxDecompressedBytes = 1024

describe('generateLocalSsclKeys', { timeout: 20000 }, () => {
  let files
  let backend
  let fakeSscl

  beforeAll(async () => {
    files = await generateLocalSsclKeys()
    backend = parseEnv(files['backend.env'])
    fakeSscl = parseEnv(files['fake-sscl.env'])
  })

  it('points the backend at the local sscl-sftp container', () => {
    expect(backend).toMatchObject({
      SSCL_SFTP_HOST: 'sscl-sftp',
      SSCL_SFTP_PORT: '22'
    })
  })

  it('gives the backend and fake-sscl the host key sscl-sftp uses', () => {
    const host = ssh2.utils.parseKey(files.ssh_host_ed25519_key)
    const hostPublic = host.getPublicSSH().toString('base64')

    for (const env of [
      backend.SSCL_SFTP_HOST_KEY,
      fakeSscl.FAKE_SSCL_SFTP_HOST_KEY
    ]) {
      expect(fromBase64(env)).toContain(hostPublic)
    }
  })

  it.each([
    ['backend', 'backend.pub', () => backend.SSCL_SFTP_PRIVATE_KEY],
    ['fake-sscl', 'fake-sscl.pub', () => fakeSscl.FAKE_SSCL_SFTP_PRIVATE_KEY]
  ])(
    "authorises the %s's SSH client key on sscl-sftp",
    (_who, publicFile, privateKey) => {
      const client = ssh2.utils.parseKey(fromBase64(privateKey()))
      const authorised = ssh2.utils.parseKey(files[publicFile])

      expect(authorised.getPublicSSH()).toEqual(client.getPublicSSH())
      // sscl-sftp joins the .pub files into authorized_keys.
      expect(files[publicFile]).toMatch(/\n$/)
    }
  )

  it('lets fake-sscl read what the backend sends', async () => {
    const sent = await encryptAndSign({
      data: Buffer.from('to SSCL'),
      encryptionKey: fromBase64(backend.SSCL_PGP_SSCL_ENCRYPTION_PUBLIC_KEY),
      signingKey: fromBase64(backend.SSCL_PGP_NRF_PRIVATE_KEY),
      passphrase: backend.SSCL_PGP_NRF_PASSPHRASE
    })

    const received = await decryptAndVerify({
      data: sent,
      decryptionKey: fromBase64(fakeSscl.FAKE_SSCL_ENCRYPTION_PRIVATE_KEY),
      passphrase: fakeSscl.FAKE_SSCL_ENCRYPTION_PASSPHRASE,
      verificationKey: fromBase64(fakeSscl.FAKE_SSCL_NRF_PUBLIC_KEY),
      maxDecompressedBytes
    })

    expect(received.toString()).toBe('to SSCL')
  })

  it('lets the backend read what fake-sscl replies', async () => {
    const reply = await encryptAndSign({
      data: Buffer.from('from SSCL'),
      encryptionKey: fromBase64(fakeSscl.FAKE_SSCL_NRF_PUBLIC_KEY),
      signingKey: fromBase64(fakeSscl.FAKE_SSCL_SIGNING_PRIVATE_KEY),
      passphrase: fakeSscl.FAKE_SSCL_SIGNING_PASSPHRASE
    })

    const received = await decryptAndVerify({
      data: reply,
      decryptionKey: fromBase64(backend.SSCL_PGP_NRF_PRIVATE_KEY),
      passphrase: backend.SSCL_PGP_NRF_PASSPHRASE,
      verificationKey: fromBase64(backend.SSCL_PGP_SSCL_SIGNING_PUBLIC_KEY),
      maxDecompressedBytes
    })

    expect(received.toString()).toBe('from SSCL')
  })
})
