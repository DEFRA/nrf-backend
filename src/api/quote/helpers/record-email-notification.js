import { dbCreateEmailNotification } from '../../../services/db/quote-email-notifications/create-email-notification.js'
import { createLogger } from '../../../common/helpers/logging/logger.js'

const logger = createLogger()

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.quoteId
 * @param {{ notificationId?: string } | null} params.emailResult - a send Notify accepted, one it refused, or one that could not be attempted; only an accepted send carries an id
 * @param {import('../../../common/constants/email-type.js').EmailType} params.emailType
 */
export const recordEmailNotification = async ({
  db,
  quoteId,
  emailResult,
  emailType
}) => {
  const notificationId = emailResult?.notificationId ?? null
  try {
    await dbCreateEmailNotification({
      db,
      quoteId,
      notificationId,
      emailType
    })
  } catch (error) {
    logger.error(
      error,
      notificationId
        ? `Failed to record Notify notification id; email was sent (quoteId: ${quoteId}, notificationId: ${notificationId})`
        : `Failed to record email notification row; there is no notification id to record (quoteId: ${quoteId})`
    )
  }
}
