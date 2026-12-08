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

import { fromBase64 } from './base64.js'
import { generateLocalSsclKeys, writeLocalSsclKeys } from './local-sscl-keys.js'
import { decryptAndVerify, encryptAndSign } from '../common/helpers/sscl/pgp.js'

const maxDecompressedBytes = 1024
const backendEnv = 'backend.env'
const backendPub = 'backend.pub'
const fakeSsclEnv = 'fake-sscl.env'
const fakeSsclPub = 'fake-sscl.pub'
const hostKey = 'ssh_host_ed25519_key'
const keyFileNames = [backendEnv, backendPub, fakeSsclEnv, fakeSsclPub, hostKey]

describe('generateLocalSsclKeys', () => {
  let files
  let backend
  let fakeSscl

  beforeAll(async () => {
    files = await generateLocalSsclKeys()
    backend = parseEnv(files[backendEnv])
    fakeSscl = parseEnv(files[fakeSsclEnv])
  })

  // When a list here changes, raise keysVersion, then the version here.
  it.each([
    [
      backendEnv,
      [
        'SSCL_SFTP_HOST_KEY',
        'SSCL_SFTP_PRIVATE_KEY',
        'SSCL_SFTP_PUBLIC_KEY',
        'SSCL_PGP_NRF_PRIVATE_KEY',
        'SSCL_PGP_NRF_PASSPHRASE',
        'SSCL_PGP_NRF_PUBLIC_KEY',
        'SSCL_PGP_SSCL_ENCRYPTION_PUBLIC_KEY',
        'SSCL_PGP_SSCL_SIGNING_PUBLIC_KEY'
      ]
    ],
    [
      fakeSsclEnv,
      [
        'FAKE_SSCL_SFTP_HOST_KEY',
        'FAKE_SSCL_SFTP_PRIVATE_KEY',
        'FAKE_SSCL_ENCRYPTION_PRIVATE_KEY',
        'FAKE_SSCL_ENCRYPTION_PASSPHRASE',
        'FAKE_SSCL_SIGNING_PRIVATE_KEY',
        'FAKE_SSCL_SIGNING_PASSPHRASE',
        'FAKE_SSCL_NRF_PUBLIC_KEY'
      ]
    ]
  ])('gives version 1 of %s its settings', (name, settings) => {
    expect(files[name].split('\n')[0]).toBe('# local-sscl-keys v1')
    expect(Object.keys(parseEnv(files[name])).sort()).toEqual(
      [...settings].sort()
    )
  })

  it('gives the backend and fake-sscl the host key sscl-sftp uses', () => {
    const host = ssh2.utils.parseKey(files[hostKey])
    const hostPublic = host.getPublicSSH().toString('base64')

    for (const env of [
      backend.SSCL_SFTP_HOST_KEY,
      fakeSscl.FAKE_SSCL_SFTP_HOST_KEY
    ]) {
      expect(fromBase64(env)).toContain(hostPublic)
    }
  })

  it.each([
    ['backend', backendPub, () => backend.SSCL_SFTP_PRIVATE_KEY],
    ['fake-sscl', fakeSsclPub, () => fakeSscl.FAKE_SSCL_SFTP_PRIVATE_KEY]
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
    const authorised = ssh2.utils.parseKey(files[backendPub])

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

  /**
   * @param {string} name
   * @param {string} line
   */
  const replaceVersionLine = async (name, line) => {
    const file = path.join(dir, name)
    const content = await readFile(file, 'utf8')
    await writeFile(file, content.replace(/^#.*\n/, line))
  }

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'local-sscl-keys-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('writes every key file into an empty folder', async () => {
    const generated = await writeLocalSsclKeys({ dir })

    expect(generated).toBe(true)
    expect((await readdir(dir)).sort()).toEqual([...keyFileNames].sort())
  })

  it.each([
    [backendPub, '644'],
    [fakeSsclPub, '644'],
    [backendEnv, '600'],
    [fakeSsclEnv, '600'],
    [hostKey, '600']
  ])('gives %s mode %s', async (name, mode) => {
    await writeLocalSsclKeys({ dir })

    const { mode: written } = await stat(path.join(dir, name))
    expect((written & 0o777).toString(8)).toBe(mode)
  })

  it('leaves keys from an earlier run unchanged', async () => {
    await writeLocalSsclKeys({ dir })
    const before = await readKeys()

    const generated = await writeLocalSsclKeys({ dir })

    expect(generated).toBe(false)
    expect(await readKeys()).toEqual(before)
  })

  it.each([
    [
      'backend.env is missing, as after a run that died part way',
      () => rm(path.join(dir, backendEnv))
    ],
    [
      'fake-sscl.env is missing, as in keys from before fake-sscl',
      () => rm(path.join(dir, fakeSsclEnv))
    ],
    [
      'the host key is a folder, as Docker makes at a missing mount path',
      async () => {
        await rm(path.join(dir, hostKey))
        await mkdir(path.join(dir, hostKey))
      }
    ],
    [
      'backend.env is from another version',
      () => replaceVersionLine(backendEnv, '# local-sscl-keys v0\n')
    ],
    [
      'fake-sscl.env is from another version',
      () => replaceVersionLine(fakeSsclEnv, '# local-sscl-keys v0\n')
    ],
    [
      'backend.env has no version line',
      () => replaceVersionLine(backendEnv, '')
    ]
  ])('replaces every key when %s', async (_case, breakKeys) => {
    await writeLocalSsclKeys({ dir })
    const before = await readKeys()
    await breakKeys()

    const generated = await writeLocalSsclKeys({ dir })

    expect(generated).toBe(true)
    const after = await readKeys()
    for (const name of keyFileNames) {
      expect(after[name]).not.toBe(before[name])
    }
  })

  it('replaces folders made where key files belong, and a leftover temp file', async () => {
    await mkdir(path.join(dir, hostKey))
    await mkdir(path.join(dir, backendPub))
    await writeFile(path.join(dir, `${backendEnv}.tmp`), 'half written')

    await writeLocalSsclKeys({ dir })

    expect((await readdir(dir)).sort()).toEqual([...keyFileNames].sort())
    for (const name of keyFileNames) {
      expect((await stat(path.join(dir, name))).isFile()).toBe(true)
    }
  })

  it('leaves other files in the folder alone', async () => {
    await writeFile(path.join(dir, 'notes.txt'), 'mine')

    await writeLocalSsclKeys({ dir })

    expect(await readFile(path.join(dir, 'notes.txt'), 'utf8')).toBe('mine')
  })
})
