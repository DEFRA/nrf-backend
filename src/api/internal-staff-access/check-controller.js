import { dbHasInternalStaffAccess } from '../../services/db/internal-staff-access/has-internal-staff-access.js'
import { checkPayloadSchema } from './validation/schemas.js'

/**
 * @openapi
 * /internal-staff-access/check:
 *   post:
 *     tags:
 *       - Internal staff access
 *     summary: Check whether a person has an access type
 *     description: >
 *       The email is matched regardless of case. It travels in the body, not
 *       the URL, so it stays out of access logs.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [accessType, email]
 *             properties:
 *               accessType:
 *                 type: string
 *                 enum: [commitment_certificate]
 *               email:
 *                 type: string
 *                 maxLength: 254
 *     responses:
 *       200:
 *         description: Whether the email has this access
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 hasAccess:
 *                   type: boolean
 *       400:
 *         description: Payload invalid
 */
export const checkController = {
  options: {
    validate: {
      payload: checkPayloadSchema
    }
  },
  async handler(request, h) {
    const { accessType, email } = request.payload
    const hasAccess = await dbHasInternalStaffAccess({
      db: request.pg,
      accessType,
      email
    })
    return h.response({ hasAccess })
  }
}
