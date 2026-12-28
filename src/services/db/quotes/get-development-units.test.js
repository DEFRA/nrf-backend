import { dbGetDevelopmentUnits } from './get-development-units.js'
import { setupTestServer } from '../../../test-utils/setup-test-server.js'
import {
  inRolledBackSnapshot,
  insertQuoteRow,
  moveQuoteToEdp
} from '../../../test-utils/capacity-test-helpers.js'
import { unknownReference } from '../../../test-utils/fixtures/quotePayloads.js'
import {
  amendedUnits,
  levyAmendment,
  originalUnits
} from '../../../test-utils/fixtures/capacity.js'

vi.mock('../../sns/publish-event.js')

const edpId = 1
const nothingCommitted = { originalUnits: null, committedUnits: 0 }
const originalOnly = { originalUnits, committedUnits: originalUnits }

describe('dbGetDevelopmentUnits', () => {
  const getServer = setupTestServer()

  /**
   * The units read for the reference `insertRows` returns, in a rolled back
   * snapshot.
   * @param {(db: import('../../../common/helpers/postgres.js').Db) => Promise<string>} insertRows
   */
  const unitsFor = (insertRows) =>
    inRolledBackSnapshot({
      pool: getServer().pg,
      callback: async (db) => {
        const originalNrlReference = await insertRows(db)
        return dbGetDevelopmentUnits({ db, originalNrlReference, edpId })
      }
    })

  it.each([
    ['the units of a certificate', { units: originalUnits }, originalOnly],
    [
      '0 for a certificate with no units',
      { units: null },
      { originalUnits: 0, committedUnits: 0 }
    ],
    [
      'nothing for a quote with no commitment certificate',
      { units: originalUnits, committed: false },
      nothingCommitted
    ],
    [
      'nothing for a certificate in another EDP',
      { units: originalUnits, edpId: edpId + 1 },
      nothingCommitted
    ]
  ])('should return %s', async (_, answers, expected) => {
    expect(await unitsFor((db) => insertQuoteRow({ db, answers }))).toEqual(
      expected
    )
  })

  it.each([
    ['moved out of the EDP', edpId, edpId + 1, nothingCommitted],
    ['moved into the EDP', edpId + 1, edpId, originalOnly]
  ])(
    'should read a certificate only in the EDP of its current levy when it was %s',
    async (_, firstEdpId, currentEdpId, expected) => {
      const units = await unitsFor(async (db) => {
        const reference = await insertQuoteRow({
          db,
          answers: { units: originalUnits, edpId: firstEdpId }
        })
        await moveQuoteToEdp({ db, reference, edpId: currentEdpId })
        return reference
      })

      expect(units).toEqual(expected)
    }
  )

  it.each([
    ['original', originalUnits, ({ original }) => original],
    ['amendment', amendedUnits, ({ amendment }) => amendment]
  ])(
    'should return the units of the named certificate and the most on any certificate of the development when the %s is named',
    async (_, namedUnits, getNamedReference) => {
      const units = await unitsFor(async (db) => {
        const original = await insertQuoteRow({
          db,
          answers: { units: originalUnits }
        })
        const amendment = await insertQuoteRow({
          db,
          answers: {
            units: amendedUnits,
            originalNrlReference: original,
            ...levyAmendment
          }
        })
        return getNamedReference({ original, amendment })
      })

      expect(units).toEqual({
        originalUnits: namedUnits,
        committedUnits: amendedUnits
      })
    }
  )

  it('should not count the certificates of other developments', async () => {
    const units = await unitsFor(async (db) => {
      await insertQuoteRow({ db, answers: { units: amendedUnits } })
      return insertQuoteRow({ db, answers: { units: originalUnits } })
    })

    expect(units).toEqual(originalOnly)
  })

  it.each([
    ['is unknown', unknownReference],
    ['is not given', undefined]
  ])(
    'should return nothing committed when the reference %s',
    async (_, originalNrlReference) => {
      expect(
        await dbGetDevelopmentUnits({
          db: getServer().pg,
          originalNrlReference,
          edpId
        })
      ).toEqual(nothingCommitted)
    }
  )
})
