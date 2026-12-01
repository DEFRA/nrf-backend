import { http, HttpResponse } from 'msw'

import { statusCodes } from '../common/constants/status-codes.js'
import { fakeSsclReceivedWithReply } from './fixtures/sscl.js'

/**
 * @typedef {ReturnType<typeof import('./fixtures/sscl.js').ssclTestExchangeResponse>} SsclTestExchangeResponse
 * @typedef {import('./fake-sscl-service.js').FakeSsclRecord} FakeSsclRecord
 */

/** Smoke test settings pointing at the stubbed backend and fake SSCL. */
export const ssclSmokeTestParams = {
  backendUrl: 'http://backend.test',
  fakeSsclUrl: 'http://fake-sscl.test',
  apiKey: 'smoke-test-key',
  pollMs: 1,
  timeoutMs: 2000
}

/**
 * Stubs the backend's test exchange and the fake SSCL's HTTP API for the smoke
 * test. Each POST to the backend gets the next of the exchanges; one without
 * the API key is refused. Each GET of what the fake SSCL has received gets the
 * next of its lists, then the last again.
 * @param {{
 *   mswServer: import('msw/node').SetupServer,
 *   exchanges: SsclTestExchangeResponse[],
 *   receivedLists?: FakeSsclRecord[][],
 *   fault?: string | null,
 *   backendUrl?: string,
 *   fakeSsclUrl?: string,
 *   apiKey?: string
 * }} params
 */
export const stubSsclSmokeTestServices = ({
  mswServer,
  exchanges,
  receivedLists = [fakeSsclReceivedWithReply],
  fault = null,
  backendUrl = ssclSmokeTestParams.backendUrl,
  fakeSsclUrl = ssclSmokeTestParams.fakeSsclUrl,
  apiKey = ssclSmokeTestParams.apiKey
}) => {
  const queue = [...exchanges]
  const receivedQueue = [...receivedLists]
  mswServer.use(
    http.get(`${fakeSsclUrl}/fault`, () => HttpResponse.json({ fault })),
    http.post(`${backendUrl}/sftp/test-file`, ({ request }) =>
      request.headers.get('x-api-key') === apiKey
        ? HttpResponse.json(queue.shift())
        : new HttpResponse(null, { status: statusCodes.unauthorized })
    ),
    http.get(`${fakeSsclUrl}/received`, () =>
      HttpResponse.json(
        receivedQueue.length > 1 ? receivedQueue.shift() : receivedQueue[0]
      )
    )
  )
}
