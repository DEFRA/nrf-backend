import { http, HttpResponse } from 'msw'
import { changeCommittedQuote } from '../../test-utils/allow-committed-changes.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import {
  testReference,
  unknownReference,
  validQuotePayload
} from '../../test-utils/fixtures/quotePayloads.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { boundaryGeometryWgs84 } from '../../test-utils/fixtures/boundaryGeojson.js'
import {
  createCommittedQuote,
  createQuote,
  sendImpactAssessment,
  sendCommitmentCertificateRequest
} from '../../test-utils/quote-request-helpers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

const COMPARE_URL = 'http://localhost:8085/compare-boundaries'
const currentBoundaryGeoJson = boundaryGeometryWgs84
const originalHousingUnits = validQuotePayload.housingUnits
// Fewer than the units of a quote created with validQuotePayload, so a
// certificate for that quote covers it. Kept small because test files share a
// database: a quote committed with hundreds of units shifts the capacity the
// capacity check tests find held while they run in parallel.
const fewerUnits = 8

describe('Compare boundaries endpoint', () => {
  const getServer = setupTestServer()
  const mswServer = setupImpactAssessorMswServer()
  let compareRequests

  const mockCompare = (response = { boundariesMatch: true }, status = 200) => {
    compareRequests = []
    mswServer.use(
      http.post(COMPARE_URL, async ({ request }) => {
        compareRequests.push(await request.json())
        return HttpResponse.json(response, { status })
      })
    )
  }

  const createQuoteReference = async ({ committed = true } = {}) => {
    const postResponse = await createQuote(getServer())
    const { reference } = JSON.parse(postResponse.payload)
    if (committed) {
      await sendImpactAssessment({ server: getServer(), reference })
      await sendCommitmentCertificateRequest({ server: getServer(), reference })
    }
    return reference
  }

  const compare = (payload) =>
    getServer().inject({
      method: 'POST',
      url: '/quotes/compare-boundaries',
      payload
    })

  beforeEach(() => {
    mockNotifyClient()
    mockCompare()
  })

  it('should send the original quote boundary and the supplied boundary to the impact assessor and return the result', async () => {
    const originalReference = await createQuoteReference()

    const response = await compare({
      originalReference,
      currentBoundaryGeoJson
    })

    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.payload)).toEqual({
      boundariesMatch: true,
      originalHousingUnits
    })
    expect(compareRequests).toHaveLength(1)
    expect(compareRequests[0]).toEqual({
      boundaryOriginal: expect.objectContaining({ type: expect.any(String) }),
      boundaryNew: currentBoundaryGeoJson
    })
  })

  it('should leave out whether the original certificate covers the quote when the current housing units are not sent', async () => {
    const originalReference = await createQuoteReference()

    const response = await compare({
      originalReference,
      currentBoundaryGeoJson
    })

    expect(JSON.parse(response.payload)).toEqual({
      boundariesMatch: true,
      originalHousingUnits
    })
  })

  it.each([
    {
      scenario: 'the original certificate is for more units',
      certificateUnits: originalHousingUnits,
      currentUnits: fewerUnits,
      covers: true
    },
    {
      scenario: 'the original certificate is for the same number of units',
      certificateUnits: fewerUnits,
      currentUnits: fewerUnits,
      covers: true
    },
    {
      scenario: 'the original certificate is for fewer units',
      certificateUnits: fewerUnits,
      currentUnits: originalHousingUnits,
      covers: false
    }
  ])(
    'should say whether the original certificate covers the quote when $scenario',
    async ({ certificateUnits, currentUnits, covers }) => {
      const originalReference = await createCommittedQuote({
        server: getServer(),
        units: certificateUnits
      })

      const response = await compare({
        originalReference,
        currentBoundaryGeoJson,
        currentHousingUnits: currentUnits
      })

      expect(response.statusCode).toBe(200)
      expect(JSON.parse(response.payload)).toEqual({
        boundariesMatch: true,
        originalHousingUnits: certificateUnits,
        originalCoversUnits: covers
      })
    }
  )

  it('should report 0 housing units when the original quote has none', async () => {
    const originalReference = await createQuoteReference()
    await changeCommittedQuote({
      db: getServer().pg,
      sql: 'UPDATE quotes SET residential_building_count = NULL WHERE reference = $1',
      values: [originalReference]
    })

    const response = await compare({
      originalReference,
      currentBoundaryGeoJson,
      currentHousingUnits: fewerUnits
    })

    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.payload)).toEqual({
      boundariesMatch: true,
      originalHousingUnits: 0,
      originalCoversUnits: false
    })
  })

  it('should return the impact assessor result when the boundaries differ', async () => {
    mockCompare({ boundariesMatch: false })
    const originalReference = await createQuoteReference()

    const response = await compare({
      originalReference,
      currentBoundaryGeoJson
    })

    expect(JSON.parse(response.payload)).toEqual({
      boundariesMatch: false,
      originalHousingUnits
    })
  })

  it('should return 404 when the original quote is unknown', async () => {
    const response = await compare({
      originalReference: unknownReference,
      currentBoundaryGeoJson
    })

    expect(response.statusCode).toBe(404)
    expect(compareRequests).toEqual([])
  })

  it('should return 404 when the original quote has no commitment certificate', async () => {
    const originalReference = await createQuoteReference({ committed: false })

    const response = await compare({
      originalReference,
      currentBoundaryGeoJson
    })

    expect(response.statusCode).toBe(404)
    expect(compareRequests).toEqual([])
  })

  it('should respond boundariesMatch false without calling the impact assessor when the original quote has no readable boundary', async () => {
    const originalReference = await createQuoteReference()
    await changeCommittedQuote({
      db: getServer().pg,
      sql: 'UPDATE quotes SET boundary_geodata = ST_SetSRID(boundary_geodata, 1) WHERE reference = $1',
      values: [originalReference]
    })

    const response = await compare({
      originalReference,
      currentBoundaryGeoJson
    })

    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.payload)).toEqual({
      boundariesMatch: false,
      originalHousingUnits
    })
    expect(compareRequests).toEqual([])
  })

  it('should pass through the impact assessor error status', async () => {
    mockCompare({}, 422)
    const originalReference = await createQuoteReference()

    const response = await compare({
      originalReference,
      currentBoundaryGeoJson
    })

    expect(response.statusCode).toBe(422)
    expect(JSON.parse(response.payload)).toHaveProperty('error')
  })

  it('should return 502 when the impact assessor is unreachable', async () => {
    mswServer.use(http.post(COMPARE_URL, () => HttpResponse.error()))
    const originalReference = await createQuoteReference()

    const response = await compare({
      originalReference,
      currentBoundaryGeoJson
    })

    expect(response.statusCode).toBe(502)
  })

  it.each([
    {
      scenario: 'the boundary is missing',
      payload: { originalReference: 'NRL-000001' }
    },
    {
      scenario: 'the boundary is not an object',
      payload: {
        originalReference: 'NRL-000001',
        currentBoundaryGeoJson: 'not-an-object'
      }
    },
    {
      scenario: 'the boundary type is not GeoJSON',
      payload: {
        originalReference: 'NRL-000001',
        currentBoundaryGeoJson: { type: 'Circle' }
      }
    },
    {
      scenario: 'the reference is missing',
      payload: { currentBoundaryGeoJson }
    },
    {
      scenario: 'the reference is in the wrong format',
      payload: { originalReference: 'bad', currentBoundaryGeoJson }
    },
    {
      scenario: 'the housing units are not a number',
      payload: {
        originalReference: testReference,
        currentBoundaryGeoJson,
        currentHousingUnits: 'ten'
      }
    }
  ])('should return 400 when $scenario', async ({ payload }) => {
    const response = await compare(payload)

    expect(response.statusCode).toBe(400)
  })
})
