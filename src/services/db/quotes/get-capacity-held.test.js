import { setupTestServer } from '../../../test-utils/setup-test-server.js'
import {
  capacityAddedBy,
  insertQuoteRow
} from '../../../test-utils/capacity-test-helpers.js'
import {
  amendedUnits,
  originalUnits
} from '../../../test-utils/fixtures/capacity.js'

vi.mock('../../sns/publish-event.js')

const edpId = 1
const levyAmendment = { isAmendment: true, isOriginalNrl: true }

describe('dbGetCapacityHeld', () => {
  const getServer = setupTestServer()

  const addedBy = (insertRows) =>
    capacityAddedBy({ pool: getServer().pg, edpId, insertRows })

  it('should add the units of every quote with a commitment certificate and return a number', async () => {
    const added = await addedBy(async (db) => {
      await insertQuoteRow({ db, answers: { units: originalUnits } })
      await insertQuoteRow({ db, answers: { units: 200 } })
    })

    expect(added).toBe(originalUnits + 200)
  })

  it('should not add quotes in another EDP', async () => {
    const added = await addedBy((db) =>
      insertQuoteRow({
        db,
        answers: { units: originalUnits, edpId: edpId + 1 }
      })
    )

    expect(added).toBe(0)
  })

  it('should not add quotes without a commitment certificate', async () => {
    const added = await addedBy((db) =>
      insertQuoteRow({
        db,
        answers: { units: originalUnits, committed: false }
      })
    )

    expect(added).toBe(0)
  })

  it('should add only the units an amendment adds to its original', async () => {
    const added = await addedBy(async (db) => {
      const originalNrlReference = await insertQuoteRow({
        db,
        answers: { units: originalUnits }
      })
      await insertQuoteRow({
        db,
        answers: { units: amendedUnits, originalNrlReference, ...levyAmendment }
      })
    })

    expect(added).toBe(amendedUnits)
  })

  it('should add nothing for an amendment with no more units than its original', async () => {
    const added = await addedBy(async (db) => {
      const originalNrlReference = await insertQuoteRow({
        db,
        answers: { units: originalUnits }
      })
      await insertQuoteRow({
        db,
        answers: {
          units: originalUnits - 200,
          originalNrlReference,
          ...levyAmendment
        }
      })
    })

    expect(added).toBe(originalUnits)
  })

  it.each([
    [
      'its original has no commitment certificate',
      { units: originalUnits, committed: false },
      { isOriginalNrl: true },
      amendedUnits
    ],
    [
      'its original is in another EDP',
      { units: originalUnits, edpId: edpId + 1 },
      levyAmendment,
      amendedUnits
    ],
    [
      'the original permission did not rely on the levy',
      { units: originalUnits },
      { isOriginalNrl: false },
      originalUnits + amendedUnits
    ]
  ])(
    'should add all the units of an amendment when %s',
    async (_, original, amendment, expected) => {
      const added = await addedBy(async (db) => {
        const originalNrlReference = await insertQuoteRow({
          db,
          answers: original
        })
        await insertQuoteRow({
          db,
          answers: {
            units: amendedUnits,
            isAmendment: true,
            originalNrlReference,
            ...amendment
          }
        })
      })

      expect(added).toBe(expected)
    }
  )

  it('should count a quote with no units as none', async () => {
    const added = await addedBy((db) =>
      insertQuoteRow({ db, answers: { units: null } })
    )

    expect(added).toBe(0)
  })
})
