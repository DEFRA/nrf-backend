import { setupTestServer } from '../../../test-utils/setup-test-server.js'
import {
  capacityAddedBy,
  insertQuoteRow,
  moveQuoteToEdp
} from '../../../test-utils/capacity-test-helpers.js'
import {
  amendedUnits,
  levyAmendment,
  originalUnits,
  secondAmendedUnits
} from '../../../test-utils/fixtures/capacity.js'

vi.mock('../../sns/publish-event.js')

const edpId = 1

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

  it.each([
    ['moved out of the EDP', edpId, edpId + 1, 0],
    ['moved into the EDP', edpId + 1, edpId, originalUnits]
  ])(
    'should count a quote only in the EDP of its current levy when it was %s',
    async (_, firstEdpId, currentEdpId, expected) => {
      const added = await addedBy(async (db) => {
        const reference = await insertQuoteRow({
          db,
          answers: { units: originalUnits, edpId: firstEdpId }
        })
        await moveQuoteToEdp({ db, reference, edpId: currentEdpId })
      })

      expect(added).toBe(expected)
    }
  )

  it('should add all the units of an amendment whose original moved out of the EDP', async () => {
    const added = await addedBy(async (db) => {
      const originalNrlReference = await insertQuoteRow({
        db,
        answers: { units: originalUnits }
      })
      await moveQuoteToEdp({
        db,
        reference: originalNrlReference,
        edpId: edpId + 1
      })
      await insertQuoteRow({
        db,
        answers: { units: amendedUnits, originalNrlReference, ...levyAmendment }
      })
    })

    expect(added).toBe(amendedUnits)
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

  it.each([
    ['the original', ([original]) => original],
    ['the first amendment', ([, firstAmendment]) => firstAmendment]
  ])(
    'should count a development amended twice once, at its latest units, when the second amendment names %s',
    async (_, getNamedReference) => {
      const added = await addedBy(async (db) => {
        const original = await insertQuoteRow({
          db,
          answers: { units: originalUnits }
        })
        const firstAmendment = await insertQuoteRow({
          db,
          answers: {
            units: amendedUnits,
            originalNrlReference: original,
            ...levyAmendment
          }
        })
        await insertQuoteRow({
          db,
          answers: {
            units: secondAmendedUnits,
            originalNrlReference: getNamedReference([original, firstAmendment]),
            ...levyAmendment
          }
        })
      })

      expect(added).toBe(secondAmendedUnits)
    }
  )

  it('should count a quote with no units as none', async () => {
    const added = await addedBy((db) =>
      insertQuoteRow({ db, answers: { units: null } })
    )

    expect(added).toBe(0)
  })
})
