const routePath = '/internal-staff-access'

export const sendAddRequest = ({ server, payload }) =>
  server.inject({ method: 'POST', url: routePath, payload })

export const sendListRequest = ({ server, accessType }) =>
  server.inject({
    method: 'GET',
    url: accessType ? `${routePath}?accessType=${accessType}` : routePath
  })

export const sendDeleteRequest = ({ server, id }) =>
  server.inject({ method: 'DELETE', url: `${routePath}/${id}` })
