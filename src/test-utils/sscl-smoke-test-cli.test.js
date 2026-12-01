import { http, HttpResponse, passthrough } from 'msw'

import { startEchoServer } from './echo-server.js'
import { setupMswServer } from './setup-msw-server.js'
import { runSsclSmokeTestCli } from './sscl-smoke-test-cli.js'
import {
  ssclSmokeTestParams,
  stubSsclSmokeTestServices
} from './sscl-smoke-test-stubs.js'
import {
  fakeSsclInvoiceReplyFilename as replyFilename,
  ssclTestExchangeResponse as exchange,
  ssclTestInvoiceFilename as pushed
} from './fixtures/sscl.js'

const { backendUrl, fakeSsclUrl, apiKey } = ssclSmokeTestParams
const env = {
  BACKEND_URL: backendUrl,
  FAKE_SSCL_URL: fakeSsclUrl,
  BACKEND_API_KEY: apiKey
}

describe('runSsclSmokeTestCli', () => {
  const mswServer = setupMswServer()
  let output

  /** @param {NodeJS.ProcessEnv} cliEnv */
  const run = (cliEnv = env) => runSsclSmokeTestCli({ env: cliEnv, output })

  beforeEach(() => {
    output = { log: vi.fn(), error: vi.fn() }
  })

  it('passes and reports the file pushed and the reply pulled', async () => {
    stubSsclSmokeTestServices({
      mswServer,
      exchanges: [
        exchange(),
        exchange({ pulled: [[replyFilename, 'received']] })
      ]
    })

    expect(await run()).toBe(0)
    expect(output.log.mock.calls.flat()).toEqual([
      `ok  Backend pushed ${pushed}`,
      `ok  Fake SSCL accepted it and replied with ${replyFilename}`,
      `ok  Backend pulled ${replyFilename}, verified and deleted it`,
      'SSCL local smoke test passed'
    ])
    expect(output.error).not.toHaveBeenCalled()
  })

  it('fails and names the fault when one is set', async () => {
    stubSsclSmokeTestServices({ mswServer, exchanges: [], fault: 'no-reply' })

    expect(await run()).toBe(1)
    expect(output.error.mock.calls.flat()).toEqual([
      expect.stringMatching(
        /^SSCL local smoke test failed: .* the no-reply fault set/
      )
    ])
  })

  it('asks whether the stack is up when it cannot connect', async () => {
    const echoServer = await startEchoServer()
    const closedUrl = `http://127.0.0.1:${echoServer.address().port}`
    await new Promise((resolve) => echoServer.close(resolve))
    mswServer.use(http.get(`${closedUrl}/fault`, () => passthrough()))

    expect(await run({ ...env, FAKE_SSCL_URL: closedUrl })).toBe(1)
    expect(output.error.mock.calls.flat()).toEqual([
      `SSCL local smoke test failed: GET ${closedUrl}/fault got no response (ECONNREFUSED)`,
      'Are the backend and fake-sscl running? Try: tilt up'
    ])
  })

  it('gives the reason when a request fails with no error code', async () => {
    const url = `${fakeSsclUrl}/fault`
    mswServer.use(http.get(url, () => HttpResponse.error()))

    expect(await run()).toBe(1)

    expect(output.error.mock.calls.flat()).toEqual([
      `SSCL local smoke test failed: GET ${url} got no response (Failed to fetch)`,
      'Are the backend and fake-sscl running? Try: tilt up'
    ])
  })

  it('uses the local stack when no settings are given', async () => {
    stubSsclSmokeTestServices({
      mswServer,
      exchanges: [
        exchange(),
        exchange({ pulled: [[replyFilename, 'received']] })
      ],
      backendUrl: 'http://localhost:3001',
      fakeSsclUrl: 'http://localhost:3020',
      apiKey: 'local-dev-backend-key'
    })

    expect(await run({})).toBe(0)
  })
})
