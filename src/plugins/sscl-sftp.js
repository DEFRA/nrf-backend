import { config } from '../config.js'
import { createLogger } from '../common/helpers/logging/logger.js'
import { assertSsclConfig } from '../services/sftp/get-sscl-client.js'
import { sftpTestFile, sftpTestPull } from '../routes/sftp.js'

const logger = createLogger()

/**
 * SSCL file exchange over SFTP to MOVEit. Refuses to register (so the server
 * won't start) if the test routes are on and the MOVEit settings are unusable,
 * and only exposes the test routes when SSCL_SFTP_TEST_ENABLED is on.
 * The routes are registered here, not by the router plugin, so they don't
 * exist at all when switched off. Warns at startup when the routes are on in
 * prod, because they take SSCL's files out of the pull folder and must be off
 * before live invoices are sent.
 */
const ssclSftp = {
  plugin: {
    name: 'sscl-sftp',
    register: async (server) => {
      await assertSsclConfig()
      const testEnabled = config.get('sscl.testEnabled')
      if (testEnabled) {
        server.route([sftpTestFile, sftpTestPull])
      }
      const cdpEnvironment = config.get('cdpEnvironment')
      if (testEnabled && cdpEnvironment === 'prod') {
        logger.warn(
          { sscl: { testEnabled }, cdpEnvironment },
          'SSCL_SFTP_TEST_ENABLED is on in prod. The test routes remove every file they pull from the SSCL pull folder, so switch it off before live invoices are sent'
        )
      }
      logger.info({ sscl: { testEnabled } }, 'SSCL SFTP plugin registered')
    }
  }
}

export { ssclSftp }
