const routePath = '/internal-staff-access'

/**
 * @typedef {import('../services/db/internal-staff-access/add-internal-staff-access.js').NewInternalStaffAccess} NewInternalStaffAccess
 */

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server the test server
 * @param {NewInternalStaffAccess} params.payload
 */
export const sendAddRequest = ({ server, payload }) =>
  server.inject({ method: 'POST', url: routePath, payload })

export const sendListRequest = ({ server, accessType }) =>
  server.inject({
    method: 'GET',
    url: accessType ? `${routePath}?accessType=${accessType}` : routePath
  })

export const sendDeleteRequest = ({ server, id }) =>
  server.inject({ method: 'DELETE', url: `${routePath}/${id}` })

export const sendCheckRequest = ({ server, payload }) =>
  server.inject({ method: 'POST', url: `${routePath}/check`, payload })
