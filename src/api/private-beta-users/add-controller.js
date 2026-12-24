import Boom from '@hapi/boom'
import { dbAddPrivateBetaUser } from '../../services/db/private-beta-users/add-private-beta-user.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { addPayloadSchema } from './validation/schemas.js'

/**
 * @openapi
 * components:
 *   schemas:
 *     PrivateBetaUser:
 *       type: object
 *       properties:
 *         id:
 *           type: integer
 *         email:
 *           type: string
 *           description: Email address of the invited developer
 *         requestor:
 *           type: string
 *           description: Name of the person who asked for them to be invited
 *         jiraTicket:
 *           type: string
 *           description: Jira ticket of the request, NRF2- followed by 1 to 10 digits
 *         createdByEmail:
 *           type: string
 *           description: Entra ID email of the admin who added them
 *         createdByName:
 *           type: string
 *           description: Entra ID name of the admin who added them
 *         createdAt:
 *           type: string
 *           format: date-time
 * /private-beta-users:
 *   post:
 *     tags:
 *       - Private beta users
 *     summary: Invite a person to the private beta
 *     description: >
 *       The email address is matched regardless of case. The caller sends who is
 *       adding the person because the backend only authenticates the calling
 *       service. The email travels in the body, not the URL, so it stays out of
 *       access logs.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [createdByEmail, createdByName, email, jiraTicket, requestor]
 *             properties:
 *               email:
 *                 type: string
 *                 maxLength: 254
 *               requestor:
 *                 type: string
 *                 maxLength: 255
 *               jiraTicket:
 *                 type: string
 *                 maxLength: 15
 *                 pattern: ^NRF2-\d{1,10}$
 *               createdByEmail:
 *                 type: string
 *                 maxLength: 254
 *               createdByName:
 *                 type: string
 *                 maxLength: 255
 *     responses:
 *       201:
 *         description: User added
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/PrivateBetaUser'
 *       400:
 *         description: Payload invalid
 *       409:
 *         description: The email address is already on the list
 */
export const addController = {
  options: {
    validate: {
      payload: addPayloadSchema
    }
  },
  async handler(request, h) {
    const added = await dbAddPrivateBetaUser({
      db: request.pg,
      user: request.payload
    })

    if (!added) {
      throw Boom.conflict('This email address is already on the list')
    }

    return h.response(added).code(statusCodes.created)
  }
}
