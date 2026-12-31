import Boom from '@hapi/boom'
import Joi from 'joi'
import {
  BOUNDARY_ERRORS,
  boundaryCheckResponseSchema,
  buildServiceHeaders,
  levyCalculationSchema,
  positiveIntegerSchema,
  serviceBaseUrl
} from '@defra/nrf-library'

import { config } from '../../config.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { createLogger } from '../../common/helpers/logging/logger.js'

const logger = createLogger()

const COMPARE_BOUNDARIES_PATH = '/compare-boundaries'
const BOUNDARY_LPAS_PATH = '/boundary-lpas'

// How long to wait for the LPA, EDP and levy lookups. Saving a quote or
// submitting a request to use waits for them.
const LOOKUP_TIMEOUT_MS = 10_000

// Local planning authority names are well within this limit
const maxLpaNameLength = 255

const boundaryLpasResponseSchema = Joi.object({
  lpaNames: Joi.array()
    .items(Joi.string().min(1).max(maxLpaNameLength))
    .unique()
    .required()
}).unknown(true)

/**
 * A GeoJSON geometry, feature or feature collection.
 * @typedef {object} GeoJson
 * @property {string} type
 * @property {unknown[]} [coordinates]
 * @property {GeoJson | null} [geometry]
 * @property {GeoJson[]} [features]
 * @property {Record<string, unknown> | null} [properties]
 * @property {{ type: string, properties: { name: string } }} [crs]
 */

/**
 * The impact assessor's /check-boundary result for a valid boundary.
 * @typedef {object} BoundaryCheck
 * @property {GeoJson} boundaryGeometryOriginal
 * @property {GeoJson} boundaryGeometryWgs84
 * @property {Array<{ label: string, edpId: number, overlapAreaHa: number, catchments?: Array<{ label: string, catchmentOverlapPercentage: number }> }>} intersectingEdps
 * @property {string[]} intersectingExcludedAreas
 * @property {{ area: { hectares: number, acres: number }, perimeter: { kilometres: number, miles: number }, centre: number[], bounds: Record<'topLeft' | 'topRight' | 'bottomRight' | 'bottomLeft', number[]> }} boundaryMetadata
 */

/**
 * The part of a boundary check result an impact assessment needs: the
 * boundary in its original CRS and the EDPs it falls in.
 * @typedef {object} BoundaryToAssess
 * @property {GeoJson} boundaryGeometryOriginal
 * @property {Array<{ label: string, edpId: number }>} intersectingEdps
 */

/**
 * A request to the levy endpoint.
 * @typedef {object} LevyRequest
 * @property {number} edpId
 * @property {number} units
 * @property {string} requestDate an ISO date
 */

/**
 * Build request headers for impact assessor calls: trace header plus the
 * service-to-service x-api-key when configured.
 * @param {Record<string, string>} [extraHeaders]
 * @returns {Record<string, string>}
 */
function impactAssessorHeaders(extraHeaders) {
  return buildServiceHeaders({
    traceHeaderName: config.get('tracing.header'),
    serviceKey: config.get('impactAssessorApiKey'),
    extraHeaders
  })
}

/**
 * Get the impact assessor base URL
 * @returns {string}
 */
export function getImpactAssessorUrl() {
  return serviceBaseUrl({
    configuredUrl: config.get('impactAssessor.url'),
    serviceName: 'nrf-impact-assessor',
    localhostPort: 8085
  })
}

/**
 * Send a geometry file to the impact assessor's /check-boundary endpoint.
 *
 * For zip uploads the caller also supplies `boundaryFilename`: the bare
 * filename of the entry inside the zip that the backend already picked during
 * validation (today that is always a .shp, but the interface is deliberately
 * generic so other bundled formats can flow through the same contract). The
 * IA opens that exact file inside the extracted zip rather than re-deriving
 * the choice, so the "which file did we use" rule lives in exactly one place.
 *
 * @param {Buffer} fileBuffer - The file content
 * @param {string} filename - The original upload filename
 * @param {string} contentType - The file's content type
 * @param {{ boundaryFilename?: string }} [options]
 * @returns {Promise<{geojson?: BoundaryCheck, error?: string}>}
 */
