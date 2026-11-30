const testRouteEnvironments = ['local', 'dev', 'test']

/**
 * Fails startup unless the SSCL test route is off or ENVIRONMENT is set to an
 * environment where it is allowed. The test route pushes a test file into
 * SSCL's invoice folder and takes SSCL's files out of the pull folder, which
 * in prod are live. It refuses when ENVIRONMENT is unset, because a prod
 * deploy missing it must not pass for a lower environment.
 * @param {{ testEnabled: boolean, environment: string | null }} params
 */
export function assertSsclTestRouteAllowed({ testEnabled, environment }) {
  if (!testEnabled) {
    return
  }
  if (environment === 'prod') {
    throw new Error('SSCL_SFTP_TEST_ENABLED must not be true in prod')
  }
  if (!testRouteEnvironments.includes(environment)) {
    throw new Error(
      `SSCL_SFTP_TEST_ENABLED is only allowed when ENVIRONMENT is ${testRouteEnvironments.join(', ')}, but ENVIRONMENT is ${environment ?? 'not set'}`
    )
  }
}
