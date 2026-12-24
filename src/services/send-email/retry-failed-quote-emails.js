import { config } from '../../config.js'
import { createLogger } from '../../common/helpers/logging/logger.js'
import { dbGetQuoteById } from '../db/quotes/get-quote-by-id.js'
import { dbGetRetryableEmailFailures } from '../db/quote-email-notifications/get-retryable-email-failures.js'
import { dbUpdateEmailNotificationForRetry } from '../db/quote-email-notifications/update-email-notification-for-retry.js'
import { dbUpdateEmailNotificationStatus } from '../db/quote-email-notifications/update-email-notification-status.js'
import { sendQuoteEmail } from '../../api/quote/helpers/send-quote-email.js'
import { buildRequestToUseLink } from '../../api/quote/helpers/build-request-to-use-link.js'
import { sendRetrieveQuoteEmailWithFreshToken } from '../../api/quote/helpers/send-retrieve-quote-email-with-fresh-token.js'
import {
  CANNOT_SEND,
  resendCommitmentCertificateEmail
} from '../../api/quote/helpers/send-commitment-certificate-email.js'
import { resendNeOperationsCertificateEmail } from '../../api/quote/helpers/send-ne-operations-certificate-email.js'

import {
  EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK,
  EMAIL_TYPE_NE_OPERATIONS_CERTIFICATE,
  EMAIL_TYPE_QUOTE_RESULTS,
  EMAIL_TYPE_RESEND_QUOTE_LINK,
  EMAIL_TYPE_RETRIEVE_QUOTE_LINK
} from '../../common/constants/email-type.js'
import { PERMANENT_FAILURE } from '../../common/constants/notify-status.js'

const logger = createLogger()

// Session-level advisory lock keyed on a stable string so only one retry
// worker (or tick) runs at a time — CDP runs multiple instances and each
// fires the schedule independently. Deliberately a different key from the
// status poller's lock so the two jobs never contend.
const ADVISORY_LOCK_KEY = "hashtext('nrf-notify-email-retry')"

/**
 * @typedef {object} ResendParams
 * @property {import('../../common/helpers/postgres.js').Db} db - the locked pooled client
 * @property {import('../db/quotes/quote-row-mapper.js').MappedQuote} quote - the quote as it is stored
 * @property {number} retryNo - retry number, which keeps the Notify reference unique (the row's retry_count counts the re-sends made so far)
 */

/**
 * Re-sends one kind of email for a stored quote. Returns null when Notify
 * rejected the send, and `CANNOT_SEND` when nothing about the quote lets the
 * email be sent.
 *
 * @callback ResendEmail
 * @param {ResendParams} params
 * @returns {Promise<import('../../api/quote/helpers/send-commitment-certificate-email.js').SentEmail | typeof CANNOT_SEND | null>}
 */

/**
 * The EDPs a re-sent quote email shows the levy of: the rows the commitment
 * certificate committed to once it has any, which a later calculation of the
 * quote cannot change. Until the quote has a certificate they are the quote's
 * current calculation, and so they stay for a certificate created before its
 * calculation was saved, which has no row to show: the email must not be
 * built from nothing.
 *
 * @param {ResendParams['quote']} quote
 * @returns {import('../../api/quote/helpers/build-quote-email-content.js').QuoteEmailEdp[]}
 */
const levyRowsToShow = (quote) =>
  quote.commitmentCertificate?.edps.length
    ? quote.commitmentCertificate.edps
    : quote.edps

/**
 * @type {ResendEmail}
 */
const resendQuoteEmail = ({ quote, retryNo }) =>
  sendQuoteEmail({
    recipientEmailAddress: quote.email.address,
    nrfQuoteReference: quote.reference,
    emailReference: `${quote.reference}-retry-${retryNo}`,
    nrfServiceUrl: config.get('frontEndBaseUrl'),
    edps: levyRowsToShow(quote),
    housingUnits: quote.housingUnits,
    planningType: quote.planningType,
    requestToUseLink: buildRequestToUseLink({
      reference: quote.reference
    })
  })

// One sender per retryable email type. A type with no entry here is skipped
// by the worker, never sent as another kind of email.
/** @type {Map<string, ResendEmail>} */
const RESENDERS = new Map([
  [EMAIL_TYPE_QUOTE_RESULTS, resendQuoteEmail],
  [EMAIL_TYPE_RESEND_QUOTE_LINK, resendQuoteEmail],
  [
    EMAIL_TYPE_RETRIEVE_QUOTE_LINK,
    ({ db, quote }) => sendRetrieveQuoteEmailWithFreshToken({ db, quote })
  ],
  [EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK, resendCommitmentCertificateEmail],
  [EMAIL_TYPE_NE_OPERATIONS_CERTIFICATE, resendNeOperationsCertificateEmail]
])

