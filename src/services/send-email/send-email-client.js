import { retryAsyncOperation } from '@defra/nrf-library'
import { createNotifyClient } from './notify-client.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { createLogger } from '../../common/helpers/logging/logger.js'
import { config } from '../../config.js'

/**
 * A send Notify accepted.
 * @typedef {{ notificationId: string, sentDateTime: string }} SentEmail
 */

/**
 * @param {object} params
 * @param {import('notifications-node-client').NotifyClient} params.notifyClient
 * @param {string} params.recipientEmailAddress
 * @param {string} [params.emailReference]
 * @param {Record<string, string | number>} params.emailBodyVariables the Notify template personalisation
 * @param {string} params.templateId
 * @returns {Promise<SentEmail>}
 */
const sendEmailOperation = async ({
  notifyClient,
  recipientEmailAddress,
  emailReference,
  emailBodyVariables,
  templateId
}) => {
  const options = {
    personalisation: emailBodyVariables,
    reference: emailReference
  }
  const result = await notifyClient.sendEmail(
    templateId,
    recipientEmailAddress,
    options
  )
  const notificationId = result?.data?.id
  if (!notificationId) {
    throw new Error('No notification ID returned')
  }
  return { notificationId, sentDateTime: new Date().toISOString() }
}

/**
 * The error Notify gives its rate limit, which clears within a minute. Its
 * other 429 is the day's send limit, which does not clear in time to retry.
 */
const RATE_LIMIT_ERROR = 'RateLimitError'

/**
 * Whether Notify itself refused the send, so that sending it again cannot
 * succeed: a client error, other than the rate limit, which does clear.
 * @param {Error} error - as the Notify client threw it, with the HTTP response for an API error
 * @returns {boolean}
 */
const isRefused = (error) => {
  const { status, data } = error?.response ?? {}
  if (status === statusCodes.tooManyRequests) {
    return !data?.errors?.some(({ error: code }) => code === RATE_LIMIT_ERROR)
  }
  return (
    status >= statusCodes.badRequest && status < statusCodes.internalServerError
  )
}

/**
 * What may be logged of an error the Notify client threw. Not the error
 * itself: it carries the whole request, with the recipient's address and the
 * Notify key in its headers.
 * @param {Error} error
 * @returns {Error}
 */
const loggableError = (error) => new Error(error.message)

/**
 * The outcome of one attempt at the send: Notify's answer, or the error when
 * Notify refused it.
 * @typedef {{ result: SentEmail } | { refusal: Error }} SendAttempt
 */

/**
 * One attempt at the send. A refusal resolves rather than throws, so the
 * retry sees a finished attempt: sending the same email again cannot change
 * Notify's answer, and waiting to try only holds up the request that sends.
 * @param {Parameters<typeof sendEmailOperation>[0]} params
 * @returns {Promise<SendAttempt>}
 */
const sendAttempt = async (params) => {
  try {
    return { result: await sendEmailOperation(params) }
  } catch (error) {
    if (isRefused(error)) {
      return { refusal: error }
    }
    throw error
  }
}

/**
 * Sends one email through Notify. A failure Notify may recover from is
 * retried; one Notify refused is not.
 *
 * @param {object} params
 * @param {string} params.recipientEmailAddress
 * @param {string} [params.emailReference] - optional Notify client reference; omitted when the notification id Notify returns is the only identifier needed
 * @param {Record<string, string | number>} params.emailBodyVariables the Notify template personalisation
 * @param {string} params.templateId
 * @returns {Promise<SentEmail | null>} null when the send failed, after a refusal or once the retries are spent
 */
export const sendEmail = async ({
  recipientEmailAddress,
  emailReference,
  emailBodyVariables,
  templateId
}) => {
  const logger = createLogger()
  const notifyClient = createNotifyClient()
  const { attempts, retryIntervalMs } = config.get('notify.send')
  try {
    const { result, refusal } = await retryAsyncOperation({
      operation: () =>
        sendAttempt({
          notifyClient,
          recipientEmailAddress,
          emailReference,
          emailBodyVariables,
          templateId
        }),
      retries: attempts,
      intervalMs: retryIntervalMs,
      logger
    })
    if (refusal) {
      throw refusal
    }
    const { notificationId, sentDateTime } = result
    logger.info({ templateId, notificationId }, 'Notify sendEmail responded')
    return { notificationId, sentDateTime }
  } catch (error) {
    const errors = error?.response?.data?.errors
    logger.error(
      loggableError(error),
      errors
        ? `Notify client sendEmail failed: ${JSON.stringify(errors)}`
        : `Error thrown in sendEmail: ${error.message}`
    )
    return null
  }
}
