/**
 * Stands in for the LPAs saved against a quote until they are saved; every
 * quote reads as overlapping these two.
 */
export const PLACEHOLDER_LPA_NAMES = Object.freeze([
  'Placeholder LPA one',
  'Placeholder LPA two'
])

/**
 * The name of every LPA the quote's boundary overlaps.
 *
 * @param {import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote} _quote
 * @returns {string[]}
 */
export const getQuoteLpaNames = (_quote) => [...PLACEHOLDER_LPA_NAMES]