export async function checkBoundary(
  fileBuffer,
  filename,
  contentType,
  { boundaryFilename } = {}
) {
  const blob = new Blob([fileBuffer], { type: contentType })
  return postBoundaryCheck(blob, filename, fileBuffer.length, {
    boundaryFilename
  })
}

/**
 * Send an in-memory GeoJSON object to the impact assessor's /check-boundary
 * endpoint by wrapping it as a synthetic .geojson upload. This lets the backend
 * expose a JSON-body API without changing the IA's file-based contract.
 *
 * The IA reads uploads via geopandas (fiona/pyogrio), which only accepts a
 * FeatureCollection. Bare Geometry and Feature inputs are wrapped here so
 * callers can pass any standard GeoJSON shape without knowing about that
 * constraint; FeatureCollection inputs are forwarded unchanged.
 * @param {GeoJson} input - GeoJSON Geometry, Feature, or FeatureCollection
 * @returns {Promise<{geojson?: BoundaryCheck, error?: string}>}
 */
export async function checkBoundaryGeometry(input) {
  const featureCollection = toFeatureCollection(input)
  const json = JSON.stringify(featureCollection)
  const blob = new Blob([json], { type: 'application/geo+json' })
  // Synthetic filename — the IA only uses the extension to choose a parser.
  return postBoundaryCheck(blob, 'input.geojson', Buffer.byteLength(json))
}

function toFeatureCollection(input) {
  if (input?.type === 'FeatureCollection') {
    return input
  }
  if (input?.type === 'Feature') {
    return { type: 'FeatureCollection', features: [input] }
  }
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: input, properties: {} }]
  }
}

/**
 * A failed boundary check, with what the page can still show.
 * @typedef {object} BoundaryCheckFailure
 * @property {string} error
 * @property {number} statusCode
 * @property {GeoJson} [boundaryGeometryOriginal]
 * @property {GeoJson} [boundaryGeometryWgs84]
 * @property {unknown} [boundaryMetadata]
 */

/**
 * Turns a failed boundary check reply into the error result, keeping any
 * geometry and metadata the impact assessor sent so the page can show them.
 * @param {Response} response - The impact assessor's non-2xx reply
 * @param {string} url - The URL that was called, for the log
 * @returns {Promise<BoundaryCheckFailure>} The error result
 */
async function boundaryCheckFailure(response, url) {
  const errorBody = await response.json().catch(() => ({}))
  const code =
    errorBody.error ?? errorBody.detail ?? BOUNDARY_ERRORS.SERVICE.CHECK_FAILED
  logger.error(
    { url, statusCode: response.status, code },
    'Boundary check failed'
  )
  return {
    error: code,
    statusCode: response.status,
    ...(errorBody.boundaryGeometryOriginal && {
      boundaryGeometryOriginal: errorBody.boundaryGeometryOriginal
    }),
    ...(errorBody.boundaryGeometryWgs84 && {
      boundaryGeometryWgs84: errorBody.boundaryGeometryWgs84
    }),
    ...(errorBody.boundaryMetadata && {
      boundaryMetadata: errorBody.boundaryMetadata
    })
  }
}

