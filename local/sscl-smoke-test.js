// Smoke test of the SSCL file exchange against the local stack (Tilt or
// docker compose up): the backend, sscl-sftp and fake-sscl must be running.
// Run with: npm run test:sscl-local
//
// Settings, all optional:
//   BACKEND_URL      default http://localhost:3001
//   FAKE_SSCL_URL    default http://localhost:3020
//   BACKEND_API_KEY  default the local compose key
import { runSsclSmokeTest } from '../src/test-utils/sscl-smoke-test.js'

// The key the local backend is given by default; not a secret.
const localBackendApiKey = 'local-dev-backend-key'

try {
  await runSsclSmokeTest({
    backendUrl: process.env.BACKEND_URL ?? 'http://localhost:3001',
    fakeSsclUrl: process.env.FAKE_SSCL_URL ?? 'http://localhost:3020',
    apiKey: process.env.BACKEND_API_KEY ?? localBackendApiKey,
    log: (message) => console.log(`ok  ${message}`)
  })
  console.log('SSCL local smoke test passed')
} catch (error) {
  const cause = error.cause
    ? ` (${error.cause.code ?? error.cause.message})`
    : ''
  console.error(`SSCL local smoke test failed: ${error.message}${cause}`)
  if (error.cause) {
    console.error('Are the backend and fake-sscl running? Try: tilt up')
  }
  process.exitCode = 1
}
