import Hapi from '@hapi/hapi'

import { secureContext } from '@defra/hapi-secure-context'

import { config } from './config.js'
import { auth } from './plugins/auth.js'
import { router } from './plugins/router.js'
import { notifyWorker } from './plugins/notify-worker.js'
import { ssclSftp } from './plugins/sscl-sftp.js'
import { getRequestLogger } from './common/helpers/logging/request-logger.js'
import { failAction } from './common/helpers/fail-action.js'
import { pulse } from './common/helpers/pulse.js'
import { getRequestTracing } from './common/helpers/request-tracing.js'
import { setupProxy } from './common/helpers/proxy/setup-proxy.js'
import { postgres } from './common/helpers/postgres.js'

async function createServer() {
  setupProxy()
  const server = Hapi.server({
    host: config.get('host'),
    port: config.get('port'),
    routes: {
      validate: {
        options: {
          abortEarly: false
        },
        failAction
      },
      security: {
        hsts: {
          maxAge: 31536000,
          includeSubDomains: true,
          preload: false
        },
        xss: 'enabled',
        noSniff: true,
        xframe: true
      }
    },
    router: {
      stripTrailingSlash: true
    }
  })

  // Hapi Plugins:
  // requestLogger  - automatically logs incoming requests
  // requestTracing - trace header logging and propagation
  // secureContext  - loads CA certificates from environment config
  // pulse          - provides shutdown handlers
  // auth           - service-to-service x-api-key authentication (default strategy)
  // router         - routes used in the app
  // ssclSftp       - SSCL file exchange over SFTP (test route behind a flag)
  await server.register([
    getRequestLogger(),
    getRequestTracing(),
    secureContext,
    pulse,
    auth,
    router,
    { plugin: postgres.plugin, options: config.get('postgres') },
    notifyWorker,
    ssclSftp
  ])

  return server
}

export { createServer }
