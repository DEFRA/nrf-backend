import { runSsclSmokeTest } from './sscl-smoke-test.js'

const defaults = {
  backendUrl: 'http://localhost:3001',
  fakeSsclUrl: 'http://localhost:3020',
  // The key the local backend is given by default; not a secret.
  apiKey: 'local-dev-backend-key'
}

/**
 * Runs the smoke test with its settings from the environment, all optional,
 * and reports the outcome.
 * @param {{ env: NodeJS.ProcessEnv, output: Pick<Console, 'log' | 'error'> }} params
 * @returns {Promise<number>} the exit code
 */
export async function runSsclSmokeTestCli({ env, output }) {
  try {
    await runSsclSmokeTest({
      backendUrl: env.BACKEND_URL || defaults.backendUrl,
      fakeSsclUrl: env.FAKE_SSCL_URL || defaults.fakeSsclUrl,
      apiKey: env.BACKEND_API_KEY || defaults.apiKey,
      log: (message) => output.log(`ok  ${message}`)
    })
    output.log('SSCL local smoke test passed')
    return 0
  } catch (error) {
    // fetch puts the reason it could not connect in the cause
    const { cause } = error
    const reason = cause ? ` (${cause.code ?? cause.message})` : ''
    output.error(`SSCL local smoke test failed: ${error.message}${reason}`)
    if (cause) {
      output.error('Are the backend and fake-sscl running? Try: tilt up')
    }
    return 1
  }
}
