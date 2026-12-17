import { health } from '../routes/health.js'
import { version } from '../routes/version.js'
import { initiateUpload, uploadStatus } from '../routes/upload.js'
import {
  checkBoundaryRoute,
  checkBoundaryGeometryRoute
} from '../routes/boundary.js'
import { quote } from '../routes/quote.js'
import { internalStaffAccess } from '../routes/internal-staff-access.js'
import { privateBetaUsers } from '../routes/private-beta-users.js'
import { capacity } from '../routes/capacity.js'

const router = {
  plugin: {
    name: 'router',
    register: (server, _options) => {
      server.route(
        [
          health,
          version,
          initiateUpload,
          uploadStatus,
          checkBoundaryRoute,
          checkBoundaryGeometryRoute
        ].concat(quote, internalStaffAccess, privateBetaUsers, capacity)
      )
    }
  }
}

export { router }
