const testRouteEnvironments = ['local', 'dev', 'test', 'prod']

/**
 * Fails startup unless the SSCL test route is off or ENVIRONMENT is set to an
 * environment where it is allowed. Prod is allowed so connectivity can be
 * proven before go-live, when the pull folder holds no real SSCL replies; the
 * route takes every file out of that folder, so switch it off in prod before
 * live invoices are sent. It refuses when ENVIRONMENT is unset or unknown, so
 * a deploy missing it fails rather than guessing.
 * @param {{ testEnabled: boolean, environment: string | null }} params
 */
export function assertSsclTestRouteAllowed({ testEnabled, environment }) {
  if (!testEnabled) {
    return
  }
  if (!testRouteEnvironments.includes(environment)) {
    throw new Error(
      `SSCL_SFTP_TEST_ENABLED is only allowed when ENVIRONMENT is ${testRouteEnvironments.join(', ')}, but ENVIRONMENT is ${environment ?? 'not set'}`
    )
  }
}
