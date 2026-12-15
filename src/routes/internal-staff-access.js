import { listController } from '../api/internal-staff-access/list-controller.js'
import { addController } from '../api/internal-staff-access/add-controller.js'
import { checkController } from '../api/internal-staff-access/check-controller.js'
import { deleteController } from '../api/internal-staff-access/delete-controller.js'

const routePath = '/internal-staff-access'

const internalStaffAccess = [
  { method: 'GET', path: routePath, ...listController },
  { method: 'POST', path: routePath, ...addController },
  { method: 'POST', path: `${routePath}/check`, ...checkController },
  { method: 'DELETE', path: `${routePath}/{id}`, ...deleteController }
]

export { internalStaffAccess }
