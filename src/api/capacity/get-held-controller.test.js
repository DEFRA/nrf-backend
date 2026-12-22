import { randomInt } from 'node:crypto'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { insertQuoteRow } from '../../test-utils/capacity-test-helpers.js'
import {
  amendedUnits,
  heldUnits,
  originalUnits
} from '../../test-utils/fixtures/capacity.js'
import { INVALID_IDS } from '../../test-utils/fixtures/invalid-inputs.js'
import { getCapacityHeld } from '../../test-utils/quote-request-helpers.js'

describe('Capacity held endpoint', () => {
  const getServer = setupTestServer()
  let server
  let db
  let edpId

  // Other test files commit quotes in parallel, so each test has its own EDP
  beforeEach(() => {
    server = getServer()
    db = server.pg
    edpId = randomInt(1_000_000, 2_000_000_000)
  })

  it('should return 0 when no requests to use have been submitted in the EDP', async () => {
    expect(await getCapacityHeld({ server, edpId })).toEqual({
      statusCode: 200,
      body: { capacityHeld: 0 }
    })
  })

  it('should go up by the units of each request to use submitted', async () => {
    await insertQuoteRow({ db, answers: { edpId, units: heldUnits } })
    expect((await getCapacityHeld({ server, edpId })).body).toEqual({
      capacityHeld: heldUnits
    })

    await insertQuoteRow({ db, answers: { edpId, units: 100 } })
    expect((await getCapacityHeld({ server, edpId })).body).toEqual({
      capacityHeld: heldUnits + 100
    })
  })

  it('should go up by only the additional units of an amendment', async () => {
    const originalNrlReference = await insertQuoteRow({
      db,
      answers: { edpId, units: originalUnits }
    })
    await insertQuoteRow({
      db,
      answers: {
        edpId,
        units: amendedUnits,
        isAmendment: true,
        isOriginalNrl: true,
        originalNrlReference
      }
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
