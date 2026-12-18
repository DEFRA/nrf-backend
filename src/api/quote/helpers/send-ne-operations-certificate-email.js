import { config } from '../../../config.js'
import { EMAIL_TYPE_NE_OPERATIONS_CERTIFICATE } from '../../../common/constants/email-type.js'
import { createLogger } from '../../../common/helpers/logging/logger.js'
import { sendEmail } from '../../../services/send-email/send-email-client.js'
import { buildNeOperationsCertificateEmailContent } from './build-ne-operations-certificate-email-content.js'
import { buildCommitmentCertificateLink } from './build-commitment-certificate-link.js'
import { recordEmailNotification } from './record-email-notification.js'
import { recoverQuoteLpaNames } from './recover-quote-lpa-names.js'

const logger = createLogger()

/**
 * @typedef {import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote} MappedQuote
 */

/**
 * The developer the operations team should know about: the Defra ID user who
 * completed the request to use. A committed quote always has one, so the quote
 * journey's address is only a fallback that keeps the email useful.
 *
 * @param {MappedQuote} quote
 * @returns {string}
 */
const signedInUserEmail = ({ user, email }) => user?.email ?? email.address

/**
 * Builds and sends the email for a stored quote. A send that throws is treated
 * like one Notify rejected, so no failure escapes to the caller.
 *
 * @param {object} params
 * @param {MappedQuote} params.quote
 * @param {string} params.emailReference - the Notify client reference
 * @returns {Promise<import('./send-commitment-certificate-email.js').SentEmail | null>} null when Notify rejected the send
 */
const sendOperationsEmail = async ({ quote, emailReference }) => {
  const { reference } = quote

  try {
    return await sendEmail({
      recipientEmailAddress: config.get(
        'notify.naturalEnglandOperationsEmailAddress'
      ),
      emailReference,
      emailBodyVariables: buildNeOperationsCertificateEmailContent({
        nrfQuoteReference: reference,
        developerEmailAddress: signedInUserEmail(quote),
        lpaNames: quote.lpaNames,
        certificateUrl: buildCommitmentCertificateLink({ reference })
      }),
      templateId: config.get('notify.templateIds.commitmentCertificate')
    })
  } catch (error) {
    logger.error(
      error,
      `Notify sendEmail threw for the Natural England operations email of ${reference}`
    )
    return null
  }
}

/**
 * Sends the email again after Notify failed to deliver it, rebuilt from the
 * quote as it is stored. A quote with no LPAs has them looked up again, as on
 * the first send: names found then may not have been saved. Never throws.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {MappedQuote} params.quote
 * @param {number} params.retryNo - retry number, which makes the Notify reference unique to the attempt
 * @returns {Promise<import('./send-commitment-certificate-email.js').SentEmail | null>} null when nothing was sent
 */
export const resendNeOperationsCertificateEmail = async ({
  db,
  quote,
  retryNo
}) =>
  sendOperationsEmail({
    quote: { ...quote, lpaNames: await recoverQuoteLpaNames({ db, quote }) },
    emailReference: `${quote.reference}-ne-operations-retry-${retryNo}`
  })

/**
 * Tells the Natural England operations team a commitment certificate was
 * created, and records the notification.
 *
 * Called once the request to use is saved, so nothing here may fail the
 * request: sending the email and recording the notification are guarded, and
 * a failure is logged instead. A delivery Notify reports as failed is retried
 * later by the failed-email retry worker.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {MappedQuote} params.quote - as read back once the request to use is saved
 * @returns {Promise<void>}
 */
export const sendNeOperationsCertificateEmail = async ({ db, quote }) => {
  const { id, reference } = quote
  try {
    const emailResult = await sendOperationsEmail({
      quote,
      emailReference: `${reference}-ne-operations`
    })
    await recordEmailNotification({
      db,
      quoteId: id,
      emailResult,
      emailType: EMAIL_TYPE_NE_OPERATIONS_CERTIFICATE
    })
  } catch (error) {
    logger.error(
      error,
      `Natural England operations email failed for ${reference}; the request to use is saved`
    )
  }
}