async function postBoundaryCheck(
  blob,
  filename,
  size,
  { boundaryFilename } = {}
) {
  const url = `${getImpactAssessorUrl()}/check-boundary`
  logger.info(
    { event: { action: 'boundary-check-request' } },
    `Sending boundary check - url: ${url}, filename: ${filename}, size: ${size}, boundaryFilename: ${boundaryFilename ?? '(n/a)'}`
  )
  const formData = new FormData()
  formData.append('geometry_file', blob, filename)
  if (boundaryFilename) {
    formData.append('boundary_filename', boundaryFilename)
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: impactAssessorHeaders(),
      body: formData
    })

    if (!response.ok) {
      return boundaryCheckFailure(response, url)
    }

    const geojson = await response.json()

    if (!isBoundaryCheckResponse(geojson)) {
      const message = `Impact assessor returned unexpected response structure - url: ${url}`
      logger.warn(
        {
          event: {
            action: 'boundary-check-request',
            outcome: 'failure',
            reason: 'unexpected-response'
          }
        },
        message
      )
      return {
        error: BOUNDARY_ERRORS.SERVICE.IMPACT_ASSESSOR_BAD_RESPONSE
      }
    }

    const {
      boundaryGeometryOriginal,
      boundaryGeometryWgs84,
      intersectingEdps,
      intersectingExcludedAreas,
      boundaryMetadata
    } = geojson
    return {
      geojson: {
        boundaryGeometryOriginal,
        boundaryGeometryWgs84,
        intersectingEdps,
        intersectingExcludedAreas,
        boundaryMetadata
      }
    }
  } catch (error) {
    logger.error(error, `Error calling impact assessor - url: ${url}`)
    return { error: BOUNDARY_ERRORS.SERVICE.IMPACT_ASSESSOR_UNREACHABLE }
  }
}

/**
 * Whether two boundaries match, or why they could not be compared.
 * @typedef {object} BoundaryComparison
 * @property {boolean} [boundariesMatch]
 * @property {string} [error]
 * @property {number} [statusCode]
 */

/**
 * Ask the impact assessor whether two boundaries are the same.
 * @param {{ boundaryOriginal: GeoJson, boundaryNew: GeoJson }} params - GeoJSON boundaries
 * @returns {Promise<BoundaryComparison>}
 */
export async function compareBoundaries({ boundaryOriginal, boundaryNew }) {
  const url = `${getImpactAssessorUrl()}${COMPARE_BOUNDARIES_PATH}`

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: impactAssessorHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ boundaryOriginal, boundaryNew })
    })

    if (!response.ok) {
      logger.error(
        { url, statusCode: response.status },
        'Boundary comparison failed'
      )
      return {
        error: BOUNDARY_ERRORS.SERVICE.CHECK_FAILED,
        statusCode: response.status
      }
    }

    const { boundariesMatch } = await response.json()
    if (typeof boundariesMatch !== 'boolean') {
      logger.error(
        { url },
        'Impact assessor returned unexpected boundary comparison response'
      )
      return { error: BOUNDARY_ERRORS.SERVICE.IMPACT_ASSESSOR_BAD_RESPONSE }
    }
    return { boundariesMatch }
  } catch (error) {
    logger.error(error, `Error calling impact assessor - url: ${url}`)
    return { error: BOUNDARY_ERRORS.SERVICE.IMPACT_ASSESSOR_UNREACHABLE }
  }
}

/**
 * Look up the names of the local planning authorities (LPAs) a boundary
 * overlaps. Never throws: a lookup that fails, times out or returns something
 * unexpected is logged and gives null, so the caller can carry on without the
 * names.
 *
 * @param {GeoJson} boundary - a polygon in its original CRS, which a `crs`
 *   member names unless it is WGS84
 * @returns {Promise<string[] | null>} the names, distinct and sorted, which may
 *   be empty when no LPA overlaps the boundary; null when the lookup failed
 */
export async function getBoundaryLpaNames(boundary) {
  const url = `${getImpactAssessorUrl()}${BOUNDARY_LPAS_PATH}`

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: impactAssessorHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ boundary }),
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS)
    })

    if (!response.ok) {
      // FastAPI puts the error under `detail`
      const body = await response.json().catch(() => ({}))
      const code = body?.detail?.error
      throw new Error(
        `Impact assessor responded ${response.status} ${code ?? 'with no error code'}`
      )
    }

    const { value, error } = boundaryLpasResponseSchema.validate(
      await response.json()
    )
    if (error) {
      throw error
    }
    return value.lpaNames
  } catch (error) {
    logger.error(error, `LPA lookup failed - url: ${url}`)
    return null
  }
}

// Hapi sends a 502's message to the caller, so the errors thrown below leave the
// impact assessor's address to the logs.
const UNREACHABLE_MESSAGE = 'Impact assessor unreachable'

const edpResponseSchema = Joi.object({
  capacity: positiveIntegerSchema.required()
}).unknown()

