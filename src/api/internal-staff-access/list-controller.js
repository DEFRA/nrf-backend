import { dbListInternalStaffAccess } from '../../services/db/internal-staff-access/list-internal-staff-access.js'
import { listQuerySchema } from './validation/schemas.js'

/**
 * @openapi
 * /internal-staff-access:
 *   get:
 *     tags:
 *       - Internal staff access
 *     summary: List the people who have an access type
 *     parameters:
 *       - in: query
 *         name: accessType
 *         required: true
 *         schema:
 *           type: string
 *           enum: [commitment_certificate]
 *     responses:
 *       200:
 *         description: The people with this access, newest first
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/InternalStaffAccess'
 *       400:
 *         description: Access type missing or unknown
 */
export const listController = {
  options: {
    validate: {
      query: listQuerySchema
    }
  },
  async handler(request, h) {
    const rows = await dbListInternalStaffAccess({
      db: request.pg,
      accessType: request.query.accessType
    })
    return h.response(rows)
  }
}
