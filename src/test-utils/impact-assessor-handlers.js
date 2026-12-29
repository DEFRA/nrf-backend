import { http, HttpResponse } from 'msw'

import { getImpactAssessorUrl } from '../services/impact-assessor/impact-assessor.js'
import { QUOTE_LPA_NAMES } from './fixtures/lpas.js'
import { levyEndpointHandler } from './levy-endpoint.js'
import { setupMswServer } from './setup-msw-server.js'

const UNNAMED_LPA = 'unnamed_lpa'

/**
 * The impact assessor's answer to an LPA lookup that found an LPA with no
 * name, shaped as its POST /boundary-lpas returns it: FastAPI puts the error
 * under `detail`.
 */
export const UNNAMED_LPA_ERROR = Object.freeze({
  status: 500,
  code: UNNAMED_LPA,
  body: {
    detail: {
      error: UNNAMED_LPA,
      boundary: null,
      message: 'An LPA the boundary overlaps has no name'
    }
  }
})

/**
 * @returns {string} the impact assessor's LPA lookup URL
 */
export const boundaryLpasUrl = () => `${getImpactAssessorUrl()}/boundary-lpas`

/**
 * Answers the impact assessor's LPA lookup with the given names, and keeps
 * the body of each lookup in `requests`.
 * @param {readonly string[]} [lpaNames]
 * @returns {{ handler: import('msw').RequestHandler, requests: Array<{ boundary: unknown }> }}
 */
export const recordingBoundaryLpasHandler = (lpaNames = QUOTE_LPA_NAMES) => {
  const requests = []
  const handler = http.post(boundaryLpasUrl(), async ({ request }) => {
    requests.push(await request.json())
    return HttpResponse.json({ lpaNames })
  })
  return { handler, requests }
}

/**
 * Answers the impact assessor's LPA lookup with the given names.
 * @param {readonly string[]} [lpaNames]
 * @returns {import('msw').RequestHandler}
 */
export const boundaryLpasHandler = (lpaNames = QUOTE_LPA_NAMES) =>
  recordingBoundaryLpasHandler(lpaNames).handler

/**
 * Answers the impact assessor's LPA lookup with the given names once
 * `onLookup` has run, so a test can see what was saved when it was made.
 * @param {object} params
 * @param {readonly string[]} params.lpaNames
 * @param {() => Promise<unknown>} params.onLookup
 * @returns {import('msw').RequestHandler}
 */
export const observedBoundaryLpasHandler = ({ lpaNames, onLookup }) =>
  http.post(boundaryLpasUrl(), async () => {
    await onLookup()
    return HttpResponse.json({ lpaNames })
  })

/**
 * Makes the impact assessor's LPA lookup fail with a network error.
 * @param {import('msw').RequestHandlerOptions} [options] - `{ once: true }` fails only the first lookup
 * @returns {import('msw').RequestHandler}
 */
export const failedBoundaryLpasHandler = (options) =>
  http.post(boundaryLpasUrl(), () => HttpResponse.error(), options)

/**
 * Makes the impact assessor's LPA lookup answer with `UNNAMED_LPA_ERROR`.
 * @returns {import('msw').RequestHandler}
 */
export const unnamedLpaBoundaryLpasHandler = () =>
  http.post(boundaryLpasUrl(), () =>
    HttpResponse.json(UNNAMED_LPA_ERROR.body, {
      status: UNNAMED_LPA_ERROR.status
    })
  )

/**
 * Sets up an MSW server for a test file that creates quotes through
 * POST /quotes, which prices the levy and looks up the quote's LPAs from the
 * impact assessor. Every levy request answers with `quoteLevy` and every LPA
 * lookup with `QUOTE_LPA_NAMES`, unless a test overrides them with
 * `server.use(...)`.
 *
 * @param {...import('msw').RequestHandler} handlers more handlers, used before the defaults
 * @returns {import('msw/node').SetupServer}
 */
export const setupImpactAssessorMswServer = (...handlers) =>
  setupMswServer(...handlers, levyEndpointHandler(), boundaryLpasHandler())
