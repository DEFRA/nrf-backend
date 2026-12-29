import { dbGetCapacityHeld } from '../db/quotes/get-capacity-held.js'
import { dbGetDevelopmentUnits } from '../db/quotes/get-development-units.js'
import { assessCapacity } from './assess-capacity.js'

/**
 * Whether the EDP has capacity left for a request to use, given the units its
 * commitment certificates hold now. The caller looks up the EDP's total
 * capacity first, so a transaction is not held open while the impact assessor
 * answers.
 *
 * @param {object} params
 * @param {import('../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.edpId
 * @param {number} params.edpCapacity the units the EDP can commit to in total
 * @param {number} params.housingUnits
 * @param {string | null} [params.originalNrlReference] the certificate the request amends, if any
 * @returns {Promise<import('./assess-capacity.js').CapacityOutcome>}
 */
export const assessEdpCapacity = async ({
  db,
  edpId,
  edpCapacity,
  housingUnits,
  originalNrlReference
}) => {
  const developmentUnits = await dbGetDevelopmentUnits({
    db,
    originalNrlReference,
    edpId
  })
  const capacityHeld = await dbGetCapacityHeld({ db, edpId })
  return assessCapacity({
    housingUnits,
    ...developmentUnits,
    capacityHeld,
    edpCapacity
  })
}
