import { audit } from '@defra/cdp-auditing'
import { auditEvents } from '../../common/constants/audit-events.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { dbCreatePricedQuote } from '../../services/db/quotes/create-priced-quote.js'
import { recalculateLevy } from '../../services/impact-assessor/impact-assessor.js'
import { quoteSchema } from './validation/post-schema.js'
import { publishQuoteMessage } from './helpers/publish-quote-message.js'
import { sendQuoteResultsEmail } from './helpers/send-quote-results-email.js'
import { findQuoteLpaNames } from './helpers/find-quote-lpa-names.js'
import { getTraceId } from '@defra/hapi-tracing'

/**
 * Records the quote's creation, and its creator's when new, in the audit trail.
 * @param {object} params
 * @param {{ email: string, disableAnalyticsAudit?: boolean }} params.quoteData
 * @param {Awaited<ReturnType<typeof dbCreatePricedQuote>>} params.quote
 */
const auditQuoteCreated = ({ quoteData, quote }) => {
  if (quoteData.disableAnalyticsAudit) {
    return
  }
  if (quote.userCreated) {
    audit({
      event: {
        category: auditEvents.user.category,
        action: auditEvents.user.createUser
      },
      context: { user: { id: quote.userId, email: quoteData.email } }
    })
  }
  audit({
    event: {
      category: auditEvents.quote.category,
      action: auditEvents.quote.createQuote,
      actor: { type: 'user', id: quote.userId }
    },
    context: { quote }
  })
}

/**
 * @openapi
 * /quotes:
 *   post:
 *     tags:
 *       - Quote
 *     summary: Create a quote and send confirmation email
 *     description: >
 *       Prices the levy through the impact assessor's levy endpoint, saves the
 *       quote with that levy, sends the quote results email, then requests the
 *       impact assessment. A failure to request the impact assessment is
 *       logged and does not fail the request. The boundary must fall in
 *       exactly one EDP.
 *
 *       Also looks up the local planning authorities (LPAs) the boundary
 *       overlaps from the impact assessor, and saves their names with the
 *       quote. Any LPA names in the request are rejected. When the lookup
 *       fails, times out or finds none, the quote is saved without them; they
 *       are looked up again when request to use is completed.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - planningType
 *               - boundaryEntryType
 *               - developmentTypes
 *               - email
 *             properties:
 *               planningType:
 *                 type: string
 *                 enum:
 *                   - full-planning-permission
 *                   - outline-planning-permission
 *                   - hybrid-planning-permission
 *                   - other
 *               boundaryEntryType:
 *                 type: string
 *                 enum: [draw, upload]
 *               housingUnits:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 999999
 *                 description: Required when developmentTypes includes housing
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       201:
 *         description: Quote created
 *         headers:
 *           Location:
 *             schema:
 *               type: string
 *             description: URL of the created quote
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 reference:
 *                   type: string
 *                   example: NRL-000001
 *       400:
 *         description: Validation error
 *       502:
 *         description: The levy could not be priced; no quote is saved
 */
export const postController = {
  options: {
    payload: {
      allow: 'application/json'
    },
    validate: {
      query: false,
      payload: quoteSchema
    }
  },
  async handler(request, h) {
    const { boundaryGeojson, housingUnits } = request.payload
    const levy = await recalculateLevy({
      edpId: boundaryGeojson.intersectingEdps[0].edpId,
      units: housingUnits,
      requestDate: new Date()
    })
    const lpaNames = await findQuoteLpaNames({
      boundary: boundaryGeojson.boundaryGeometryOriginal
    })
    const quoteData = { ...request.payload, lpaNames }
    const quote = await dbCreatePricedQuote({ db: request.pg, quoteData, levy })

    auditQuoteCreated({ quoteData, quote })
    await sendQuoteResultsEmail({ db: request.pg, quote, quoteData, levy })
    try {
      await publishQuoteMessage({
        quoteData: {
          ...quoteData,
          reference: quote.reference,
          impactRequestedAt: quote.impactRequestedAt
        },
        logger: request.logger,
        traceId: getTraceId()
      })
    } catch {
      // Already logged. The quote, its levy and its email are saved, so a
      // failure to request the impact assessment does not fail the request.
    }
    return h
      .response({ reference: quote.reference })
      .header('Location', `/quotes/${quote.reference}`)
      .code(statusCodes.created)
  }
}
