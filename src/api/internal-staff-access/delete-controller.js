import Boom from '@hapi/boom'
import { dbDeleteInternalStaffAccess } from '../../services/db/internal-staff-access/delete-internal-staff-access.js'
import { idParamSchema } from '../validation/id-param-schema.js'

/**
 * @openapi
 * /internal-staff-access/{id}:
 *   delete:
 *     tags:
 *       - Internal staff access
 *     summary: Remove a person's access
 *     description: >
 *       Deletes the row. The caller records who removed it in the audit trail.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: The row that was removed
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/InternalStaffAccess'
 *       400:
 *         description: Id invalid
 *       404:
 *         description: No access with this id
 */
export const deleteController = {
  options: {
    validate: {
      params: idParamSchema
    }
  },
  async handler(request, h) {
    const removed = await dbDeleteInternalStaffAccess({
      db: request.pg,
      id: request.params.id
    })

    if (!removed) {
      throw Boom.notFound('No internal staff access with this id')
    }

    return h.response(removed)
  }
}
