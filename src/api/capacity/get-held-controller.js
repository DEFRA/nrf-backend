import { dbGetCapacityHeld } from '../../services/db/quotes/get-capacity-held.js'
import { idParamSchema } from '../validation/id-param-schema.js'

/**
 * @openapi
 * /edps/{id}/capacity-held:
 *   get:
 *     tags:
 *       - Capacity
 *     summary: Get the housing units ring fenced in an EDP
 *     description: >
 *       The units held by commitment certificates for quotes in the EDP, as
 *       the capacity check counts them: a development whose original
 *       certificate has been amended counts once, at the most units on any of
 *       its certificates. EDPs belong to the impact assessor, so
 *       an id it does not know holds 0 units rather than being not found.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *           minimum: 1
 *         description: The impact assessor's id for the EDP
 *     responses:
 *       200:
 *         description: The units held
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required:
 *                 - capacityHeld
 *               properties:
 *                 capacityHeld:
 *                   type: integer
 *                   minimum: 0
 *                   example: 15000
 *       400:
 *         description: Id invalid
 */
export const getCapacityHeldController = {
  options: {
    validate: {
      params: idParamSchema
    }
  },
  async handler(request, h) {
    const capacityHeld = await dbGetCapacityHeld({
      db: request.pg,
      edpId: request.params.id
    })
    return h.response({ capacityHeld })
  }
}
