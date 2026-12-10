import { parseEnv } from 'node:util'

import { config } from '../config.js'
import { fakeSsclSettingsFrom } from './fake-sscl-settings.js'
import { fakeSsclComposeEnv } from './fixtures/sscl.js'
import { generateLocalSsclKeys } from './local-sscl-keys.js'
import { fromBase64 } from './base64.js'

describe('fakeSsclSettingsFrom', () => {
  let env

  beforeAll(async () => {
    const files = await generateLocalSsclKeys()
    env = { ...parseEnv(files['fake-sscl.env']), ...fakeSsclComposeEnv }
  })

  it('reads the SFTP settings', () => {
    expect(fakeSsclSettingsFrom(env).sftp).toEqual({
      connection: {
        host: 'sscl-sftp',
        port: 22,
        hostKey: fromBase64(env.FAKE_SSCL_SFTP_HOST_KEY),
        privateKey: fromBase64(env.FAKE_SSCL_SFTP_PRIVATE_KEY),
        timeoutMs: 10000
      },
      pushUser: 'CDDEFTNRLIn',
      pushFolder: '/push',
      pullUser: 'CDDEFTNRLOut',
      pullFolder: '/pull'
    })
  })

  it('reads the PGP keys from the generated env file', () => {
    expect(fakeSsclSettingsFrom(env).keys).toEqual({
      encryptionPrivateKey: fromBase64(env.FAKE_SSCL_ENCRYPTION_PRIVATE_KEY),
      encryptionPassphrase: env.FAKE_SSCL_ENCRYPTION_PASSPHRASE,
      signingPrivateKey: fromBase64(env.FAKE_SSCL_SIGNING_PRIVATE_KEY),
      signingPassphrase: env.FAKE_SSCL_SIGNING_PASSPHRASE,
      nrfPublicKey: fromBase64(env.FAKE_SSCL_NRF_PUBLIC_KEY)
    })
  })

  it('has the backend’s default size limit, so an oversized reply is over it', () => {
    expect(fakeSsclSettingsFrom(env).maxFileBytes).toBe(
      config.default('sscl.maxFileBytes')
    )
  })

  it.each([
    ['', undefined],
    ['no-reply', 'no-reply']
  ])('reads the fault "%s" as %s', (fault, expected) => {
    expect(fakeSsclSettingsFrom({ ...env, FAKE_SSCL_FAULT: fault }).fault).toBe(
      expected
    )
  })

  it('names a setting that is missing', () => {
    expect(() =>
      fakeSsclSettingsFrom({ ...env, FAKE_SSCL_NRF_PUBLIC_KEY: '' })
    ).toThrow('FAKE_SSCL_NRF_PUBLIC_KEY is not set')
  })
})
