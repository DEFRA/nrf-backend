import { createLogger } from '../common/helpers/logging/logger.js'

const logger = createLogger()

/**
 * Says what the fake SSCL made of a file in the log message itself, as CDP
 * drops log fields outside its ECS schema.
 * @param {import('./fake-sscl-inbox.js').FakeSsclRecord} entry
 * @returns {string}
 */
const describeReceivedFile = ({ filename, size, accepted, problems }) =>
  `Fake SSCL received ${JSON.stringify(filename)} (${size} bytes): ` +
  (accepted ? 'accepted' : `rejected, ${problems.join('; ')}`)

/**
 * The service to run, and how often.
 * @typedef {object} FakeSsclLoopsParams
 * @property {Pick<import('./fake-sscl-service.js').FakeSsclService, 'sendStartupReply' | 'processPushFolder'>} service
 * @property {number} [pollMs]
 * @property {number} [startupRetryMs]
 */

/**
 * Sends the startup reply, trying again until it gets through, and takes
 * pushed files at each interval. Neither waits for the other, so a slow
 * startup reply doesn't hold up taking files.
 * @param {FakeSsclLoopsParams} params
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
          ? `Fake SSCL sent its startup reply ${JSON.stringify(filename)}`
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
        logger.info({ fakeSscl: entry }, describeReceivedFile(entry))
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
