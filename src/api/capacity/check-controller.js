import { capacityCheckSchema } from '@defra/nrf-library'
import { dbGetCapacityHeld } from '../../services/db/quotes/get-capacity-held.js'
import { dbGetCommittedQuoteUnits } from '../../services/db/quotes/get-committed-quote-units.js'
import { getEdpCapacity } from '../../services/impact-assessor/impact-assessor.js'
import { assessCapacity } from './assess-capacity.js'

/**
 * @param {object} params
 * @param {import('../../common/helpers/postgres.js').Db} params.db
 * @param {string} [params.originalNrlReference]
 * @param {number} params.edpId
 * @returns {Promise<number | null>} the original certificate's units, or null when there is no committed original in the EDP
 */
const getOriginalUnits = ({ db, originalNrlReference, edpId }) =>
  originalNrlReference
    ? dbGetCommittedQuoteUnits({ db, reference: originalNrlReference, edpId })
    : Promise.resolve(null)

/**
 * @openapi
 * /capacity/check:
 *   post:
 *     tags:
 *       - Capacity
 *     summary: Check whether the EDP has capacity left for a request to use
 *     description: >
 *       Compares the housing units with the EDP's capacity, from the impact
 *       assessor, less the units held by commitment certificates for quotes
 *       in that EDP. For an amendment, send the original NRL reference: only
 *       the units added to the original certificate are compared, and when the
 *       original certificate covers all the units the outcome is
 *       original_covers_units. A reference with no commitment certificate, or
 *       whose quote is in another EDP, is ignored and all the units are
 *       compared. The check holds no capacity.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - housingUnits
 *               - edpId
 *             properties:
 *               housingUnits:
 *                 type: integer
 *                 minimum: 1
 *               originalNrlReference:
 *                 type: string
 *                 example: NRL-000001
 *               edpId:
 *                 type: integer
 *                 minimum: 1
 *                 description: The EDP the boundary lies in, as the boundary check reported it
 *     responses:
 *       200:
 *         description: The outcome of the check
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 outcome:
 *                   type: string
 *                   enum: [enough_capacity, not_enough_capacity, original_covers_units]
 *       400:
 *         description: Payload invalid
 *       404:
 *         description: The impact assessor has no EDP with that id
 *       502:
 *         description: The impact assessor failed or could not be reached
 */
export const checkCapacityController = {
  options: {
    validate: {
      payload: capacityCheckSchema
    }
  },
  async handler(request, h) {
    const { housingUnits, originalNrlReference, edpId } = request.payload
    const db = request.pg
    const [originalUnits, capacityHeld, edpCapacity] = await Promise.all([
      getOriginalUnits({ db, originalNrlReference, edpId }),
      dbGetCapacityHeld({ db, edpId }),
      getEdpCapacity({ edpId })
    ])
    const outcome = assessCapacity({
      housingUnits,
      originalUnits,
      capacityHeld,
      edpCapacity
    })
    return h.response({ outcome })
  }
}
