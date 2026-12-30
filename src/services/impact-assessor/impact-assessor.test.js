import { delay, http, HttpResponse } from 'msw'
import { onTestFinished } from 'vitest'

import { config } from '../../config.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { setupMswServer } from '../../test-utils/setup-msw-server.js'
import { boundaryGeometryWgs84 } from '../../test-utils/fixtures/boundaryGeojson.js'
import {
  LPA_BROADLAND,
  QUOTE_LPA_NAMES
} from '../../test-utils/fixtures/lpas.js'
import {
  boundaryLpasHandler,
  boundaryLpasUrl,
  edpUrl,
  failedBoundaryLpasHandler,
  recordingBoundaryLpasHandler,
  UNNAMED_LPA_ERROR,
  unnamedLpaBoundaryLpasHandler
} from '../../test-utils/impact-assessor-handlers.js'
import { createLogger } from '../../common/helpers/logging/logger.js'
import {
  edpResponse,
  testEdpCapacity,
  testEdpId
} from '../../test-utils/fixtures/capacity.js'
import { mockEdpLookup } from '../../test-utils/capacity-test-helpers.js'
import { levyUrl, mockLevyEndpoint } from '../../test-utils/levy-endpoint.js'
import { quoteLevy } from '../../test-utils/fixtures/quotePayloads.js'

const mswServer = setupMswServer()

const {
  getImpactAssessorUrl,
  checkBoundary,
  checkBoundaryGeometry,
  compareBoundaries,
  getBoundaryLpaNames,
  getEdpCapacity,
  recalculateLevy
} = await import('./impact-assessor.js')

const testApiKey = 'ia-secret-key'
const CHECK_BOUNDARY_URL = 'http://localhost:8085/check-boundary'

const mockCheckBoundary = (handler) =>
  mswServer.use(http.post(CHECK_BOUNDARY_URL, handler))

/** A successful response whose body is not JSON */
const notJson = () => new HttpResponse('Bad gateway', { status: 200 })

/**
 * Makes calls that have a timeout give up quickly, until the test finishes.
 * @returns {import('vitest').MockInstance<typeof AbortSignal.timeout>} records the timeouts the calls asked for
 */
const shortenTimeouts = () => {
  const shortSignal = AbortSignal.timeout.bind(AbortSignal, 50)
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation(() => shortSignal())
  onTestFinished(() => timeout.mockRestore())
  return timeout
}

describe('getImpactAssessorUrl', () => {
  const originalEnv = process.env.ENVIRONMENT

  afterEach(() => {
    process.env.ENVIRONMENT = originalEnv
  })

  it('should return explicit URL from config when set', () => {
    vi.spyOn(config, 'get').mockReturnValue(
      'https://custom-assessor.example.com'
    )

    expect(getImpactAssessorUrl()).toBe('https://custom-assessor.example.com')
  })

  it('should derive URL from ENVIRONMENT when config is not set', () => {
    vi.spyOn(config, 'get').mockReturnValue(null)
    process.env.ENVIRONMENT = 'dev'

    expect(getImpactAssessorUrl()).toBe(
      'https://nrf-impact-assessor.dev.cdp-int.defra.cloud'
    )
  })

  it('should return localhost fallback when no config or environment', () => {
    vi.spyOn(config, 'get').mockImplementation((key) =>
      key === 'tracing.header' ? 'x-cdp-request-id' : null
    )
    delete process.env.ENVIRONMENT

    expect(getImpactAssessorUrl()).toBe('http://localhost:8085')
  })
})

