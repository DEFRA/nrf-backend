import { publishReassessment } from './publish-reassessment.js'
import { publishQuoteMessage } from './publish-quote-message.js'
import { dbGetBoundaryToAssess } from '../../../services/db/quotes/request-to-use-boundary.js'
import { boundaryGeojson } from '../../../test-utils/fixtures/boundaryGeojson.js'
import { commitmentLevy } from '../../../test-utils/fixtures/quotePayloads.js'

vi.mock('./publish-quote-message.js')
vi.mock('../../../services/db/quotes/request-to-use-boundary.js')

describe('publishReassessment', () => {
  const reference = 'NRL-000314'
  const impactRequestedAt = new Date('2026-12-18T10:30:15.123Z')
  const request = { pg: { query: vi.fn() }, logger: { info: vi.fn() } }
  const savedBoundary = { type: 'Polygon', coordinates: [] }

  const publish = (reassessImpact) =>
    publishReassessment({
      request,
      reference,
      levy: commitmentLevy,
      reassessImpact,
      impactRequestedAt,
      traceId: 'trace-1'
    })

  beforeEach(() => {
    vi.mocked(dbGetBoundaryToAssess).mockResolvedValue(savedBoundary)
    vi.mocked(publishQuoteMessage).mockResolvedValue(true)
  })

  it('should request the assessment of the new boundary for the accepted units', async () => {
    await publish({
      boundary: { boundaryEntryType: 'draw', boundaryGeojson }
    })

    expect(dbGetBoundaryToAssess).not.toHaveBeenCalled()
    expect(publishQuoteMessage).toHaveBeenCalledWith({
      quoteData: {
        reference,
        boundaryGeojson,
        housingUnits: commitmentLevy.units,
        impactRequestedAt
      },
      logger: request.logger,
      traceId: 'trace-1'
    })
  })

  it("should request the assessment of the saved boundary in the accepted levy's EDP when only the units changed", async () => {
    await publish({})

    expect(dbGetBoundaryToAssess).toHaveBeenCalledWith({
      db: request.pg,
      reference
    })
    expect(
      publishQuoteMessage.mock.calls[0][0].quoteData.boundaryGeojson
    ).toEqual({
      boundaryGeometryOriginal: savedBoundary,
      intersectingEdps: [
        { label: commitmentLevy.edpName, edpId: commitmentLevy.edpId }
      ]
    })
  })

  it('should not throw when the request cannot be published', async () => {
    vi.mocked(publishQuoteMessage).mockRejectedValue(new Error('SNS is down'))

    await expect(publish({})).resolves.toBeUndefined()
  })

  it('should not throw when the saved boundary cannot be read', async () => {
    vi.mocked(dbGetBoundaryToAssess).mockRejectedValue(new Error('db is down'))

    await expect(publish({})).resolves.toBeUndefined()
    expect(publishQuoteMessage).not.toHaveBeenCalled()
  })
})
