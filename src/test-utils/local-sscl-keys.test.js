import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseEnv } from 'node:util'
import ssh2 from 'ssh2'

import { generateLocalSsclKeys, writeLocalSsclKeys } from './local-sscl-keys.js'
import { fromBase64 } from './sscl-test-helpers.js'
import { decryptAndVerify, encryptAndSign } from '../common/helpers/sscl/pgp.js'

const maxDecompressedBytes = 1024
const keyFileNames = [
  'backend.env',
  'backend.pub',
  'fake-sscl.env',
  'fake-sscl.pub',
  'ssh_host_ed25519_key'
]

describe('generateLocalSsclKeys', () => {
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

  it('gives the backend the public half of its SSH client key', () => {
    const configured = ssh2.utils.parseKey(
      fromBase64(backend.SSCL_SFTP_PUBLIC_KEY)
    )
    const authorised = ssh2.utils.parseKey(files['backend.pub'])

    expect(configured.getPublicSSH()).toEqual(authorised.getPublicSSH())
  })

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

describe('writeLocalSsclKeys', () => {
  let dir

  /** @returns {Promise<Record<string, string>>} */
  const readKeys = async () =>
    Object.fromEntries(
      await Promise.all(
        keyFileNames.map(async (name) => [
          name,
          await readFile(path.join(dir, name), 'utf8')
        ])
      )
    )

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'local-sscl-keys-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('writes every key file into an empty folder', async () => {
    const generated = await writeLocalSsclKeys({ dir })

    expect(generated).toBe(true)
    expect((await readdir(dir)).sort()).toEqual(keyFileNames)
    expect(parseEnv((await readKeys())['backend.env']).SSCL_SFTP_HOST).toBe(
      'sscl-sftp'
    )
  })

  it.each([
    ['backend.pub', 0o644],
    ['fake-sscl.pub', 0o644],
    ['backend.env', 0o600],
    ['fake-sscl.env', 0o600],
    ['ssh_host_ed25519_key', 0o600]
  ])('gives %s mode %o', async (name, mode) => {
    await writeLocalSsclKeys({ dir })

    const { mode: written } = await stat(path.join(dir, name))
    expect(written & 0o777).toBe(mode)
  })

  it('leaves keys from an earlier run unchanged', async () => {
    await writeLocalSsclKeys({ dir })
    const before = await readKeys()

    const generated = await writeLocalSsclKeys({ dir })

    expect(generated).toBe(false)
    expect(await readKeys()).toEqual(before)
  })

  it.each([
    ['backend.env missing, from a run that died part way', 'backend.env'],
    ['fake-sscl.env missing, from before fake-sscl existed', 'fake-sscl.env']
  ])('replaces every key with %s', async (_case, missing) => {
    await writeLocalSsclKeys({ dir })
    const before = await readKeys()
    await rm(path.join(dir, missing))

    const generated = await writeLocalSsclKeys({ dir })

    expect(generated).toBe(true)
    const after = await readKeys()
    for (const name of keyFileNames) {
      expect(after[name]).not.toBe(before[name])
    }
  })

  it('replaces folders made where key files belong, and a leftover temp file', async () => {
    // Docker makes a folder at a bind mount path whose file is missing.
    await mkdir(path.join(dir, 'ssh_host_ed25519_key'))
    await mkdir(path.join(dir, 'backend.pub'))
    await writeFile(path.join(dir, 'backend.env.tmp'), 'half written')

    await writeLocalSsclKeys({ dir })

    expect((await readdir(dir)).sort()).toEqual(keyFileNames)
    expect((await stat(path.join(dir, 'backend.pub'))).isFile()).toBe(true)
  })

  it('leaves other files in the folder alone', async () => {
    await writeFile(path.join(dir, 'notes.txt'), 'mine')

    await writeLocalSsclKeys({ dir })

    expect(await readFile(path.join(dir, 'notes.txt'), 'utf8')).toBe('mine')
  })
})
