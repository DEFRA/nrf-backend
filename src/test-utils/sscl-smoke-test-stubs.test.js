import { setupMswServer } from './setup-msw-server.js'
import {
  ssclSmokeTestParams,
  stubSsclSmokeTestServices
} from './sscl-smoke-test-stubs.js'
import {
  fakeSsclReceivedWithReply,
  ssclTestExchangeResponse as exchange
} from './fixtures/sscl.js'

const { backendUrl, fakeSsclUrl, apiKey } = ssclSmokeTestParams
const testFileUrl = `${backendUrl}/sftp/test-file`

describe('stubSsclSmokeTestServices', () => {
  const mswServer = setupMswServer()

  it('answers each backend exchange in turn, and the fake SSCL with its records and fault', async () => {
    const exchanges = [exchange(), exchange({ ok: false })]
    stubSsclSmokeTestServices({ mswServer, exchanges, fault: 'no-reply' })
    const request = { method: 'POST', headers: { 'x-api-key': apiKey } }

    const first = await fetch(testFileUrl, request)
    const second = await fetch(testFileUrl, request)
    const fault = await fetch(`${fakeSsclUrl}/fault`)
    const received = await fetch(`${fakeSsclUrl}/received`)

    expect([await first.json(), await second.json()]).toEqual(exchanges)
    expect(await fault.json()).toEqual({ fault: 'no-reply' })
    expect(await received.json()).toEqual(fakeSsclReceivedWithReply)
  })

  it('answers each list of what the fake SSCL received in turn, then the last again', async () => {
    stubSsclSmokeTestServices({
      mswServer,
      exchanges: [],
      receivedLists: [[], fakeSsclReceivedWithReply]
    })
    const getReceived = async () =>
      (await fetch(`${fakeSsclUrl}/received`)).json()

    expect(await getReceived()).toEqual([])
    expect(await getReceived()).toEqual(fakeSsclReceivedWithReply)
    expect(await getReceived()).toEqual(fakeSsclReceivedWithReply)
  })

  it('refuses a backend request without the smoke test API key', async () => {
    stubSsclSmokeTestServices({ mswServer, exchanges: [exchange()] })

    const response = await fetch(testFileUrl, {
      method: 'POST',
      headers: { 'x-api-key': 'wrong' }
    })

    expect(response.status).toBe(401)
  })
})
