import { matchesEmailPattern } from './matches-email-pattern.js'

/**
 * Whether either of a quote's emails is an approved internal address: the one
 * the quote was created with, or the Defra ID one its commitment certificate
 * was created with. The admin frontend decides who may delete a quote in
 * production by the same two emails.
 *
 * @param {object} params
 * @param {Pick<import('../../services/db/quotes/quote-row-mapper.js').MappedQuote, 'email' | 'user'>} params.quote
 * @param {string[]} params.patterns - approved email addresses or @domain suffixes
 * @returns {boolean}
 */
export const hasApprovedEmail = ({ quote, patterns }) =>
  [quote.email?.address, quote.user?.email]
    .filter(Boolean)
    .some((email) => matchesEmailPattern({ email, patterns }))
