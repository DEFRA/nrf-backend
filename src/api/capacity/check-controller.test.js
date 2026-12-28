import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'
import {
  unknownReference,
  validEdpsPayload
} from '../../test-utils/fixtures/quotePayloads.js'
import {
  amendedUnits,
  capacityOutcome,
  levyAmendment,
  originalUnits,
  secondAmendedUnits
} from '../../test-utils/fixtures/capacity.js'
import {
  checkCapacity,
  createCommittedQuote
} from '../../test-utils/quote-request-helpers.js'
import {
  leaveRemainingCapacity,
  mockEdpLookup,
  uniqueEdpId
} from '../../test-utils/capacity-test-helpers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

// The EDP the committed quotes' levy results are for
const { edpId } = validEdpsPayload.edps[0]

describe('Capacity check endpoint', () => {
  const getServer = setupTestServer()
  const mswServer = setupImpactAssessorMswServer()

  /**
   * @param {number} remaining
   * @returns {Promise<string[]>} the EDP ids looked up
   */
  const leaveRemaining = (remaining) =>
    leaveRemainingCapacity({
      server: getServer(),
      mswServer,
      edpId,
      remaining
    })

  /**
   * @param {import('../../test-utils/quote-request-helpers.js').CapacityCheckTestPayload} payload
   */
  const check = (payload) => checkCapacity({ server: getServer(), payload })

  beforeEach(() => {
    mockNotifyClient()
  })

  it('should return enough_capacity when the units fit the remaining capacity', async () => {
    const edpIdsLookedUp = await leaveRemaining(500)

    expect(await check({ housingUnits: 10, edpId })).toEqual({
      statusCode: 200,
      body: { outcome: capacityOutcome.enough }
    })
    expect(edpIdsLookedUp).toEqual([String(edpId)])
  })

  it('should return not_enough_capacity when the units are more than the remaining capacity', async () => {
    await leaveRemaining(0)

    expect(await check({ housingUnits: 1, edpId })).toEqual({
      statusCode: 200,
      body: { outcome: capacityOutcome.notEnough }
    })
  })

  describe('for an amendment', () => {
    let originalNrlReference

    beforeEach(async () => {
      originalNrlReference = await createCommittedQuote({
        server: getServer(),
        units: originalUnits
      })
      await leaveRemaining(500)
    })

    it('should compare only the units added to the original certificate', async () => {
      expect(
        await check({
          housingUnits: amendedUnits,
          originalNrlReference,
          edpId
        })
      ).toEqual({ statusCode: 200, body: { outcome: capacityOutcome.enough } })
    })

    it('should compare all the units when no original reference is sent', async () => {
      expect(await check({ housingUnits: amendedUnits, edpId })).toEqual({
        statusCode: 200,
        body: { outcome: capacityOutcome.notEnough }
      })
    })

    it('should compare all the units when the original reference has no commitment certificate', async () => {
      expect(
        await check({
          housingUnits: amendedUnits,
          originalNrlReference: unknownReference,
          edpId
        })
      ).toEqual({
        statusCode: 200,
        body: { outcome: capacityOutcome.notEnough }
      })
    })

    it('should compare all the units when the original certificate is in another EDP', async () => {
      const otherEdpId = edpId + 1
      await leaveRemainingCapacity({
        server: getServer(),
        mswServer,
        edpId: otherEdpId,
        remaining: 500
      })

      expect(
        await check({
          housingUnits: originalUnits,
          originalNrlReference,
          edpId: otherEdpId
        })
      ).toEqual({
        statusCode: 200,
        body: { outcome: capacityOutcome.notEnough }
      })
    })

    it.each([
      ['fewer', originalUnits - 200],
      ['the same', originalUnits]
    ])(
      'should return original_covers_units when the quote has %s units as the original',
      async (_, housingUnits) => {
        expect(
          await check({ housingUnits, originalNrlReference, edpId })
        ).toEqual({
          statusCode: 200,
          body: { outcome: capacityOutcome.originalCovers }
        })
      }
    )
  })

  it('should compare only the units added to those an earlier amendment committed', async () => {
    const server = getServer()
    const ownEdpId = uniqueEdpId()
    const originalNrlReference = await createCommittedQuote({
      server,
      units: originalUnits,
      edpId: ownEdpId
    })
    await createCommittedQuote({
      server,
      units: amendedUnits,
      edpId: ownEdpId,
      amendment: { ...levyAmendment, originalNrlReference }
    })
    await leaveRemainingCapacity({
      server,
      mswServer,
      edpId: ownEdpId,
      remaining: secondAmendedUnits - amendedUnits
    })

    expect(
      await check({
        housingUnits: secondAmendedUnits,
        originalNrlReference,
        edpId: ownEdpId
      })
    ).toEqual({ statusCode: 200, body: { outcome: capacityOutcome.enough } })
  })

  // The schema's rules are tested in nrf-library; this shows it is applied
  it('should return 400 when the EDP is missing', async () => {
    expect((await check({ housingUnits: 1 })).statusCode).toBe(400)
  })

  it.each([
    [404, 404],
    [502, 500]
  ])(
    'should return %i when the EDP lookup returns %i',
    async (expectedStatus, lookupStatus) => {
      mockEdpLookup({ mswServer, status: lookupStatus })

      expect((await check({ housingUnits: 1, edpId })).statusCode).toBe(
        expectedStatus
      )
    }
  )
})
