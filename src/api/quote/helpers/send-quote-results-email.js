import { config } from '../../../config.js'
import { EMAIL_TYPE_QUOTE_RESULTS } from '../../../common/constants/email-type.js'
import { buildRequestToUseLink } from './build-request-to-use-link.js'
import { recordEmailNotification } from './record-email-notification.js'
import { sendQuoteEmail } from './send-quote-email.js'

/**
 * Sends a new quote's results email, which depends only on its levy, and
 * records the send against the quote.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {Pick<import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote, 'id' | 'reference'>} params.quote
 * @param {Pick<import('../../../services/db/quotes/create-quote.js').NewQuote, 'email' | 'housingUnits' | 'planningType'>} params.quoteData the quote journey's answers
 * @param {import('../../../services/db/quote_levy_history/queries.js').LevyCalculation} params.levy
 * @returns {Promise<void>}
 */
export const sendQuoteResultsEmail = async ({ db, quote, quoteData, levy }) => {
  const emailResult = await sendQuoteEmail({
    nrfQuoteReference: quote.reference,
    nrfServiceUrl: config.get('frontEndBaseUrl'),
    recipientEmailAddress: quoteData.email,
    edps: [
      {
        edpName: levy.edpName,
        levyGbp: {
          baseAmount: levy.provisionalAmount,
          amountInflationAdjusted: levy.inflationAdjustedAmount
        }
      }
    ],
    housingUnits: quoteData.housingUnits,
    planningType: quoteData.planningType,
    requestToUseLink: buildRequestToUseLink({ reference: quote.reference })
  })

  await recordEmailNotification({
    db,
    quoteId: quote.id,
    emailResult,
    emailType: EMAIL_TYPE_QUOTE_RESULTS
  })
}
