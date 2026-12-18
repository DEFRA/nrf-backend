import { listController } from '../api/private-beta-users/list-controller.js'
import { addController } from '../api/private-beta-users/add-controller.js'
import { checkController } from '../api/private-beta-users/check-controller.js'
import { deleteController } from '../api/private-beta-users/delete-controller.js'

const routePath = '/private-beta-users'

const privateBetaUsers = [
  { method: 'GET', path: routePath, ...listController },
  { method: 'POST', path: routePath, ...addController },
  { method: 'POST', path: `${routePath}/check`, ...checkController },
  { method: 'DELETE', path: `${routePath}/{id}`, ...deleteController }
]

export { privateBetaUsers }