describe('checkBoundary', () => {
  beforeEach(() => {
    vi.spyOn(config, 'get').mockImplementation((key) =>
      key === 'tracing.header' ? 'x-cdp-request-id' : null
    )
    delete process.env.ENVIRONMENT
  })

  it('should return geojson on success', async () => {
    const mockResponse = {
      boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
      boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] },
      intersectingEdps: ['edp-1'],
      intersectingExcludedAreas: ['Exclusion Zone A'],
      boundaryMetadata: { areaHa: 42.5 }
    }

    let capturedRequest
    mockCheckBoundary(({ request }) => {
      capturedRequest = request
      return HttpResponse.json(mockResponse)
    })

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result).toEqual({
      geojson: {
        boundaryGeometryOriginal: mockResponse.boundaryGeometryOriginal,
        boundaryGeometryWgs84: mockResponse.boundaryGeometryWgs84,
        intersectingEdps: mockResponse.intersectingEdps,
        intersectingExcludedAreas: mockResponse.intersectingExcludedAreas,
        boundaryMetadata: mockResponse.boundaryMetadata
      }
    })
    expect(capturedRequest.url).toBe(CHECK_BOUNDARY_URL)
    expect(capturedRequest.method).toBe('POST')
  })

  it('should return error on non-ok response with detail', async () => {
    mockCheckBoundary(() =>
      HttpResponse.json(
        { detail: 'Unsupported file format: .txt' },
        { status: statusCodes.badRequest }
      )
    )

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.txt',
      'text/plain'
    )

    expect(result).toEqual({
      error: 'Unsupported file format: .txt',
      statusCode: statusCodes.badRequest
    })
  })

  it('should return error and both geometry fields on non-ok response when present', async () => {
    const mockOriginalGeometry = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Polygon' } }]
    }
    const mockWgs84Geometry = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Polygon' } }]
    }

    mockCheckBoundary(() =>
      HttpResponse.json(
        {
          error: 'Invalid geometry',
          boundaryGeometryOriginal: mockOriginalGeometry,
          boundaryGeometryWgs84: mockWgs84Geometry,
          boundaryMetadata: { bounds: {}, centre: [1, 52] }
        },
        { status: statusCodes.badRequest }
      )
    )

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result).toEqual({
      error: 'Invalid geometry',
      statusCode: statusCodes.badRequest,
      boundaryGeometryOriginal: mockOriginalGeometry,
      boundaryGeometryWgs84: mockWgs84Geometry,
      boundaryMetadata: { bounds: {}, centre: [1, 52] }
    })
  })

  it('should return error on network failure', async () => {
    mockCheckBoundary(() => HttpResponse.error())

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result).toEqual({
      error: 'impact_assessor_unreachable'
    })
  })

  it('should fall back to a generic code when error body has neither error nor detail', async () => {
    mockCheckBoundary(() =>
      HttpResponse.json({}, { status: statusCodes.internalServerError })
    )

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result).toEqual({
      error: 'boundary_check_failed',
      statusCode: statusCodes.internalServerError
    })
  })

  it('should fall back to a generic code when error response body is not JSON', async () => {
    mockCheckBoundary(
      () =>
        new HttpResponse('<html>Bad Gateway</html>', {
          status: statusCodes.badGateway
        })
    )

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result).toEqual({
      error: 'boundary_check_failed',
      statusCode: statusCodes.badGateway
    })
  })

  it('should return error when intersectingEdps is missing from the response', async () => {
    mockCheckBoundary(() =>
      HttpResponse.json({
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] }
      })
    )

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should return error when intersectingEdps is not an array', async () => {
    mockCheckBoundary(() =>
      HttpResponse.json({
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] },
        intersectingEdps: 'not-an-array'
      })
    )

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should return error when intersectingExcludedAreas is missing from the response', async () => {
    mockCheckBoundary(() =>
      HttpResponse.json({
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] },
        intersectingEdps: []
      })
    )

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should return error when intersectingExcludedAreas is not an array', async () => {
    mockCheckBoundary(() =>
      HttpResponse.json({
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] },
        intersectingEdps: [],
        intersectingExcludedAreas: 'not-an-array'
      })
    )

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should return impact_assessor_bad_response when a 200 body is unexpected JSON (no geometry fields)', async () => {
    mockCheckBoundary(() => HttpResponse.json({ unexpected: 'shape' }))

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result.error).toBe('impact_assessor_bad_response')
    expect(result.geojson).toBeUndefined()
  })

  it('should return error when intersectingEdps is present but geometry fields are missing', async () => {
    mockCheckBoundary(() => HttpResponse.json({ intersectingEdps: [] }))

    const result = await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should omit the tracing header when no trace id is set', async () => {
    let capturedRequest
    mockCheckBoundary(({ request }) => {
      capturedRequest = request
      return HttpResponse.json({
        boundaryGeometryOriginal: {},
        boundaryGeometryWgs84: {},
        intersectingEdps: [],
        intersectingExcludedAreas: []
      })
    })

    await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(capturedRequest.headers.get('x-cdp-request-id')).toBeNull()
  })

  it('should send the x-api-key header when impactAssessorApiKey is configured', async () => {
    vi.spyOn(config, 'get').mockImplementation((key) => {
      if (key === 'tracing.header') {
        return 'x-cdp-request-id'
      }
      if (key === 'impactAssessorApiKey') {
        return testApiKey
      }
      return null
    })

    let capturedRequest
    mockCheckBoundary(({ request }) => {
      capturedRequest = request
      return HttpResponse.json({
        boundaryGeometryOriginal: {},
        boundaryGeometryWgs84: {},
        intersectingEdps: [],
        intersectingExcludedAreas: []
      })
    })

    await checkBoundary(
      Buffer.from('test'),
      'test.geojson',
      'application/geo+json'
    )

    expect(capturedRequest.headers.get('x-api-key')).toBe(testApiKey)
  })
})

