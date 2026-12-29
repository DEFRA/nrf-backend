import { config } from '../../config.js'
import { hasApprovedEmail } from './has-approved-email.js'
import { isCommittedQuoteDeletionBlocked } from './is-committed-quote-deletion-blocked.js'

/**
 * Whether the quote would be kept once it has a commitment certificate:
 * committed quotes are protected here and neither of its emails is an approved
 * internal address.
 *
 * @param {object} params
 * @param {Parameters<typeof hasApprovedEmail>[0]['quote']} params.quote
 * @returns {boolean}
 */
export const isCommittedQuoteProtected = ({ quote }) =>
  isCommittedQuoteDeletionBlocked() &&
  !hasApprovedEmail({
    quote,
    patterns: config.get('quoteDelete.eligibleEmailPatterns')
  })
