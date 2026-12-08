import { assertSsclTestRouteAllowed } from './sscl-guards.js'

describe('assertSsclTestRouteAllowed', () => {
  it.each([['infra-dev'], ['management'], ['perf-test'], ['ext-test'], [null]])(
    'refuses the test route when ENVIRONMENT is %s, saying where it is allowed',
    (environment) => {
      expect(() =>
        assertSsclTestRouteAllowed({ testEnabled: true, environment })
      ).toThrow(
        `SSCL_SFTP_TEST_ENABLED is only allowed when ENVIRONMENT is local, dev, test, prod, but ENVIRONMENT is ${environment ?? 'not set'}`
      )
    }
  )

  it.each([
    [true, 'local'],
    [true, 'dev'],
    [true, 'test'],
    [true, 'prod'],
    [false, 'prod'],
    [false, null]
  ])('allows the test route set to %s in %s', (testEnabled, environment) => {
    expect(() =>
      assertSsclTestRouteAllowed({ testEnabled, environment })
    ).not.toThrow()
  })
})
