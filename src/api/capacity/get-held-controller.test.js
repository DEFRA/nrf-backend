import { randomInt } from 'node:crypto'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { insertQuoteRow } from '../../test-utils/capacity-test-helpers.js'
import {
  amendedUnits,
  heldUnits,
  levyAmendment,
  originalUnits
} from '../../test-utils/fixtures/capacity.js'
import { INVALID_IDS } from '../../test-utils/fixtures/invalid-inputs.js'
import {
  createCommittedQuote,
  getCapacityHeld
} from '../../test-utils/quote-request-helpers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

describe('Capacity held endpoint', () => {
  setupImpactAssessorMswServer()
  const getServer = setupTestServer()
  let server
  let db
  let edpId
  let insertedReferences

  // Other test files commit quotes in parallel, so each test has its own EDP
  beforeEach(() => {
    server = getServer()
    db = server.pg
    edpId = randomInt(1_000_000, 2_000_000_000)
    insertedReferences = []
  })

  // The endpoint reads through its own connection, so the rows have to be
  // committed and can't be rolled back
  afterEach(async () => {
    await db.query('DELETE FROM quotes WHERE reference = ANY($1)', [
      insertedReferences
    ])
  })

  /** Inserts a quote in the test's EDP, to be deleted after the test. */
  const insertQuote = async (answers) => {
    const reference = await insertQuoteRow({
      db,
      answers: { edpId, ...answers }
    })
    insertedReferences.push(reference)
    return reference
  }

  it('should return 0 when no requests to use have been submitted in the EDP', async () => {
    await insertQuote({ units: originalUnits, committed: false })

    expect(await getCapacityHeld({ server, edpId })).toEqual({
      statusCode: 200,
      body: { capacityHeld: 0 }
    })
  })

  describe('when requests to use are submitted', () => {
    beforeEach(() => {
      mockNotifyClient()
    })

    /**
     * Submits a request to use in the test's EDP, to be deleted after the test.
     * @param {{ units: number, amendment?: import('../../services/db/quotes/quote-row-mapper.js').RequestToUseAmendment }} answers
     * @returns {Promise<string>} the quote's reference
     */
    const submitRequestToUse = async (answers) => {
      const reference = await createCommittedQuote({
        server,
        edpId,
        ...answers
      })
      insertedReferences.push(reference)
      return reference
    }

    it('should go up by the units submitted', async () => {
      await submitRequestToUse({ units: heldUnits })
      expect((await getCapacityHeld({ server, edpId })).body).toEqual({
        capacityHeld: heldUnits
      })

      await submitRequestToUse({ units: 100 })
      expect((await getCapacityHeld({ server, edpId })).body).toEqual({
        capacityHeld: heldUnits + 100
      })
    })

    it('should go up by only the additional units when an amendment is submitted', async () => {
      const originalNrlReference = await submitRequestToUse({
        units: originalUnits
      })
      expect((await getCapacityHeld({ server, edpId })).body).toEqual({
        capacityHeld: originalUnits
      })

      await submitRequestToUse({
        units: amendedUnits,
        amendment: { ...levyAmendment, originalNrlReference }
      })
      expect((await getCapacityHeld({ server, edpId })).body).toEqual({
        capacityHeld: amendedUnits
      })
    })
  })

  it.each(INVALID_IDS)('should return 400 for the EDP id %s', async (id) => {
    const { statusCode } = await getCapacityHeld({
      server,
      edpId: id
    })

    expect(statusCode).toBe(400)
  })
})
