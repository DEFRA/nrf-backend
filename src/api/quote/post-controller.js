import { audit } from '@defra/cdp-auditing'
import { auditEvents } from '../../common/constants/audit-events.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { dbCreatePricedQuote } from '../../services/db/quotes/create-priced-quote.js'
import { recalculateLevy } from '../../services/impact-assessor/impact-assessor.js'
import { quoteSchema } from './validation/post-schema.js'
import { publishQuoteMessage } from './helpers/publish-quote-message.js'
import { sendQuoteResultsEmail } from './helpers/send-quote-results-email.js'
import { findQuoteLpaNames } from './helpers/find-quote-lpa-names.js'
import { createLogger } from '../../common/helpers/logging/logger.js'
import { getTraceId } from '@defra/hapi-tracing'

const logger = createLogger()

/**
 * @typedef {import('../../services/db/quotes/create-quote.js').NewQuote} NewQuote
 * @typedef {Awaited<ReturnType<typeof dbCreatePricedQuote>>} PricedQuote
 */

/**
 * Records the quote's creation, and its creator's when new, in the audit trail,
 * flagged internal when the quote turns analytics and audit off.
 * @param {object} params
 * @param {Pick<NewQuote, 'email' | 'disableAnalyticsAudit'>} params.quoteData
 * @param {PricedQuote} params.quote
 */
const auditQuoteCreated = ({ quoteData, quote }) => {
  const internal = quoteData.disableAnalyticsAudit ?? false
  if (quote.userCreated) {
    audit({
      event: {
        category: auditEvents.user.category,
        action: auditEvents.user.createUser
      },
      context: { internal, user: { id: quote.userId, email: quoteData.email } }
    })
  }
  audit({
    event: {
      category: auditEvents.quote.category,
      action: auditEvents.quote.createQuote,
      actor: { type: 'user', id: quote.userId }
    },
    context: { internal, quote }
  })
}

/**
 * Requests the new quote's impact assessment. The quote and its levy are
 * saved, so a failure is logged rather than failing the request.
 * @param {object} params
 * @param {import('@hapi/hapi').Request} params.request
 * @param {NewQuote} params.quoteData
 * @param {PricedQuote} params.quote
 * @returns {Promise<void>}
 */
const requestImpactAssessment = async ({ request, quoteData, quote }) => {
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
  } catch (error) {
    logger.error(
      error,
      `Could not request the impact assessment for ${quote.reference}; the quote is saved`
    )
  }
}

/**
 * Sends the new quote's results email. The quote is saved and its impact
 * assessment requested, so a failure is logged rather than failing the
 * request, which a resubmit would turn into a second quote.
 * @param {object} params
 * @param {import('@hapi/hapi').Request} params.request
 * @param {NewQuote} params.quoteData
 * @param {PricedQuote} params.quote
 * @param {import('../../services/db/quote_levy_history/queries.js').LevyCalculation} params.levy
 * @returns {Promise<void>}
 */
const sendResultsEmail = async ({ request, quoteData, quote, levy }) => {
  try {
    await sendQuoteResultsEmail({ db: request.pg, quote, quoteData, levy })
  } catch (error) {
    logger.error(
      error,
      `Could not send the quote results email for ${quote.reference}; the quote is saved`
    )
  }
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
 *       quote with that levy, requests the impact assessment, then sends the
 *       quote results email. A failure to request the impact assessment or to
 *       send the email is logged and does not fail the request. The boundary
 *       must fall in exactly one EDP.
 *
 *       Also looks up the local planning authorities (LPAs) the boundary
 *       overlaps from the impact assessor, and saves their names with the
 *       quote. Any LPA names in the request are rejected. When the lookup
 *       fails, times out or finds none, the quote is saved without them. They
 *       are always looked up again when request to use is completed.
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
    await requestImpactAssessment({ request, quoteData, quote })
    await sendResultsEmail({ request, quoteData, quote, levy })
    return h
      .response({ reference: quote.reference })
      .header('Location', `/quotes/${quote.reference}`)
      .code(statusCodes.created)
  }
}
