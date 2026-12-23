import { checkCapacityController } from '../api/capacity/check-controller.js'
import { getCapacityHeldController } from '../api/capacity/get-held-controller.js'

const capacity = [
  { method: 'POST', path: '/capacity/check', ...checkCapacityController },
  {
    method: 'GET',
    path: '/edps/{id}/capacity-held',
    ...getCapacityHeldController
  }
]

export { capacity }
