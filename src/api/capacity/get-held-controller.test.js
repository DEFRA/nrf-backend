import { randomInt } from 'node:crypto'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { insertQuoteRow } from '../../test-utils/capacity-test-helpers.js'
import {
  amendedUnits,
  heldUnits,
  levyAmendment,
  originalUnits
} from '../../test-utils/fixtures/capacity.js'
import { INVALID_IDS } from '../../test-utils/fixtures/invalid-inputs.js'
import { getCapacityHeld } from '../../test-utils/quote-request-helpers.js'

describe('Capacity held endpoint', () => {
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

  it('should go up by the units of each request to use submitted', async () => {
    await insertQuote({ units: heldUnits })
    expect((await getCapacityHeld({ server, edpId })).body).toEqual({
      capacityHeld: heldUnits
    })

    await insertQuote({ units: 100 })
    expect((await getCapacityHeld({ server, edpId })).body).toEqual({
      capacityHeld: heldUnits + 100
    })
  })

  it('should go up by only the additional units of an amendment', async () => {
    const originalNrlReference = await insertQuote({ units: originalUnits })
    await insertQuote({
      units: amendedUnits,
      originalNrlReference,
      ...levyAmendment
    })

    expect((await getCapacityHeld({ server, edpId })).body).toEqual({
      capacityHeld: amendedUnits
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
