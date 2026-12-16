/**
 * The subject line, in the same notation as the body below.
 */
export const NE_OPERATIONS_CERTIFICATE_EMAIL_SUBJECT =
  '((nrfQuoteReference)) – Commitment certificate created'

/**
 * The email telling the Natural England operations team a commitment
 * certificate was created, in Notify template notation: the same Markdown and
 * ((placeholders)) a Notify template would hold, filled in by
 * buildNeOperationsCertificateEmailContent. Interim copy, until the content
 * designers provide the final wording.
 *
 * A new line renders as a line break in the email.
 */
export const NE_OPERATIONS_CERTIFICATE_EMAIL_TEMPLATE = `# A commitment certificate has been created

NRL reference: ((nrfQuoteReference))
Developer email address: ((developerEmailAddress))
Local planning authorities: ((lpaNames))
Commitment certificate: ((certificateUrl))`
