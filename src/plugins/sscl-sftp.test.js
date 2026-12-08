const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn()
}))

vi.mock('../common/helpers/logging/logger.js', () => ({
  createLogger: vi.fn(() => mockLogger)
}))

import { config } from '../config.js'
import { ssclSftp } from './sscl-sftp.js'
import { toBase64 } from '../test-utils/base64.js'
import { generatePgpTestKeys } from '../test-utils/pgp-test-keys.js'
import { registerOnTestServer } from '../test-utils/plugin-test-server.js'
import { loadUsableMoveitTestConfig } from '../test-utils/sscl-test-helpers.js'

const testEnabledSetting = 'sscl.testEnabled'
const environmentSetting = 'cdpEnvironment'

describe('ssclSftp plugin', () => {
  const original = {
    sscl: config.get('sscl'),
    environment: config.get(environmentSetting)
  }

  afterEach(() => {
    config.load({ sscl: original.sscl })
    config.set(environmentSetting, original.environment)
    vi.clearAllMocks()
  })

  let keys

  beforeAll(async () => {
    keys = await generatePgpTestKeys()
  })

  it('stops the server starting when the test route has no MOVEit settings', async () => {
    config.load({ sscl: { testEnabled: true } })

    await expect(registerOnTestServer(ssclSftp)).rejects.toThrow(
      'sscl.sftp.host is not set'
    )
  })

  it('stops the server starting when a MOVEit key cannot be read', async () => {
    loadUsableMoveitTestConfig({ keys })
    config.set(testEnabledSetting, true)
    config.set('sscl.sftp.hostKey', toBase64('junk'))

    await expect(registerOnTestServer(ssclSftp)).rejects.toThrow(
      'sscl.sftp.hostKey is not a valid SFTP host key'
    )
  })

  it('registers no routes when the test route is off', async () => {
    config.load({ sscl: { testEnabled: false } })

    const server = await registerOnTestServer(ssclSftp)

    expect(server.table()).toEqual([])
  })

  it.each([
    ['off', false, []],
    ['on', true, ['/sftp/test-file']]
  ])(
    'with the test route switched %s registers routes %j',
    async (_switched, testEnabled, paths) => {
      loadUsableMoveitTestConfig({ keys })
      config.set(testEnabledSetting, testEnabled)

      const server = await registerOnTestServer(ssclSftp)

      expect(server.table().map((route) => route.path)).toEqual(paths)
    }
  )

  it('warns at startup when the test route is on in prod', async () => {
    loadUsableMoveitTestConfig({ keys })
    config.set(testEnabledSetting, true)
    config.set(environmentSetting, 'prod')

    await registerOnTestServer(ssclSftp)

    expect(mockLogger.warn).toHaveBeenCalledWith(
      'SSCL_SFTP_TEST_ENABLED is on in prod. The test route removes every file it pulls from the SSCL pull folder, so switch it off before live invoices are sent'
    )
  })

  it.each([
    ['on outside prod', true, 'test'],
    ['off in prod', false, 'prod']
  ])(
    'does not warn when the test route is %s',
    async (_case, testEnabled, environment) => {
      loadUsableMoveitTestConfig({ keys })
      config.set(testEnabledSetting, testEnabled)
      config.set(environmentSetting, environment)

      await registerOnTestServer(ssclSftp)

      expect(mockLogger.warn).not.toHaveBeenCalled()
    }
  )
})
