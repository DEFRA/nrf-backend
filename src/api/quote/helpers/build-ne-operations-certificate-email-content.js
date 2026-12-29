import { fillEmailTemplate } from './fill-email-template.js'
import {
  NE_OPERATIONS_CERTIFICATE_EMAIL_SUBJECT,
  NE_OPERATIONS_CERTIFICATE_EMAIL_TEMPLATE
} from './ne-operations-certificate-email-template.js'

const LPA_LOOKUP_FAILED =
  'An error occurred fetching the local planning authorities'

/**
 * Builds the email telling the Natural England operations team a commitment
 * certificate was created, by filling in its Notify-style template. It is sent
 * through a Notify template that only passes the subject and content through,
 * so the copy only ever changes with a backend deploy.
 *
 * @param {object} params
 * @param {string} params.nrfQuoteReference
 * @param {string} params.developerEmailAddress - the Defra ID email of the user who requested to use the levy
 * @param {string[]} params.lpaNames - the name of every LPA the quote's boundary overlaps; empty when their lookup failed or found none
 * @param {string} params.certificateUrl - link to the quote's commitment certificate
 * @returns {import('./build-quote-email-content.js').EmailContent}
 */
export const buildNeOperationsCertificateEmailContent = ({
  nrfQuoteReference,
  developerEmailAddress,
  lpaNames,
  certificateUrl
}) => {
  const values = {
    nrfQuoteReference,
    developerEmailAddress,
    lpaNames: lpaNames.length ? lpaNames.join(', ') : LPA_LOOKUP_FAILED,
    certificateUrl
  }

  return {
    subject: fillEmailTemplate({
      template: NE_OPERATIONS_CERTIFICATE_EMAIL_SUBJECT,
      values
    }),
    content: fillEmailTemplate({
      template: NE_OPERATIONS_CERTIFICATE_EMAIL_TEMPLATE,
      values
    })
  }
}
