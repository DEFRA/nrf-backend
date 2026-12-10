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
 * @param {object} params
 * @param {string} params.reference
 * @param {import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote['edps']} params.edps
 * @param {AcceptedLevy} params.levy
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
 * Sends the email and records the notification. A send that throws is treated
 * like one Notify rejected, so that failure still leaves a row without an id.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote} params.quote - as read back once the request to use is saved
 * @param {AcceptedLevy} params.levy - the levy calculation the user accepted
 * @returns {Promise<void>}
 */
const sendAndRecord = async ({ db, quote, levy }) => {
  const { id: quoteId, reference, email, edps } = quote

  let emailResult = null
  try {
    emailResult = await sendEmail({
      recipientEmailAddress: email.address,
      emailReference: reference,
      emailBodyVariables: emailContent({ reference, edps, levy }),
      templateId: config.get('notify.templateIds.commitmentCertificate')
    })
  } catch (error) {
    logger.error(
      error,
      `Notify sendEmail threw for the commitment certificate email of ${reference}`
    )
  }

  await recordEmailNotification({
    db,
    quoteId,
    emailResult,
    emailType: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
  })
}

/**
 * Sends the request to use confirmation email, with the link to the quote's
 * commitment certificate, and records the notification.
 *
 * Called once the request to use is saved. A repeat request is rejected, so
 * this is the only chance to send the email, and nothing here may fail the
 * request: reading the quote back, sending the email and recording the
 * notification are all guarded, and a failure is logged instead.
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
