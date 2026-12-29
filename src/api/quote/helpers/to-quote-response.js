/**
 * @typedef {import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote} MappedQuote
 */

/**
 * A quote's EDPs, in the one place the response gives them.
 * @typedef {{ edps: MappedQuote['edps'] } | { edpImpacts: Array<Pick<MappedQuote['edps'][number], 'edpId' | 'impact' | 'catchments'>> }} ResponseEdps
 */

/**
 * A quote as GET /quotes returns it. Without a certificate its EDPs are the
 * current ones, in edps. With one they are the committed ones, in
 * commitmentCertificate.edps, and each EDP's impact, which can arrive after
 * the certificate, is listed apart in edpImpacts.
 *
 * @param {MappedQuote} mappedQuote
 * @returns {Omit<MappedQuote, 'edps'> & ResponseEdps}
 */
export const toQuoteResponse = ({ edps, ...quote }) =>
  quote.commitmentCertificate
    ? {
        ...quote,
        edpImpacts: edps.map(({ edpId, impact, catchments }) => ({
          edpId,
          impact,
          catchments
        }))
      }
    : { ...quote, edps }