describe('checkBoundaryGeometry', () => {
  const mockGeometry = {
    type: 'Polygon',
    coordinates: [
      [
        [-1.5, 52.0],
        [-1.4, 52.0],
        [-1.4, 52.1],
        [-1.5, 52.0]
      ]
    ]
  }

  beforeEach(() => {
    vi.spyOn(config, 'get').mockImplementation((key) =>
      key === 'tracing.header' ? 'x-cdp-request-id' : null
    )
    delete process.env.ENVIRONMENT
  })

  it('should wrap the geometry as a synthetic geojson upload and return geojson on success', async () => {
    const mockResponse = {
      boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
      boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] },
      intersectingEdps: ['edp-1'],
      intersectingExcludedAreas: [],
      boundaryMetadata: { areaHa: 10.0 }
    }

    let capturedRequest
    let uploaded
    mockCheckBoundary(async ({ request }) => {
      capturedRequest = request
      // Read the body inside the handler: msw 3 closes the request stream
      // once the handler has responded.
      uploaded = (await request.formData()).get('geometry_file')
      return HttpResponse.json(mockResponse)
    })

    const result = await checkBoundaryGeometry(mockGeometry)

    expect(result).toEqual({
      geojson: {
        boundaryGeometryOriginal: mockResponse.boundaryGeometryOriginal,
        boundaryGeometryWgs84: mockResponse.boundaryGeometryWgs84,
        intersectingEdps: mockResponse.intersectingEdps,
        intersectingExcludedAreas: mockResponse.intersectingExcludedAreas,
        boundaryMetadata: mockResponse.boundaryMetadata
      }
    })

    expect(capturedRequest.url).toBe(CHECK_BOUNDARY_URL)
    expect(capturedRequest.method).toBe('POST')

    expect(uploaded).toBeInstanceOf(File)
    expect(uploaded.name).toBe('input.geojson')
    expect(uploaded.type).toBe('application/geo+json')
    // The geometry must be wrapped in a FeatureCollection so the IA's
    // geopandas/fiona reader can parse it.
    expect(JSON.parse(await uploaded.text())).toEqual({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: mockGeometry,
          properties: {}
        }
      ]
    })
  })

  it('should propagate error and both geometry fields on non-ok response', async () => {
    const mockReturnedOriginalGeometry = {
      type: 'FeatureCollection',
      features: []
    }
    const mockReturnedWgs84Geometry = {
      type: 'FeatureCollection',
      features: []
    }

    mockCheckBoundary(() =>
      HttpResponse.json(
        {
          error: 'Invalid geometry',
          boundaryGeometryOriginal: mockReturnedOriginalGeometry,
          boundaryGeometryWgs84: mockReturnedWgs84Geometry
        },
        { status: statusCodes.badRequest }
      )
    )

    const result = await checkBoundaryGeometry(mockGeometry)

    expect(result).toEqual({
      error: 'Invalid geometry',
      statusCode: statusCodes.badRequest,
      boundaryGeometryOriginal: mockReturnedOriginalGeometry,
      boundaryGeometryWgs84: mockReturnedWgs84Geometry
    })
  })

  it('should return error on network failure', async () => {
    mockCheckBoundary(() => HttpResponse.error())

    const result = await checkBoundaryGeometry(mockGeometry)

    expect(result).toEqual({
      error: 'impact_assessor_unreachable'
    })
  })

  it('should return error when intersectingEdps is missing from the response', async () => {
    mockCheckBoundary(() =>
      HttpResponse.json({
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] }
      })
    )

    const result = await checkBoundaryGeometry(mockGeometry)

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should return error when intersectingEdps is not an array', async () => {
    mockCheckBoundary(() =>
      HttpResponse.json({
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] },
        intersectingEdps: null
      })
    )

    const result = await checkBoundaryGeometry(mockGeometry)

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should return error when intersectingExcludedAreas is missing from the response', async () => {
    mockCheckBoundary(() =>
      HttpResponse.json({
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] },
        intersectingEdps: []
      })
    )

    const result = await checkBoundaryGeometry(mockGeometry)

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should return error when intersectingExcludedAreas is not an array', async () => {
    mockCheckBoundary(() =>
      HttpResponse.json({
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] },
        intersectingEdps: [],
        intersectingExcludedAreas: 'not-an-array'
      })
    )

    const result = await checkBoundaryGeometry(mockGeometry)

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should return error when the response body is unexpected JSON', async () => {
    mockCheckBoundary(() => HttpResponse.json({ status: 'ok' }))

    const result = await checkBoundaryGeometry(mockGeometry)

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should return error when intersectingEdps is present but geometry fields are missing', async () => {
    mockCheckBoundary(() => HttpResponse.json({ intersectingEdps: [] }))

    const result = await checkBoundaryGeometry(mockGeometry)

    expect(result.error).toBeDefined()
    expect(result.geojson).toBeUndefined()
  })

  it('should pass through a FeatureCollection input unchanged', async () => {
    const featureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: mockGeometry,
          properties: { name: 'site-a' }
        }
      ]
    }

    let uploaded
    mockCheckBoundary(async ({ request }) => {
      uploaded = (await request.formData()).get('geometry_file')
      return HttpResponse.json({
        boundaryGeometryOriginal: {},
        boundaryGeometryWgs84: {},
        intersectingEdps: [],
        intersectingExcludedAreas: []
      })
    })

    await checkBoundaryGeometry(featureCollection)

    expect(JSON.parse(await uploaded.text())).toEqual(featureCollection)
  })

  it('should wrap a Feature input in a FeatureCollection', async () => {
    const feature = {
      type: 'Feature',
      geometry: mockGeometry,
      properties: { name: 'site-b' }
    }

    let uploaded
    mockCheckBoundary(async ({ request }) => {
      uploaded = (await request.formData()).get('geometry_file')
      return HttpResponse.json({
        boundaryGeometryOriginal: {},
        boundaryGeometryWgs84: {},
        intersectingEdps: [],
        intersectingExcludedAreas: []
      })
    })

    await checkBoundaryGeometry(feature)

    expect(JSON.parse(await uploaded.text())).toEqual({
      type: 'FeatureCollection',
      features: [feature]
    })
  })
})

