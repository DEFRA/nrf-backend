import { dbGetQuote } from '../../services/db/quotes/get-quote.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { emailQuoteLinkPayloadSchema } from './validation/email-quote-link-payload-schema.js'
import { sendRetrieveQuoteLink } from './helpers/send-retrieve-quote-link.js'
import { createLogger } from '../../common/helpers/logging/logger.js'

const logger = createLogger()

const emailMatches = (quote, submittedEmail) =>
  quote.email.address?.toLowerCase() === submittedEmail.toLowerCase()

/**
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {{ matched: boolean, committed: boolean }} result
 * @returns {import('@hapi/hapi').ResponseObject} 200 response with the result
 */
const respond = (h, { matched, committed }) =>
  h.response({ matched, committed }).code(statusCodes.ok)

/**
 * @openapi
 * /quotes/email-quote-link:
 *   post:
 *     tags:
 *       - Quote
 *     summary: Email a magic link to retrieve a saved quote
 *     description: >
 *       Looks up the quote for the reference and checks the email matches its
 *       owner (ignoring case). On a match with a quote that has no commitment
 *       certificate, issues a single-use token that lasts 24 hours (expiring
 *       any earlier one) and emails the magic link. A matched quote that has a
 *       commitment certificate is already committed, so no link is sent.
 *       Reports whether a quote matched and whether it is committed so the
 *       caller can show the right page; both values are needed to match, and
 *       committed is only true on a match, which limits enumeration.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - reference
 *               - email
 *             properties:
 *               reference:
 *                 type: string
 *                 example: NRL-000001
 *               email:
 *                 type: string
 *     responses:
 *       200:
 *         description: Whether a quote matched and whether it is committed; the email was sent when matched and not committed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 matched:
 *                   type: boolean
 *                 committed:
 *                   type: boolean
 *                   description: True only when a quote matched and it has a commitment certificate
 *       400:
 *         description: Reference or email format is invalid
 */
export const emailQuoteLinkController = {
  options: {
    validate: {
      payload: emailQuoteLinkPayloadSchema
    }
  },
  async handler(request, h) {
    const { reference, email } = request.payload
    const quote = await dbGetQuote({ db: request.pg, reference })

    if (!quote || !emailMatches(quote, email)) {
      return respond(h, { matched: false, committed: false })
    }

    if (quote.commitmentCertificateCreatedAt) {
      return respond(h, { matched: true, committed: true })
    }

    const emailSent = await sendRetrieveQuoteLink({ db: request.pg, quote })
    if (!emailSent) {
      // Not surfaced as an error: a failure only happens for a matching quote,
      // so it would reveal the match. The notification row is recorded without
      // a Notify id so the failed send can be retried later.
      logger.warn(
        { quoteId: quote.id },
        'Retrieve quote email was not sent; responding as if it was'
      )
    }

    return respond(h, { matched: true, committed: false })
  }
}