/**
 * Re-send one failed notification, updating the existing
 * quote_email_notifications row in place: retry_count is bumped, and on an
 * accepted send the row's notification_id / notify_send_status / timestamps
 * are reset so the poller repopulates them for the fresh id. A Notify
 * rejection only bumps retry_count, so it still consumes budget without a
 * new notification_id. Vanished quotes are logged and skipped.
 *
 * The send goes out with the sender for the row's email type: the quote
 * results email (its Notify reference suffixed so the re-send can never be
 * deduplicated against an earlier attempt, and showing the levy the quote's
 * commitment certificate committed to once it has one to show), the retrieve
 * quote link (a fresh single-use token — the emailed link's raw value is
 * unrecoverable — with no Notify reference to vary, matching its initial
 * send), the commitment certificate email (also from the committed rows, so a
 * later calculation of the quote reaches neither), or the Natural England
 * operations email, each rebuilt from the stored quote. A type with no sender
 * is logged and left alone. A commitment certificate email that cannot be sent
 * at all, because its quote has no committed levy calculation or no request to
 * use user, is marked a permanent failure: no later tick can send it either.
 *
 * @param {object} params
 * @param {import('../../common/helpers/postgres.js').Db} params.db - the locked pooled client
 * @param {number} params.notificationRowId - quote_email_notifications.id of the row to update
 * @param {number} params.quoteId
 * @param {string} params.emailType - which email to re-send for the row
 * @param {number} params.retryNo - retry number, keeps the Notify reference unique (the DB attempt_no counts the initial send too)
 */
const retryEmail = async ({
  db,
  notificationRowId,
  quoteId,
  emailType,
  retryNo
}) => {
  const resend = RESENDERS.get(emailType)
  if (!resend) {
    logger.warn(
      { quoteId, emailType },
      `No sender for email type ${emailType}; skipping email retry (quoteId: ${quoteId})`
    )
    return
  }

  const quote = await dbGetQuoteById({ db, id: quoteId })
  if (!quote) {
    logger.warn({ quoteId }, 'Quote no longer exists; skipping email retry')
    return
  }

  const emailResult = await resend({ db, quote, retryNo })

  // Not an attempt, so the budget is left as it is: nothing about the quote
  // can change, and the sender has logged why
  if (emailResult === CANNOT_SEND) {
    await dbUpdateEmailNotificationStatus({
      db,
      id: notificationRowId,
      status: PERMANENT_FAILURE
    })
    return
  }

  await dbUpdateEmailNotificationForRetry({
    db,
    id: notificationRowId,
    notificationId: emailResult?.notificationId ?? null
  })

  if (!emailResult?.sentDateTime) {
    logger.warn(
      { quoteId, retryNo },
      'Notify rejected the retry send; will retry on a later tick while budget remains'
    )
  }
}

/**
 * One retry run: claim an advisory lock, fetch a bounded batch of
 * emails that ended in a retryable status, re-send each with the sender for
 * its type (the quote results email, the retrieve quote link with a fresh
 * access token, or the commitment certificate or Natural England operations
 * email rebuilt from the stored quote), and update the existing notification row in place. Each attempt
 * (accepted or Notify-rejected) bumps retry_count so the budget runs down
 * uniformly. A DB failure is presumed to be a dead connection, so the batch
 * stops rather than burning more Notify sends whose updates could never be
 * recorded. Once the budget is spent no further attempts are made and nothing
 * alerts — the developer must then submit a new quote request with a valid
 * address, or request a new magic link. A commitment certificate email or a
 * Natural England operations email has no such way back: nothing else sends
 * it again, so its failure stays on the admin quote page.
 *
 * Uses a single pooled client for the whole run so the session-level advisory
 * lock spans every query. The lock is session-scoped (tied to this connection)
 * and released in `finally` with the same dead-client handling as the poller.
 *
 * @param {import('../../common/helpers/postgres.js').Pool} pool - the `pg` pool (server.pg)
 */
export const retryFailedQuoteEmails = async ({ pool }) => {
  const { batchSize, maxRetryAttempts, maxAgeDays } = config.get(
    'notify.retrySendingEmails'
  )

  const client = await pool.connect()
  try {
    const { rows } = await client.query(
      `SELECT pg_try_advisory_lock(${ADVISORY_LOCK_KEY}) AS locked`
    )
    if (!rows[0]?.locked) {
      logger.debug(
        {
          event: {
            action: 'retry-failed-quote-emails',
            reason: 'advisory-lock-held'
          }
        },
        'Another retry worker holds the advisory lock; skipping this tick'
      )
      return
    }

    const failed = await dbGetRetryableEmailFailures({
      db: client,
      limit: batchSize,
      maxRetryAttempts,
      maxAgeDays
    })

    logger.info({ count: failed.length }, 'Retrying failed emails')

    for (const {
      id: notificationRowId,
      quote_id: quoteId,
      retry_count: retryCount,
      email_type: emailType
    } of failed) {
      try {
        await retryEmail({
          db: client,
          notificationRowId,
          quoteId,
          emailType,
          retryNo: retryCount + 1
        })
      } catch (error) {
        // DB-side failure: the pooled connection is likely dead (e.g. RDS
        // restart). Stop the batch rather than issuing more Notify sends whose
        // notification rows could never be updated on this connection.
        logger.error(
          error,
          `Failed to retry email; aborting batch (quoteId: ${quoteId})`
        )
        break
      }
    }
  } finally {
    // The advisory-unlock runs on the same connection, so it can itself throw
    // if the connection died mid-run. Catch it but always release — and pass
    // any error to release() so pg-pool destroys the dead client instead of
    // handing it to the next acquirer.
    let unlockError
    try {
      await client.query(`SELECT pg_advisory_unlock(${ADVISORY_LOCK_KEY})`)
    } catch (error) {
      unlockError = error
      logger.error(error, 'Failed to release email retry advisory lock')
    }
    client.release(unlockError)
  }
}