describe('compareBoundaries', () => {
  const COMPARE_URL = 'http://localhost:8085/compare-boundaries'
  const boundaryOriginal = { type: 'Polygon', coordinates: [] }
  const boundaryNew = { type: 'Polygon', coordinates: [[[0, 0]]] }

  beforeEach(() => {
    vi.spyOn(config, 'get').mockImplementation((key) =>
      key === 'tracing.header' ? 'x-cdp-request-id' : null
    )
    delete process.env.ENVIRONMENT
  })

  it('should post both boundaries and return boundariesMatch', async () => {
    let capturedBody
    mswServer.use(
      http.post(COMPARE_URL, async ({ request }) => {
        capturedBody = await request.json()
        return HttpResponse.json({ boundariesMatch: true })
      })
    )

    const result = await compareBoundaries({ boundaryOriginal, boundaryNew })

    expect(result).toEqual({ boundariesMatch: true })
    expect(capturedBody).toEqual({ boundaryOriginal, boundaryNew })
  })

  it('should return the status code on a non-ok response', async () => {
    mswServer.use(
      http.post(COMPARE_URL, () =>
        HttpResponse.json({}, { status: statusCodes.badRequest })
      )
    )

    const result = await compareBoundaries({ boundaryOriginal, boundaryNew })

    expect(result.statusCode).toBe(400)
    expect(result.error).toBeDefined()
  })

  it('should return an error when boundariesMatch is not a boolean', async () => {
    mswServer.use(
      http.post(COMPARE_URL, () =>
        HttpResponse.json({ boundariesMatch: 'yes' })
      )
    )

    const result = await compareBoundaries({ boundaryOriginal, boundaryNew })

    expect(result).toEqual({ error: expect.any(String) })
  })

  it('should return an error when the impact assessor is unreachable', async () => {
    mswServer.use(http.post(COMPARE_URL, () => HttpResponse.error()))

    const result = await compareBoundaries({ boundaryOriginal, boundaryNew })

    expect(result).toEqual({ error: expect.any(String) })
  })
})

