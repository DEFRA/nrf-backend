import { dbGetDevelopmentReference } from './get-development-reference.js'
import { setupTestServer } from '../../../test-utils/setup-test-server.js'
import {
  inRolledBackSnapshot,
  insertAmendedDevelopment,
  insertQuoteRow,
  moveQuoteToEdp
} from '../../../test-utils/capacity-test-helpers.js'
import { unknownReference } from '../../../test-utils/fixtures/quotePayloads.js'
import {
  amendedUnits,
  levyAmendment,
  originalUnits,
  testEdpId as edpId
} from '../../../test-utils/fixtures/capacity.js'

vi.mock('../../sns/publish-event.js')

describe('dbGetDevelopmentReference', () => {
  const getServer = setupTestServer()

  /**
   * @param {(db: import('../../../common/helpers/postgres.js').Db) => Promise<{ named: string, expected: string }>} insertRows
   */
  const expectReference = async (insertRows) => {
    const { found, expected } = await inRolledBackSnapshot({
      pool: getServer().pg,
      callback: async (db) => {
        const { named, expected } = await insertRows(db)
        const found = await dbGetDevelopmentReference({
          db,
          originalNrlReference: named,
          edpId
        })
        return { found, expected }
      }
    })
    expect(found).toBe(expected)
  }

  it("should return the original's reference when an amendment is named", () =>
    expectReference(async (db) => {
      const { original, amendment } = await insertAmendedDevelopment(db)
      return { named: amendment, expected: original }
    }))

  it('should return the named reference when it is the original', () =>
    expectReference(async (db) => {
      const { original } = await insertAmendedDevelopment(db)
      return { named: original, expected: original }
    }))

  it('should return the named reference when the original of that amendment is in another EDP', () =>
    expectReference(async (db) => {
      const { original, amendment } = await insertAmendedDevelopment(db)
      await moveQuoteToEdp({ db, reference: original, edpId: edpId + 1 })
      return { named: amendment, expected: amendment }
    }))

  it('should return the named reference when the original of that amendment did not rely on the levy', () =>
    expectReference(async (db) => {
      const originalNrlReference = await insertQuoteRow({
        db,
        answers: { units: originalUnits }
      })
      const amendment = await insertQuoteRow({
        db,
        answers: {
          ...levyAmendment,
          units: amendedUnits,
          isOriginalNrl: false,
          originalNrlReference
        }
      })
      return { named: amendment, expected: amendment }
    }))

  it('should return the named reference when it has no certificate', () =>
    expectReference(async () => ({
      named: unknownReference,
      expected: unknownReference
    })))
})
