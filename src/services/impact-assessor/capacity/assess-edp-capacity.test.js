import { assessEdpCapacity } from './assess-edp-capacity.js'
import { dbGetCapacityHeld } from '../../db/quotes/get-capacity-held.js'
import { setupTestServer } from '../../../test-utils/setup-test-server.js'
import {
  inRolledBackSnapshot,
  insertAmendedDevelopment
} from '../../../test-utils/capacity-test-helpers.js'
import {
  amendedUnits,
  capacityOutcome,
  originalUnits,
  secondAmendedUnits,
  testEdpId as edpId
} from '../../../test-utils/fixtures/capacity.js'

vi.mock('../../sns/publish-event.js')

/**
 * The request to assess, and the units its EDP has left.
 * @typedef {object} AssessedRequest
 * @property {number} housingUnits
 * @property {number} remaining
 * @property {boolean} [isAmendment]
 */

describe('assessEdpCapacity', () => {
  const getServer = setupTestServer()
  const addedUnits = secondAmendedUnits - amendedUnits

  /**
   * Assesses a request to use in an EDP that holds an amended development and
   * has the given units remaining.
   * @param {AssessedRequest} params
   * @returns {ReturnType<typeof assessEdpCapacity>}
   */
  const assess = ({ housingUnits, remaining, isAmendment = true }) =>
    inRolledBackSnapshot({
      pool: getServer().pg,
      callback: async (db) => {
        const { original } = await insertAmendedDevelopment(db)
        const held = await dbGetCapacityHeld({ db, edpId })
        return assessEdpCapacity({
          db,
          edpId,
          edpCapacity: held + remaining,
          housingUnits,
          originalNrlReference: isAmendment ? original : undefined
        })
      }
    })

  it.each([
    [
      'enough capacity when the units added to the development fit',
      { housingUnits: secondAmendedUnits, remaining: addedUnits },
      capacityOutcome.enough
    ],
    [
      'not enough capacity when the units added to the development do not fit',
      { housingUnits: secondAmendedUnits, remaining: addedUnits - 1 },
      capacityOutcome.notEnough
    ],
    [
      'not enough capacity when a request that is not an amendment does not fit',
      {
        housingUnits: secondAmendedUnits,
        remaining: addedUnits,
        isAmendment: false
      },
      capacityOutcome.notEnough
    ],
    [
      'that the original covers the units when none are added to it',
      { housingUnits: originalUnits, remaining: 0 },
      capacityOutcome.originalCovers
    ]
  ])('should report %s', async (_, request, expected) => {
    expect(await assess(request)).toBe(expected)
  })
})
