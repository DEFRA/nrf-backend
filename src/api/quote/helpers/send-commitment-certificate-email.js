import { config } from '../../../config.js'
import { EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK } from '../../../common/constants/email-type.js'
import { createLogger } from '../../../common/helpers/logging/logger.js'
import { sendEmail } from '../../../services/send-email/send-email-client.js'
import { buildCommitmentCertificateEmailContent } from './build-commitment-certificate-email-content.js'
import { buildCommitmentCertificateLink } from './build-commitment-certificate-link.js'
import { buildStartPageLink } from './build-start-page-link.js'
import { recordEmailNotification } from './record-email-notification.js'

const logger = createLogger()

/**
 * @typedef {import('../../../services/db/quote_levy_history/queries.js').LevyCalculation} AcceptedLevy
 */

/**
 * @typedef {Pick<AcceptedLevy, 'units' | 'provisionalAmount' | 'inflationAdjustedAmount'>} CertificateEmailLevy - the figures the email shows
 */

/**
 * The EDPs whose names an email lists: each with its name, whatever else its
 * row carries.
 * @typedef {Array<Pick<import('../../../services/db/quotes/quote-row-mapper.js').MappedEdp, 'edpName'>>} EmailEdps
 */

/**
 * @typedef {import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote} MappedQuote
 */

/**
 * @typedef {import('../../../services/send-email/send-email-client.js').SentEmail} SentEmail - a send Notify accepted
 */

/**
 * Returned in place of a send when nothing about the quote lets the email be
 * sent. The first send records a failed notification, as for any send that
 * failed. A re-send hands it to the retry worker, which stops trying: no
 * later tick can send the email either.
 */
export const CANNOT_SEND = { cannotSend: true }

/**
 * Logs, the ECS way, why the email cannot be sent for a stored quote.
 * @param {object} params
 * @param {MappedQuote} params.quote
 * @param {'no-levy-calculation' | 'no-request-to-use-user'} params.reason
 * @param {string} params.cause - what the quote has none of, as the message reads it
 * @returns {typeof CANNOT_SEND}
 */
const cannotSend = ({ quote, reason, cause }) => {
  logger.warn(
    { event: { action: 'commitment-certificate-email-not-sent', reason } },
    `Quote ${quote.reference} (id ${quote.id}) ${cause}; its commitment certificate email cannot be sent`
  )
  return CANNOT_SEND
}

/**
 * @param {object} params
 * @param {string} params.reference
 * @param {EmailEdps} params.edps
 * @param {CertificateEmailLevy} params.levy
 * @returns {import('./build-quote-email-content.js').EmailContent}
 */
const emailContent = ({ reference, edps, levy }) =>
  buildCommitmentCertificateEmailContent({
    nrfQuoteReference: reference,
    startPageUrl: buildStartPageLink(),
    certificateUrl: buildCommitmentCertificateLink({ reference }),
    edpNames: edps.map(({ edpName }) => edpName),
    housingUnits: levy.units,
    levyAmount: levy.provisionalAmount,
    levyAmountInflationAdjusted: levy.inflationAdjustedAmount
  })

/**
 * Builds and sends the email for a stored quote. It goes to the email address
 * of the Defra ID account that completed request to use: the one Check your
 * answers showed, and the only account that can open the certificate. A send
 * that throws is treated like one Notify rejected, so no failure escapes to
 * the caller.
 *
 * @param {object} params
 * @param {MappedQuote} params.quote
 * @param {EmailEdps} params.edps - the EDPs whose names the email lists: the quote's as just saved on the first send, the certificate's committed rows on a re-send
 * @param {CertificateEmailLevy} params.levy
 * @param {string} [params.emailReference=quote.reference] - the Notify client reference; a re-send passes one that names the attempt
 * @returns {Promise<SentEmail | typeof CANNOT_SEND | null>} null when Notify rejected the send
 */
