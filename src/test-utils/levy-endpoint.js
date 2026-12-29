import { http, HttpResponse } from 'msw'
import { getImpactAssessorUrl } from '../services/impact-assessor/impact-assessor.js'
import { quoteLevy } from './fixtures/quotePayloads.js'

/**
 * @returns {string} the impact assessor's levy calculation URL
 */
export const levyUrl = () => `${getImpactAssessorUrl()}/levy/recalculate`

/**
 * A handler for the impact assessor's levy endpoint, for setupMswServer, so
 * that every quote a test creates is priced.
 *
 * @param {object} [params]
 * @param {import('../services/db/quote_levy_history/queries.js').LevyCalculation} [params.levy] the response body
 * @param {number} [params.status] any but 200 returns an error body
 * @param {import('../services/impact-assessor/impact-assessor.js').LevyRequest[]} [params.requests] filled in with each request body as it arrives
 * @returns {import('msw').RequestHandler}
 */
export const levyEndpointHandler = ({
  levy = quoteLevy,
  status = 200,
  requests = []
} = {}) =>
  http.post(levyUrl(), async ({ request }) => {
    requests.push(await request.json())
    return status === 200
      ? HttpResponse.json(levy)
      : HttpResponse.json({ detail: 'error' }, { status })
  })

/**
 * Overrides the levy endpoint for the rest of the test.
 *
 * @param {object} params
 * @param {import('msw/node').SetupServer} params.mswServer
 * @param {import('../services/db/quote_levy_history/queries.js').LevyCalculation} [params.levy]
 * @param {number} [params.status]
 * @returns {import('../services/impact-assessor/impact-assessor.js').LevyRequest[]} the request bodies, filled in as requests arrive
 */
export const mockLevyEndpoint = ({ mswServer, levy, status }) => {
  const requests = []
  mswServer.use(levyEndpointHandler({ levy, status, requests }))
  return requests
}
