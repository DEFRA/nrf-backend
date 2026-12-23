import { formatCurrency, formatNumber } from '@defra/nrf-library'

import { fillEmailTemplate } from './fill-email-template.js'
import {
  COMMITMENT_CERTIFICATE_EMAIL_SUBJECT,
  COMMITMENT_CERTIFICATE_EMAIL_TEMPLATE
} from './commitment-certificate-email-template.js'

/**
 * Builds the request to use confirmation email by filling in its Notify-style
 * template. It is sent through a Notify template that only passes the subject
 * and content through, so the copy only ever changes with a backend deploy.
 *
 * @param {object} params
 * @param {string} params.nrfQuoteReference
 * @param {string} params.startPageUrl - link to the service start page
 * @param {string} params.certificateUrl - link to the quote's commitment certificate
 * @param {string[]} params.edpNames - the full name of every EDP the development is planned in
 * @param {number} params.housingUnits
 * @param {number} params.levyAmount - the provisional amount in pounds, as the request to use sent it
 * @param {number} params.levyAmountInflationAdjusted - same
 * @returns {import('./build-quote-email-content.js').EmailContent}
 */
export const buildCommitmentCertificateEmailContent = ({
  nrfQuoteReference,
  startPageUrl,
  certificateUrl,
  edpNames,
  housingUnits,
  levyAmount,
  levyAmountInflationAdjusted
}) => {
  const values = {
    nrfQuoteReference,
    startPageUrl,
    certificateUrl,
    edpNames: edpNames.join(', '),
    residentialUnits: `${formatNumber(housingUnits)} unit${housingUnits === 1 ? '' : 's'}`,
    levyAmount: formatCurrency(levyAmount, { hideZeroPence: true }),
    levyAmountInflationAdjusted: formatCurrency(levyAmountInflationAdjusted, {
      hideZeroPence: true
    })
  }

  return {
    subject: fillEmailTemplate({
      template: COMMITMENT_CERTIFICATE_EMAIL_SUBJECT,
      values
    }),
    content: fillEmailTemplate({
      template: COMMITMENT_CERTIFICATE_EMAIL_TEMPLATE,
      values
    })
  }
}