const sendCertificateEmail = async ({
  quote,
  edps,
  levy,
  emailReference = quote.reference
}) => {
  const { reference, user } = quote

  // A quote committed before request to use details were recorded has no
  // request to use user, so no account can open its certificate. The first
  // send cannot meet it, since its request saved the user in the same
  // transaction; a re-send can
  if (!user) {
    return cannotSend({
      quote,
      reason: 'no-request-to-use-user',
      cause: 'has no request to use user'
    })
  }

  try {
    return await sendEmail({
      recipientEmailAddress: user.email,
      emailReference,
      emailBodyVariables: emailContent({ reference, edps, levy }),
      templateId: config.get('notify.templateIds.commitmentCertificate')
    })
  } catch (error) {
    logger.error(
      error,
      `Notify sendEmail threw for the commitment certificate email of ${reference}`
    )
    return null
  }
}

/**
 * Sends the email and records the notification. A send that fails leaves a
 * row without an id.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {MappedQuote} params.quote - as read back once the request to use is saved
 * @param {AcceptedLevy} params.levy - the levy calculation the user accepted
 * @returns {Promise<void>}
 */
const sendAndRecord = async ({ db, quote, levy }) => {
  const emailResult = await sendCertificateEmail({
    quote,
    edps: quote.edps,
    levy
  })

  await recordEmailNotification({
    db,
    quoteId: quote.id,
    emailResult,
    emailType: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
  })
}

/**
 * The levy the request to use committed to, read from a stored quote's
 * certificate: the calculations written when the certificate was created, one
 * row per EDP, and every row carries the same figures. A later calculation of
 * the quote does not reach the certificate. The database returns the amounts
 * as strings; the email is built from numbers.
 *
 * @param {MappedQuote} quote
 * @returns {CertificateEmailLevy | undefined} undefined when the quote has no calculation to show
 */
export const committedLevy = ({ commitmentCertificate }) => {
  const { levyGbp } = commitmentCertificate?.edps[0] ?? {}

  if (!levyGbp) {
    return undefined
  }

  return {
    units: levyGbp.units,
    provisionalAmount: Number(levyGbp.amountExcludingVat),
    inflationAdjustedAmount: Number(levyGbp.amountInflationAdjusted)
  }
}

/**
 * Sends the email again after Notify failed to deliver it, rebuilt from the
 * quote as it is stored, to the request to use user's email address as it is
 * stored now. Its figures and EDP names are the ones its certificate
 * committed to, so a later calculation of the quote does not reach the email.
 * Never throws: a send that fails counts as one Notify rejected, so the
 * attempt is still recorded against the email's row.
 *
 * @param {object} params
 * @param {MappedQuote} params.quote
 * @param {number} params.retryNo - retry number, which makes the Notify reference unique to the attempt
 * @returns {Promise<SentEmail | typeof CANNOT_SEND | null>} null when Notify rejected the send
 */
export const resendCommitmentCertificateEmail = async ({ quote, retryNo }) => {
  const levy = committedLevy(quote)

  if (!levy) {
    return cannotSend({
      quote,
      reason: 'no-levy-calculation',
      cause: 'has no levy calculation'
    })
  }

  return sendCertificateEmail({
    quote,
    edps: quote.commitmentCertificate.edps,
    levy,
    emailReference: `${quote.reference}-retry-${retryNo}`
  })
}

/**
 * Sends the request to use confirmation email, with the link to the quote's
 * commitment certificate, to the Defra ID account that completed request to
 * use, and records the notification.
 *
 * Called once the request to use is saved, which records that user on the
 * quote. A repeat request is rejected, so nothing here may fail the request:
 * sending the email and recording the notification are guarded, and a failure
 * is logged instead. A delivery Notify reports as failed is retried later by
 * the failed-email retry worker.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {MappedQuote} params.quote - as read back once the request to use is saved
 * @param {AcceptedLevy} params.levy - the levy calculation the user accepted
 * @returns {Promise<void>}
 */
export const sendCommitmentCertificateEmail = async ({ db, quote, levy }) => {
  try {
    await sendAndRecord({ db, quote, levy })
  } catch (error) {
    logger.error(
      error,
      `Request to use confirmation email failed for ${quote.reference}; the request to use is saved`
    )
  }
}
