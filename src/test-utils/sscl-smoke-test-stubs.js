import { http, HttpResponse } from 'msw'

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
  timeoutMs: 50
}

/**
 * Stubs the backend's test exchange and the fake SSCL's HTTP API for the smoke
 * test. Each POST to the backend gets the next of the exchanges; one without
 * the API key is refused.
 * @param {{
 *   mswServer: import('msw/node').SetupServer,
 *   exchanges: SsclTestExchangeResponse[],
 *   fakeSsclRecords?: Partial<FakeSsclRecord>[],
 *   fault?: string | null,
 *   backendUrl?: string,
 *   fakeSsclUrl?: string,
 *   apiKey?: string
 * }} params
 */
export const stubSsclSmokeTestServices = ({
  mswServer,
  exchanges,
  fakeSsclRecords = fakeSsclReceivedWithReply,
  fault = null,
  backendUrl = ssclSmokeTestParams.backendUrl,
  fakeSsclUrl = ssclSmokeTestParams.fakeSsclUrl,
  apiKey = ssclSmokeTestParams.apiKey
}) => {
  const queue = [...exchanges]
  mswServer.use(
    http.get(`${fakeSsclUrl}/fault`, () => HttpResponse.json({ fault })),
    http.post(`${backendUrl}/sftp/test-file`, ({ request }) =>
      request.headers.get('x-api-key') === apiKey
        ? HttpResponse.json(queue.shift())
        : new HttpResponse(null, { status: 401 })
    ),
    http.get(`${fakeSsclUrl}/received`, () =>
      HttpResponse.json(fakeSsclRecords)
    )
  )
}
