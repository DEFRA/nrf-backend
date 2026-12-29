import { publishReassessment } from './publish-reassessment.js'
import { publishEvent } from '../../../services/sns/publish-event.js'
import { mockNotifyClient } from '../../../test-utils/mock-notify-client.js'
import { setupTestServer } from '../../../test-utils/setup-test-server.js'
import { setupImpactAssessorMswServer } from '../../../test-utils/impact-assessor-handlers.js'
import { createQuote } from '../../../test-utils/quote-request-helpers.js'
import {
  boundaryGeojson,
  drawnRequestToUseBoundary
} from '../../../test-utils/fixtures/boundaryGeojson.js'
import { IMPACT_REQUESTED_AT } from '../../../test-utils/fixtures/impact-requests.js'
import {
  commitmentLevy,
  unknownReference
} from '../../../test-utils/fixtures/quotePayloads.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../../services/send-email/notify-client.js')
vi.mock('../../../services/sns/publish-event.js')

setupImpactAssessorMswServer()

const TRACE_ID = 'trace-1'

describe('publishReassessment', () => {
  const getServer = setupTestServer()

  const createReference = async () => {
    const response = await createQuote(getServer())
    vi.mocked(publishEvent).mockClear()
    return JSON.parse(response.payload).reference
  }

  /**
   * @param {object} params
   * @param {string} params.reference
   * @param {import('../../../services/db/quotes/create-commitment-certificate.js').ReassessImpact} params.reassessImpact
   * @returns {Promise<void>}
   */
  const publish = ({ reference, reassessImpact }) =>
    publishReassessment({
      request: { pg: getServer().pg, logger: getServer().logger },
      reference,
      levy: commitmentLevy,
      reassessImpact,
      impactRequestedAt: new Date(IMPACT_REQUESTED_AT),
      traceId: TRACE_ID
    })

  const publishedMessage = () => vi.mocked(publishEvent).mock.calls[0][0].data

  beforeEach(() => {
    mockNotifyClient()
    vi.mocked(publishEvent).mockResolvedValue(true)
  })

  it('should request the assessment of the new boundary for the accepted units', async () => {
    const reference = await createReference()

    await publish({
      reference,
      reassessImpact: {
        boundary: drawnRequestToUseBoundary
      }
    })

    expect(publishEvent).toHaveBeenCalledTimes(1)
    expect(publishedMessage()).toEqual({
      reference,
      boundaryGeojson,
      housingUnits: commitmentLevy.units,
      impactRequestedAt: IMPACT_REQUESTED_AT,
      traceId: TRACE_ID
    })
  })

  it("should request the assessment of the saved boundary in the accepted levy's EDP when only the units changed", async () => {
    const reference = await createReference()

    await publish({ reference, reassessImpact: {} })

    const { boundaryGeometryOriginal, intersectingEdps } =
      publishedMessage().boundaryGeojson
    expect(boundaryGeometryOriginal).toMatchObject({
      type: boundaryGeojson.boundaryGeometryOriginal.type,
      crs: boundaryGeojson.boundaryGeometryOriginal.crs
    })
    expect(boundaryGeometryOriginal.coordinates[0]).toHaveLength(
      boundaryGeojson.boundaryGeometryOriginal.coordinates[0].length
    )
    expect(intersectingEdps).toEqual([
      { label: commitmentLevy.edpName, edpId: commitmentLevy.edpId }
    ])
  })

  it('should not throw when the request cannot be published', async () => {
    const reference = await createReference()
    vi.mocked(publishEvent).mockRejectedValue(new Error('SNS is down'))

    await expect(
      publish({ reference, reassessImpact: {} })
    ).resolves.toBeUndefined()
  })

  it('should not throw, or publish, when the saved boundary cannot be read', async () => {
    await expect(
      publish({ reference: unknownReference, reassessImpact: {} })
    ).resolves.toBeUndefined()
    expect(publishEvent).not.toHaveBeenCalled()
  })
})
