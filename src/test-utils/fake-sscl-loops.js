import { createLogger } from '../common/helpers/logging/logger.js'

const logger = createLogger()

/**
 * Sends the startup reply, trying again until it gets through, and takes
 * pushed files at each interval. Neither waits for the other, so a slow
 * startup reply doesn't hold up taking files.
 * @param {{
 *   service: Pick<import('./fake-sscl-service.js').FakeSsclService, 'sendStartupReply' | 'processPushFolder'>,
 *   pollMs?: number,
 *   startupRetryMs?: number
 * }} params
 */
export function startFakeSsclLoops({
  service,
  pollMs = 2000,
  startupRetryMs = 2000
}) {
  const sendStartupReply = async () => {
    try {
      const filename = await service.sendStartupReply()
      logger.info(
        { fakeSscl: { filename } },
        filename
          ? 'Fake SSCL sent its startup reply'
          : 'Fake SSCL sent no startup reply, because of its no-reply fault'
      )
    } catch (error) {
      logger.error(error, 'Fake SSCL could not send its startup reply')
      setTimeout(sendStartupReply, startupRetryMs)
    }
  }

  const poll = async () => {
    try {
      for (const entry of await service.processPushFolder()) {
        logger.info({ fakeSscl: entry }, 'Fake SSCL received a file')
      }
    } catch (error) {
      logger.error(error, 'Fake SSCL poll failed')
    } finally {
      setTimeout(poll, pollMs)
    }
  }

  sendStartupReply()
  poll()
}
