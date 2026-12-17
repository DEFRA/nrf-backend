import Boom from '@hapi/boom'
import { dbDeletePrivateBetaUser } from '../../services/db/private-beta-users/delete-private-beta-user.js'
import { idParamSchema } from '../validation/id-param-schema.js'

/**
 * @openapi
 * /private-beta-users/{id}:
 *   delete:
 *     tags:
 *       - Private beta users
 *     summary: Remove a person from the private beta list
 *     description: >
 *       Deletes the row. The caller records who removed them, and at whose
 *       request, in the audit trail.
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
 *               $ref: '#/components/schemas/PrivateBetaUser'
 *       400:
 *         description: Id invalid
 *       404:
 *         description: No user with this id
 */
export const deleteController = {
  options: {
    validate: {
      params: idParamSchema
    }
  },
  async handler(request, h) {
    const removed = await dbDeletePrivateBetaUser({
      db: request.pg,
      id: request.params.id
    })

    if (!removed) {
      throw Boom.notFound('No private beta user with this id')
    }

    return h.response(removed)
  }
}
