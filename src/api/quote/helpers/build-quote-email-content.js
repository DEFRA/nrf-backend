import { formatCurrency, formatNumber } from '@defra/nrf-library'

import { sumEdpLevyAmount } from '../../../common/helpers/sum-edp-levy-amount.js'
import { fillEmailTemplate } from './fill-email-template.js'
import { getPlanningTypeDisplay } from './get-planning-type-display.js'
import {
  QUOTE_EMAIL_SUBJECT,
  QUOTE_EMAIL_TEMPLATE
} from './quote-email-template.js'

/**
 * @typedef {{ subject: string, content: string }} EmailContent
 */

/**
 * @typedef {object} QuoteEmailEdp
 * @property {string} edpName
 * @property {object} levyGbp
 * @property {number | string} levyGbp.baseAmount - the provisional amount, units × base price, before the under £50 rule; a number from the PATCH payload, a string from the database (NUMERIC columns)
 * @property {number | string} levyGbp.amountInflationAdjusted - same
 */

/**
 * Builds the quote email by filling in its Notify-style template. It is sent
 * through a Notify template that only passes the subject and content through,
 * so the copy only ever changes with a backend deploy.
 *
 * @param {object} params
 * @param {string} params.nrfQuoteReference
 * @param {string} params.nrfServiceUrl
 * @param {QuoteEmailEdp[]} params.edps
 * @param {number} params.housingUnits
 * @param {string} params.planningType
 * @param {string} params.requestToUseLink
 * @returns {EmailContent}
 */
export const buildQuoteEmailContent = ({
  nrfQuoteReference,
  nrfServiceUrl,
  edps,
  housingUnits,
  planningType,
  requestToUseLink
}) => {
  const values = {
    nrfQuoteReference,
    edpNames: edps.map(({ edpName }) => edpName).join(', '),
    housingUnits: formatNumber(housingUnits),
    planningType: getPlanningTypeDisplay(planningType),
    levyAmount: formatCurrency(
      sumEdpLevyAmount({ edps, amount: 'baseAmount' }),
      { hideZeroPence: true }
    ),
    levyAmountInflationAdjusted: formatCurrency(
      sumEdpLevyAmount({ edps, amount: 'amountInflationAdjusted' }),
      { hideZeroPence: true }
    ),
    nrfServiceUrl,
    requestToUseLink
  }

  return {
    subject: fillEmailTemplate({ template: QUOTE_EMAIL_SUBJECT, values }),
    content: fillEmailTemplate({ template: QUOTE_EMAIL_TEMPLATE, values })
  }
}