describe('getBoundaryLpaNames', () => {
  const originalApiKey = config.get('impactAssessorApiKey')

  beforeEach(() => {
    config.set('impactAssessorApiKey', testApiKey)
  })

  afterEach(() => {
    config.set('impactAssessorApiKey', originalApiKey)
    mswServer.events.removeAllListeners()
  })

  it('should send the boundary with the API key and return the LPA names', async () => {
    let apiKey
    mswServer.events.on('request:start', ({ request }) => {
      apiKey = request.headers.get('x-api-key')
    })
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)

    const lpaNames = await getBoundaryLpaNames(boundaryGeometryWgs84)

    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
    expect(apiKey).toBe(testApiKey)
    expect(requests).toEqual([{ boundary: boundaryGeometryWgs84 }])
  })

  it('should return an empty list when no LPA overlaps the boundary', async () => {
    mswServer.use(boundaryLpasHandler([]))

    expect(await getBoundaryLpaNames(boundaryGeometryWgs84)).toEqual([])
  })

  it.each([
    { case: 'the request fails', handler: failedBoundaryLpasHandler },
    {
      case: 'it responds with an error',
      handler: unnamedLpaBoundaryLpasHandler
    },
    {
      case: 'the response has no names',
      handler: () => http.post(boundaryLpasUrl(), () => HttpResponse.json({}))
    },
    {
      case: 'a name is blank',
      handler: () => boundaryLpasHandler([LPA_BROADLAND, ''])
    },
    {
      case: 'a name is repeated',
      handler: () => boundaryLpasHandler([LPA_BROADLAND, LPA_BROADLAND])
    },
    {
      case: 'the response is not JSON',
      handler: () => http.post(boundaryLpasUrl(), notJson)
    }
  ])('should return null when $case', async ({ handler }) => {
    mswServer.use(handler())

    expect(await getBoundaryLpaNames(boundaryGeometryWgs84)).toBeNull()
  })

  it('should return null when it does not answer within 10 seconds', async () => {
    const timeout = shortenTimeouts()
    mswServer.use(
      http.post(boundaryLpasUrl(), async () => {
        await delay('infinite')
      })
    )

    expect(await getBoundaryLpaNames(boundaryGeometryWgs84)).toBeNull()
    expect(timeout).toHaveBeenCalledWith(10_000)
  })

  it("should log the impact assessor's error code when it responds with an error", async () => {
    const errorSpy = vi.spyOn(createLogger(), 'error')
    mswServer.use(unnamedLpaBoundaryLpasHandler())

    await getBoundaryLpaNames(boundaryGeometryWgs84)

    expect(errorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining(UNNAMED_LPA_ERROR.code)
      }),
      expect.any(String)
    )
  })
})

describe('getEdpCapacity', () => {
  const edpId = testEdpId

  it('should return the capacity of the EDP', async () => {
    const edpIdsLookedUp = mockEdpLookup({ mswServer })

    expect(await getEdpCapacity({ edpId })).toBe(testEdpCapacity)
    expect(edpIdsLookedUp).toEqual([String(edpId)])
  })

  it.each([
    [
      'has no such EDP',
      statusCodes.notFound,
      statusCodes.notFound,
      `No EDP with id ${edpId}`
    ],
    [
      'fails',
      statusCodes.internalServerError,
      statusCodes.badGateway,
      'The EDP could not be looked up'
    ]
  ])(
    'should throw when the impact assessor %s',
    async (_, status, expectedStatusCode, message) => {
      mockEdpLookup({ mswServer, status })

      await expect(getEdpCapacity({ edpId })).rejects.toMatchObject({
        message,
        output: { statusCode: expectedStatusCode }
      })
    }
  )

  it('should log the address and status when the EDP cannot be looked up', async () => {
    const errorSpy = vi.spyOn(createLogger(), 'error')
    mockEdpLookup({ mswServer, status: statusCodes.internalServerError })

    await expect(getEdpCapacity({ edpId })).rejects.toThrow()

    expect(errorSpy).toHaveBeenCalledWith(
      expect.any(Error),
      `EDP lookup failed - url: ${getImpactAssessorUrl()}/edps/${edpId}, statusCode: 500`
    )
  })

  it('should throw a bad gateway when the impact assessor returns a capacity of 0', async () => {
    mockEdpLookup({ mswServer, capacity: 0 })

    await expect(getEdpCapacity({ edpId })).rejects.toMatchObject({
      message: 'EDP lookup returned no valid capacity',
      output: { statusCode: statusCodes.badGateway }
    })
  })

  it('should throw a bad gateway when the impact assessor returns no capacity', async () => {
    mswServer.use(
      http.get(edpUrl(), () => HttpResponse.json(edpResponse({ edpId })))
    )

    await expect(getEdpCapacity({ edpId })).rejects.toMatchObject({
      output: { statusCode: statusCodes.badGateway }
    })
  })

  it('should throw a bad gateway when the response is not JSON', async () => {
    mswServer.use(http.get(edpUrl(), notJson))

    await expect(getEdpCapacity({ edpId })).rejects.toMatchObject({
      message: 'Impact assessor returned a body that is not JSON',
      output: { statusCode: statusCodes.badGateway }
    })
  })

  it('should throw a bad gateway when the impact assessor cannot be reached', async () => {
    mswServer.use(http.get(edpUrl(), () => HttpResponse.error()))

    await expect(getEdpCapacity({ edpId })).rejects.toMatchObject({
      message: 'Impact assessor unreachable',
      output: { statusCode: statusCodes.badGateway }
    })
  })

  it('should throw a bad gateway when the impact assessor does not answer within 10 seconds', async () => {
    const timeout = shortenTimeouts()
    mswServer.use(
      http.get(edpUrl(), async () => {
        await delay('infinite')
      })
    )

    await expect(getEdpCapacity({ edpId })).rejects.toMatchObject({
      output: { statusCode: statusCodes.badGateway }
    })
    expect(timeout).toHaveBeenCalledWith(10_000)
  })
})

