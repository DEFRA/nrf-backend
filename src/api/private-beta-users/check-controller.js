import { dbHasPrivateBetaUser } from '../../services/db/private-beta-users/has-private-beta-user.js'
import { checkPayloadSchema } from './validation/schemas.js'

/**
 * @openapi
 * /private-beta-users/check:
 *   post:
 *     tags:
 *       - Private beta users
 *     summary: Check whether an email address is invited to the private beta
 *     description: >
 *       The email address is matched regardless of case. It travels in the
 *       body, not the URL, so it stays out of access logs. Called on every
 *       page request the frontend serves, so a removed user is refused on
 *       their next page.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email]
 *             properties:
 *               email:
 *                 type: string
 *                 maxLength: 254
 *     responses:
 *       200:
 *         description: Whether the email address is on the list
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
    const hasAccess = await dbHasPrivateBetaUser({
      db: request.pg,
      email: request.payload.email
    })
    return h.response({ hasAccess })
  }
}
