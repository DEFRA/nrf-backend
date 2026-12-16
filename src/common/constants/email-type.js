/**
 * `quote_email_notifications.email_type` values. The set is mirrored by the
 * `chk_qen_email_type` CHECK constraint, so adding one here needs a matching
 * changeset to widen that constraint.
 *
 * @typedef {'quote_results' | 'resend_quote_link' | 'retrieve_quote_link' | 'commitment_certificate_link' | 'ne_operations_certificate'} EmailType
 */
export const EMAIL_TYPE_QUOTE_RESULTS = 'quote_results'
export const EMAIL_TYPE_RESEND_QUOTE_LINK = 'resend_quote_link'
export const EMAIL_TYPE_RETRIEVE_QUOTE_LINK = 'retrieve_quote_link'
export const EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK =
  'commitment_certificate_link'
export const EMAIL_TYPE_NE_OPERATIONS_CERTIFICATE = 'ne_operations_certificate'

/**
 * The email types that carry a quote and its results. Queries that report the
 * quote's headline email status match on this list rather than excluding the
 * types they don't want, so a new email type has to opt in deliberately
 * instead of being swept in by default.
 */
export const QUOTE_EMAIL_TYPES = [
  EMAIL_TYPE_QUOTE_RESULTS,
  EMAIL_TYPE_RESEND_QUOTE_LINK
]

/**
 * The email types the Notify retry worker re-sends when Notify reports a
 * retryable delivery failure: the quote-class types above, the retrieve-quote
 * magic link, the commitment certificate email and the email telling the
 * Natural England operations team about a new certificate. Deliberately wider than
 * QUOTE_EMAIL_TYPES — an email of another kind must never displace the quote's
 * headline email status, but a failed send is still retried. Keep the two
 * lists separate.
 *
 * A type belongs here only once the retry worker has a sender for it: a type
 * it has no sender for is skipped, so a failed email would never be retried.
 */
export const RETRYABLE_EMAIL_TYPES = [
  ...QUOTE_EMAIL_TYPES,
  EMAIL_TYPE_RETRIEVE_QUOTE_LINK,
  EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK,
  EMAIL_TYPE_NE_OPERATIONS_CERTIFICATE
]