describe('recalculateLevy', () => {
  const levyRequest = {
    edpId: quoteLevy.edpId,
    units: 10,
    requestDate: new Date('2026-09-14T10:30:00.000Z')
  }

  it('should price the levy for the EDP, units and date', async () => {
    const requests = mockLevyEndpoint({ mswServer })

    const levy = await recalculateLevy(levyRequest)

    expect(requests).toEqual([
      {
        edpId: quoteLevy.edpId,
        units: 10,
        requestDate: '2026-09-14T10:30:00.000Z'
      }
    ])
    expect(levy).toEqual({
      ...quoteLevy,
      calculationDate: new Date(quoteLevy.calculationDate)
    })
  })

  it.each([
    ['cannot price the levy', 422],
    ['has no base price for the EDP', statusCodes.notFound]
  ])(
    'should throw a bad gateway when the impact assessor %s',
    async (_, status) => {
      mockLevyEndpoint({ mswServer, status })

      await expect(recalculateLevy(levyRequest)).rejects.toMatchObject({
        message: 'The levy could not be calculated',
        output: { statusCode: statusCodes.badGateway }
      })
    }
  )

  it('should log the EDP, address and status when the levy cannot be priced', async () => {
    const errorSpy = vi.spyOn(createLogger(), 'error')
    mockLevyEndpoint({ mswServer, status: statusCodes.notFound })

    await expect(recalculateLevy(levyRequest)).rejects.toThrow()

    expect(errorSpy).toHaveBeenCalledWith(
      expect.any(Error),
      `Levy calculation failed for EDP ${quoteLevy.edpId} - url: ${levyUrl()}, statusCode: 404`
    )
  })

  it('should throw a bad gateway when the levy has no EDP', async () => {
    mockLevyEndpoint({ mswServer, levy: { ...quoteLevy, edpId: undefined } })

    await expect(recalculateLevy(levyRequest)).rejects.toMatchObject({
      message: 'Levy endpoint returned an invalid levy',
      output: { statusCode: statusCodes.badGateway }
    })
  })

  it('should throw a bad gateway when the impact assessor cannot be reached', async () => {
    mswServer.use(http.post(levyUrl(), () => HttpResponse.error()))

    await expect(recalculateLevy(levyRequest)).rejects.toMatchObject({
      message: 'Impact assessor unreachable',
      output: { statusCode: statusCodes.badGateway }
    })
  })

  it('should throw a bad gateway when the response is not JSON', async () => {
    mswServer.use(http.post(levyUrl(), notJson))

    await expect(recalculateLevy(levyRequest)).rejects.toMatchObject({
      message: 'Impact assessor returned a body that is not JSON',
      output: { statusCode: statusCodes.badGateway }
    })
  })

  it('should throw a bad gateway when the impact assessor does not answer within 10 seconds', async () => {
    const timeout = shortenTimeouts()
    mswServer.use(
      http.post(levyUrl(), async () => {
        await delay('infinite')
      })
    )

    await expect(recalculateLevy(levyRequest)).rejects.toMatchObject({
      output: { statusCode: statusCodes.badGateway }
    })
    expect(timeout).toHaveBeenCalledWith(10_000)
  })
})
