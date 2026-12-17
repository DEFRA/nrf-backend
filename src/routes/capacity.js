import { checkCapacityController } from '../api/capacity/check-controller.js'

const capacity = [
  { method: 'POST', path: '/capacity/check', ...checkCapacityController }
]

export { capacity }
