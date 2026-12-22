import { dbGetCommittedQuoteUnits } from './get-committed-quote-units.js'
import { setupTestServer } from '../../../test-utils/setup-test-server.js'
import {
  inRolledBackSnapshot,
  insertQuoteRow,
  moveQuoteToEdp
} from '../../../test-utils/capacity-test-helpers.js'
import { unknownReference } from '../../../test-utils/fixtures/quotePayloads.js'
import { originalUnits } from '../../../test-utils/fixtures/capacity.js'

vi.mock('../../sns/publish-event.js')

const edpId = 1

describe('dbGetCommittedQuoteUnits', () => {
  const getServer = setupTestServer()

  it.each([
    ['a committed quote', { units: originalUnits }, originalUnits],
    ['a committed quote with no units', { units: null }, 0],
    [
      'a quote with no commitment certificate',
      { units: originalUnits, committed: false },
      null
    ],
    [
      'a committed quote in another EDP',
      { units: originalUnits, edpId: edpId + 1 },
      null
    ]
  ])('should return the units of %s', async (_, answers, expected) => {
    const units = await inRolledBackSnapshot({
      pool: getServer().pg,
      callback: async (db) => {
        const reference = await insertQuoteRow({ db, answers })
        return dbGetCommittedQuoteUnits({ db, reference, edpId })
      }
    })

    expect(units).toBe(expected)
  })

  it.each([
    ['moved out of the EDP', edpId, edpId + 1, null],
    ['moved into the EDP', edpId + 1, edpId, originalUnits]
  ])(
    'should read a committed quote only in the EDP of its current levy when it was %s',
    async (_, firstEdpId, currentEdpId, expected) => {
      const units = await inRolledBackSnapshot({
        pool: getServer().pg,
        callback: async (db) => {
          const reference = await insertQuoteRow({
            db,
            answers: { units: originalUnits, edpId: firstEdpId }
          })
          await moveQuoteToEdp({ db, reference, edpId: currentEdpId })
          return dbGetCommittedQuoteUnits({ db, reference, edpId })
        }
      })

      expect(units).toBe(expected)
    }
  )

  it('should return null for an unknown reference', async () => {
    expect(
      await dbGetCommittedQuoteUnits({
        db: getServer().pg,
        reference: unknownReference,
        edpId
      })
    ).toBeNull()
  })
})
