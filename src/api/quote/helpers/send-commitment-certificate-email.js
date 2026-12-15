import { config } from '../../../config.js'
import { EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK } from '../../../common/constants/email-type.js'
import { createLogger } from '../../../common/helpers/logging/logger.js'
import { sendEmail } from '../../../services/send-email/send-email-client.js'
import { dbGetQuote } from '../../../services/db/quotes/get-quote.js'
import { buildCommitmentCertificateEmailContent } from './build-commitment-certificate-email-content.js'
import { buildCommitmentCertificateLink } from './build-commitment-certificate-link.js'
import { buildStartPageLink } from './build-start-page-link.js'
import { recordEmailNotification } from './record-email-notification.js'

const logger = createLogger()

/**
 * @typedef {Parameters<typeof import('../../../services/db/quote_edp_results/queries.js').dbSaveLevyCalculation>[0]['levy']} AcceptedLevy
 */

/**
 * @typedef {Pick<AcceptedLevy, 'units' | 'provisionalAmount' | 'inflationAdjustedAmount'>} CertificateEmailLevy - the figures the email shows
 */

/**
 * @typedef {import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote} MappedQuote
 */

/**
 * @typedef {import('../../../services/db/quotes/quote-row-mapper.js').MappedRequestToUseUser} MappedRequestToUseUser
 */

/**
 * @typedef {Omit<MappedQuote, 'user'> & { user: MappedRequestToUseUser }} QuoteWithUser - a stored quote with the request to use user, whose email address the email goes to
 */

/**
 * @typedef {{ notificationId: string, sentDateTime: string }} SentEmail - a send Notify accepted
 */

/**
 * @param {object} params
 * @param {string} params.reference
 * @param {MappedQuote['edps']} params.edps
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
 * @param {QuoteWithUser} params.quote
 * @param {CertificateEmailLevy} params.levy
 * @param {string} [params.emailReference=quote.reference] - the Notify client reference; a re-send passes one that names the attempt
 * @returns {Promise<SentEmail | null>} null when Notify rejected the send
 */
const sendCertificateEmail = async ({
  quote,
  levy,
  emailReference = quote.reference
}) => {
  const { reference, user, edps } = quote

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
 * @param {QuoteWithUser} params.quote - as read back once the request to use is saved
 * @param {AcceptedLevy} params.levy - the levy calculation the user accepted
 * @returns {Promise<void>}
 */
const sendAndRecord = async ({ db, quote, levy }) => {
  const emailResult = await sendCertificateEmail({ quote, levy })

  await recordEmailNotification({
    db,
    quoteId: quote.id,
    emailResult,
    emailType: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
  })
}

/**
 * The levy the request to use committed to, read from a stored quote. That
 * request saved the accepted calculation as the quote's current one, one row
 * per EDP, and every row carries the same figures. The database returns the
 * amounts as strings; the email is built from numbers.
 *
 * @param {MappedQuote} quote
 * @returns {CertificateEmailLevy | undefined} undefined when the quote has no calculation to show
 */
export const committedLevy = ({ edps }) => {
  const { levyGbp } = edps[0] ?? {}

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
 * stored now. Never throws: a send that fails counts as one Notify rejected,
 * so the attempt is still recorded against the email's row.
 *
 * @param {object} params
 * @param {MappedQuote} params.quote
 * @param {number} params.retryNo - retry number, which makes the Notify reference unique to the attempt
 * @returns {Promise<SentEmail | null>} null when nothing was sent
 */
export const resendCommitmentCertificateEmail = async ({ quote, retryNo }) => {
  const levy = committedLevy(quote)

  if (!levy) {
    logger.warn(
      {
        event: {
          action: 'commitment-certificate-email-resend-skipped',
          reason: 'no-levy-calculation'
        }
      },
      `Quote ${quote.reference} (id ${quote.id}) has no levy calculation; its commitment certificate email cannot be re-sent`
    )
    return null
  }

  // A quote committed before request to use details were recorded has no
  // request to use user, so no account can open its certificate
  if (!quote.user) {
    logger.warn(
      {
        event: {
          action: 'commitment-certificate-email-resend-skipped',
          reason: 'no-request-to-use-user'
        }
      },
      `Quote ${quote.reference} (id ${quote.id}) has no request to use user; its commitment certificate email cannot be re-sent`
    )
    return null
  }

  return sendCertificateEmail({
    quote,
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
 * quote. A repeat request is rejected, so
 * nothing here may fail the request: reading the quote back, sending the
 * email and recording the notification are all guarded, and a failure is
 * logged instead. A delivery Notify reports as failed is retried later by
 * the failed-email retry worker.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @param {AcceptedLevy} params.levy - the levy calculation the user accepted
 * @returns {Promise<void>}
 */
export const sendCommitmentCertificateEmail = async ({
  db,
  reference,
  levy
}) => {
  try {
    const quote = await dbGetQuote({ db, reference })
    if (quote) {
      await sendAndRecord({ db, quote, levy })
    }
  } catch (error) {
    logger.error(
      error,
      `Request to use confirmation email failed for ${reference}; the request to use is saved`
    )
  }
}
