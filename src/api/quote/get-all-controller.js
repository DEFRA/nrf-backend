import { dbGetAllQuotes } from '../../services/db/quotes/get-all-quotes.js'
import { isCommittedQuoteDeletionBlocked } from '../../common/helpers/is-committed-quote-deletion-blocked.js'
import { hasApprovedEmail } from '../../common/helpers/has-approved-email.js'
import { config } from '../../config.js'

/**
 * Whether the delete endpoint would refuse the quote for a reason that holds
 * for every caller: it keeps a quote that has a commitment certificate and no
 * approved email where committed quotes are protected.
 *
 * @param {object} params
 * @param {import('../../services/db/quotes/quote-row-mapper.js').MappedQuote} params.quote
 * @param {boolean} params.committedQuotesKept - whether the delete endpoint keeps committed quotes here
 * @param {string[]} params.approvedPatterns - the addresses whose committed quotes can still be deleted
 * @returns {boolean}
 */
const isDeleteRefused = ({ quote, committedQuotesKept, approvedPatterns }) =>
  committedQuotesKept &&
  quote.commitmentCertificateCreatedAt !== null &&
  !hasApprovedEmail({ quote, patterns: approvedPatterns })

/**
 * @openapi
 * /quotes:
 *   get:
 *     tags:
 *       - Quote
 *     summary: Get all quotes
 *     responses:
 *       200:
 *         description: List of all quotes
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: number
 *                   reference:
 *                     type: string
 *                     example: NRL-000001
 *                   deleteEligible:
 *                     type: boolean
 *                     description: >
 *                       False only for a quote that has a commitment
 *                       certificate, and neither email on
 *                       QUOTE_DELETE_ELIGIBLE_EMAIL_PATTERNS, while the delete
 *                       endpoint keeps committed quotes: on in production, and
 *                       switched on in another environment with
 *                       QUOTE_DELETE_BLOCK_COMMITTED_QUOTES.
 *                       It says nothing about who may delete, which each
 *                       calling service decides for itself
 */
export const getAllController = {
  async handler(request, h) {
    const committedQuotesKept = isCommittedQuoteDeletionBlocked()
    const approvedPatterns = config.get('quoteDelete.eligibleEmailPatterns')
    const quotes = (await dbGetAllQuotes({ db: request.pg })).map((quote) => ({
      ...quote,
      deleteEligible: !isDeleteRefused({
        quote,
        committedQuotesKept,
        approvedPatterns
      })
    }))

    return h.response(quotes)
  }
}
