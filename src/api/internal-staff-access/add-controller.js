import Boom from '@hapi/boom'
import { dbAddInternalStaffAccess } from '../../services/db/internal-staff-access/add-internal-staff-access.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { addPayloadSchema } from './validation/schemas.js'

/**
 * @openapi
 * components:
 *   schemas:
 *     InternalStaffAccess:
 *       type: object
 *       properties:
 *         id:
 *           type: integer
 *         email:
 *           type: string
 *           description: Defra ID email of the person with access
 *         accessType:
 *           type: string
 *           enum: [commitment_certificate]
 *         createdByEmail:
 *           type: string
 *           description: Entra ID email of the admin who added them
 *         createdByName:
 *           type: string
 *           description: Entra ID name of the admin who added them
 *         createdAt:
 *           type: string
 *           format: date-time
 * /internal-staff-access:
 *   post:
 *     tags:
 *       - Internal staff access
 *     summary: Give a person an access type
 *     description: >
 *       The email is matched regardless of case. The caller sends who is adding
 *       the person because the backend only authenticates the calling service.
 *       The email travels in the body, not the URL, so it stays out of access logs.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [accessType, email, createdByEmail, createdByName]
 *             properties:
 *               accessType:
 *                 type: string
 *                 enum: [commitment_certificate]
 *               email:
 *                 type: string
 *                 maxLength: 254
 *               createdByEmail:
 *                 type: string
 *                 maxLength: 254
 *               createdByName:
 *                 type: string
 *                 maxLength: 255
 *     responses:
 *       201:
 *         description: Access added
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/InternalStaffAccess'
 *       400:
 *         description: Payload invalid
 *       409:
 *         description: The email already has this access
 */
export const addController = {
  options: {
    validate: {
      payload: addPayloadSchema
    }
  },
  async handler(request, h) {
    const added = await dbAddInternalStaffAccess({
      db: request.pg,
      access: request.payload
    })

    if (!added) {
      throw Boom.conflict('This email already has this access')
    }

    return h.response(added).code(statusCodes.created)
  }
}
