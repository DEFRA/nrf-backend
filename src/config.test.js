import { NE_OPERATIONS_TEST_EMAIL_ADDRESS } from './test-utils/fixtures/emails.js'

const ADDRESS_ENV = 'NOTIFY_NATURAL_ENGLAND_OPERATIONS_EMAIL_ADDRESS'
const OPERATIONS_ADDRESS = 'operations@example.com'

// As every CDP environment runs, with the secrets production requires
const DEPLOYED = {
  NODE_ENV: 'production',
  BACKEND_API_KEY: 'backend-key',
  IMPACT_ASSESSOR_API_KEY: 'impact-assessor-key',
  NOTIFY_API_KEY: 'notify-key'
}

const loadConfig = async (env) => {
  vi.resetModules()
  for (const [name, value] of Object.entries(env)) {
    vi.stubEnv(name, value)
  }
  const { config } = await import('./config.js')
  return config
}

describe('notify.apiKey', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('stops a deployed environment starting when it is unset', async () => {
    await expect(
      loadConfig({ ...DEPLOYED, NOTIFY_API_KEY: '' })
    ).rejects.toThrow('NOTIFY_API_KEY is required in production')
  })

  it('lets a local stack start without it', async () => {
    const config = await loadConfig({
      ...DEPLOYED,
      NODE_ENV: 'development',
      NOTIFY_API_KEY: ''
    })

    expect(config.get('notify.apiKey')).toBe('')
  })
})

describe('notify.naturalEnglandOperationsEmailAddress', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(['local', 'dev', 'test', 'perf-test'])(
    'defaults to the test mailbox in the %s environment',
    async (environment) => {
      const config = await loadConfig({
        ...DEPLOYED,
        ENVIRONMENT: environment,
        [ADDRESS_ENV]: undefined
      })

      expect(config.get('notify.naturalEnglandOperationsEmailAddress')).toBe(
        NE_OPERATIONS_TEST_EMAIL_ADDRESS
      )
    }
  )

  it.each([
    ['unset', undefined],
    ['the test mailbox', NE_OPERATIONS_TEST_EMAIL_ADDRESS]
  ])(
    'stops the prod environment starting when it is %s',
    async (_description, value) => {
      await expect(
        loadConfig({ ...DEPLOYED, ENVIRONMENT: 'prod', [ADDRESS_ENV]: value })
      ).rejects.toThrow(`${ADDRESS_ENV} is required in the prod environment`)
    }
  )

  it.each(['dev', 'prod'])(
    'stops the %s environment starting when it is not an email address',
    async (environment) => {
      await expect(
        loadConfig({
          ...DEPLOYED,
          ENVIRONMENT: environment,
          [ADDRESS_ENV]: 'operations.example.com'
        })
      ).rejects.toThrow('must be an email address')
    }
  )

  it('uses the configured address in the prod environment', async () => {
    const config = await loadConfig({
      ...DEPLOYED,
      ENVIRONMENT: 'prod',
      [ADDRESS_ENV]: OPERATIONS_ADDRESS
    })

    expect(config.get('notify.naturalEnglandOperationsEmailAddress')).toBe(
      OPERATIONS_ADDRESS
    )
  })
})
