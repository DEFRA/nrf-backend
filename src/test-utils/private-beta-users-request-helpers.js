import { validAddPayload } from './fixtures/privateBetaUsers.js'

const routePath = '/private-beta-users'

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server the test server
 * @param {import('../services/db/private-beta-users/columns.js').NewPrivateBetaUser} params.payload
 */
export const sendAddRequest = ({ server, payload }) =>
  server.inject({ method: 'POST', url: routePath, payload })

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server the test server
 */
export const sendListRequest = ({ server }) =>
  server.inject({ method: 'GET', url: routePath })

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server the test server
 * @param {number} params.id
 */
export const sendRemovePrivateBetaUserRequest = ({ server, id }) =>
  server.inject({ method: 'DELETE', url: `${routePath}/${id}` })

/**
 * Adds a valid user, with the given fields replaced.
 *
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server the test server
 * @param {Partial<import('../services/db/private-beta-users/columns.js').NewPrivateBetaUser>} [params.overrides]
 */
export const addPrivateBetaUser = ({ server, overrides = {} }) =>
  sendAddRequest({ server, payload: validAddPayload(overrides) })

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server the test server
 * @returns {Promise<string[]>} The email address of every user on the list
 */
export const listPrivateBetaUserEmails = async ({ server }) => {
  const response = await sendListRequest({ server })
  return JSON.parse(response.payload).map(({ email }) => email)
}
