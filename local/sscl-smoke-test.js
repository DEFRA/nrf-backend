// Smoke test of the SSCL file exchange against the local stack (Tilt or
// docker compose up): the backend, sscl-sftp and fake-sscl must be running.
// Run with: npm run test:sscl-local
//
// Settings, all optional:
//   BACKEND_URL      default http://localhost:3001
//   FAKE_SSCL_URL    default http://localhost:3020
//   BACKEND_API_KEY  default the local compose key
import { runSsclSmokeTestCli } from '../src/test-utils/sscl-smoke-test-cli.js'

process.exitCode = await runSsclSmokeTestCli({
  env: process.env,
  output: console
})
