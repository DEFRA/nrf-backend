import { dbListPrivateBetaUsers } from '../../services/db/private-beta-users/list-private-beta-users.js'

/**
 * @openapi
 * /private-beta-users:
 *   get:
 *     tags:
 *       - Private beta users
 *     summary: List the people invited to the private beta
 *     responses:
 *       200:
 *         description: The people on the list, newest first
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/PrivateBetaUser'
 */
export const listController = {
  async handler(request, h) {
    const users = await dbListPrivateBetaUsers({ db: request.pg })
    return h.response(users)
  }
}
