import { enableAuditing } from '@defra/cdp-auditing'
import { config } from '../../config.js'

import { createServer } from '../../server.js'
import { checkCdpUploaderHealth } from './cdp-uploader-health.js'

async function startServer() {
  enableAuditing(config.get('audit.isEnabled'))

  const server = await createServer()
  await server.start()

  server.logger.info(
    { event: { action: 'server-start' } },
    'Server started successfully'
  )
  server.logger.info(
    { event: { action: 'server-start' } },
    `Access your backend on http://localhost:${config.get('port')}`
  )

  await checkCdpUploaderHealth(server.logger)

  return server
}

export { startServer }