/**
 * @param {string} url
 * @returns {Promise<Response>}
 * @throws {import('@hapi/boom').Boom} 502 when the impact assessor cannot be reached or does not answer in time
 */
async function fetchEdp(url) {
  try {
    return await fetch(url, {
      headers: impactAssessorHeaders(),
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS)
    })
  } catch (error) {
    logger.error(error, `Error calling impact assessor - url: ${url}`)
    throw Boom.badGateway(UNREACHABLE_MESSAGE)
  }
}

/**
 * The housing units an EDP can commit to.
 * @param {{ edpId: number }} params
 * @returns {Promise<number>}
 * @throws {import('@hapi/boom').Boom} 404 when the impact assessor has no such EDP, 502 when it fails, cannot be reached, does not answer in time or returns no valid capacity
 */
export async function getEdpCapacity({ edpId }) {
  const url = `${getImpactAssessorUrl()}/edps/${edpId}`
  const response = await fetchEdp(url)
  if (response.status === statusCodes.notFound) {
    throw Boom.notFound(`No EDP with id ${edpId}`)
  }
  if (!response.ok) {
    const lookupError = Boom.badGateway('The EDP could not be looked up')
    logger.error(
      lookupError,
      `EDP lookup failed - url: ${url}, statusCode: ${response.status}`
    )
    throw lookupError
  }
  const { error, value } = edpResponseSchema.validate(
    await readJsonBody({ response, url })
  )
  if (error) {
    logger.error(error, `EDP lookup returned no valid capacity - url: ${url}`)
    throw Boom.badGateway('EDP lookup returned no valid capacity')
  }
  return value.capacity
}

/**
 * What a levy is priced from.
 * @typedef {object} LevyToPrice
 * @property {number} edpId
 * @property {number} units
 * @property {Date} requestDate
 */

/**
 * Prices the levy for an EDP through the impact assessor's levy endpoint.
 * @param {LevyToPrice} params
 * @returns {Promise<import('../db/quote_levy_history/queries.js').LevyCalculation>}
 * @throws {import('@hapi/boom').Boom} 502 when the impact assessor cannot be reached, does not answer in time, cannot price the levy or returns an invalid levy
 */
export async function recalculateLevy({ edpId, units, requestDate }) {
  const url = `${getImpactAssessorUrl()}/levy/recalculate`
  const response = await postLevyRequest({
    url,
    body: { edpId, units, requestDate: requestDate.toISOString() }
  })
  if (!response.ok) {
    const levyError = Boom.badGateway('The levy could not be calculated')
    logger.error(
      levyError,
      `Levy calculation failed for EDP ${edpId} - url: ${url}, statusCode: ${response.status}`
    )
    throw levyError
  }
  const { error, value } = levyCalculationSchema.validate(
    await readJsonBody({ response, url })
  )
  if (error) {
    logger.error(error, `Levy endpoint returned an invalid levy - url: ${url}`)
    throw Boom.badGateway('Levy endpoint returned an invalid levy')
  }
  return value
}

/**
 * @param {{ url: string, body: LevyRequest }} params
 * @returns {Promise<Response>}
 * @throws {import('@hapi/boom').Boom} 502 when the impact assessor cannot be reached
 */
async function postLevyRequest({ url, body }) {
  try {
    return await fetch(url, {
      method: 'POST',
      headers: impactAssessorHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS)
    })
  } catch (error) {
    logger.error(error, `Error calling impact assessor - url: ${url}`)
    throw Boom.badGateway(UNREACHABLE_MESSAGE)
  }
}

/**
 * @param {{ response: Response, url: string }} params
 * @returns {Promise<unknown>}
 * @throws {import('@hapi/boom').Boom} 502 when the body is not JSON
 */
async function readJsonBody({ response, url }) {
  try {
    return await response.json()
  } catch (error) {
    logger.error(
      error,
      `Impact assessor returned a body that is not JSON - url: ${url}`
    )
    throw Boom.badGateway('Impact assessor returned a body that is not JSON')
  }
}

function isBoundaryCheckResponse(value) {
  return !boundaryCheckResponseSchema.validate(value).error
}
