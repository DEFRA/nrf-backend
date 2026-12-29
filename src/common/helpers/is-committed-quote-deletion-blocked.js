import { config } from '../../config.js'

/**
 * Whether the delete endpoint keeps a quote that has a commitment
 * certificate. The block is on in production; in another environment it can
 * be switched on for a test.
 *
 * @returns {boolean}
 */
export const isCommittedQuoteDeletionBlocked = () =>
  config.get('quoteDelete.blockCommittedQuotes') ||
  config.get('cdpEnvironment') === 'prod'
