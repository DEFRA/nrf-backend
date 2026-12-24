import { audit } from '@defra/cdp-auditing'
import Boom from '@hapi/boom'
import { auditEvents } from '../../common/constants/audit-events.js'
import { dbGetQuote } from '../../services/db/quotes/get-quote.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { patchSchema } from './validation/patch-schema.js'
import { referenceParamSchema } from './validation/reference-param-schema.js'
import { withQuoteLock } from '../../services/db/quotes/with-quote-lock.js'
import { dbApplyImpactAssessment } from '../../services/db/quotes/impact-assessment.js'
import { createLogger } from '../../common/helpers/logging/logger.js'

const logger = createLogger()

/**
 * Audits the impact assessment applied to the quote. Only the reference and
 * the assessed EDPs are sent: a callback can arrive after the commitment
 * certificate, when the quote also holds the developer's personal details.
 * It is flagged internal when the quote turns analytics and audit off.
 *
 * @param {object} params
 * @param {string} params.reference
 * @param {boolean} params.internal
 * @param {import('../../services/db/quote_edp_impacts/queries.js').EdpImpactAssessment[]} params.edps
 * @returns {void}
 */
const auditImpactAssessment = ({ reference, internal, edps }) =>
  audit({
    event: {
      category: auditEvents.quote.category,
      action: auditEvents.quote.updateQuote,
      actor: { type: 'impact-assessor' }
    },
    context: {
      internal,
      quote: {
        reference,
        edps: edps.map(({ edpId, edpName, impact, catchments }) => ({
          edpId,
          edpName,
          impact,
          catchments
        }))
      }
    }
  })

/**
 * @openapi
 * components:
 *   schemas:
 *     ImpactMeasurement:
 *       type: object
 *       additionalProperties: false
 *       required:
 *         - amount
 *         - unit
 *       properties:
 *         amount:
 *           type: number
 *         unit:
 *           type: string
 *           enum:
 *             - kg/yr
 * /quotes/{reference}:
 *   patch:
 *     tags:
 *       - Quote
 *     summary: Apply an impact assessment to a quote
 *     description: >
 *       The impact assessor's callback. Replaces the quote's impact assessment
 *       with the EDPs sent: each is saved, and an EDP the quote had that is not
 *       sent is removed. A callback whose impactRequestedAt is earlier than the
 *       quote's latest request has been overtaken, so it changes nothing and
 *       still returns 200. The levy is not part of the callback, and one that
 *       sends it is rejected. No email is sent.
 *     parameters:
 *       - in: path
 *         name: reference
 *         required: true
 *         schema:
 *           type: string
 *           pattern: ^NRL-\d{6}$
 *         example: NRL-000001
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - edps
 *               - impactRequestedAt
 *             properties:
 *               impactRequestedAt:
 *                 type: string
 *                 format: date-time
 *                 description: The request time from the SNS message, echoed back
 *               edps:
 *                 type: array
 *                 items:
 *                   type: object
 *                   additionalProperties: false
 *                   required:
 *                     - edpId
 *                     - edpName
 *                     - impact
 *                     - catchments
 *                     - fullOutput
 *                   properties:
 *                     edpId:
 *                       type: integer
 *                     edpName:
 *                       type: string
 *                     impact:
 *                       type: object
 *                       required:
 *                         - nitrogenTotal
 *                         - phosphorusTotal
 *                       properties:
 *                         nitrogenTotal:
 *                           $ref: '#/components/schemas/ImpactMeasurement'
 *                         phosphorusTotal:
 *                           $ref: '#/components/schemas/ImpactMeasurement'
 *                     catchments:
 *                       type: array
 *                       items:
 *                         type: object
 *                         required:
 *                           - label
 *                           - catchmentId
 *                           - catchmentOverlapPercentage
 *                         properties:
 *                           label:
 *                             type: string
 *                           catchmentId:
 *                             type: string
 *                             nullable: true
 *                           catchmentOverlapPercentage:
 *                             type: number
 *                     fullOutput:
 *                       type: object
 *                       description: The impact assessor's full output for the EDP
 *     responses:
 *       200:
 *         description: Quote updated
 *       400:
 *         description: Validation error
 *       404:
 *         description: Quote not found
 */
export const patchController = {
  options: {
    validate: {
      params: referenceParamSchema,
      payload: patchSchema
    }
  },
  async handler(request, h) {
    const quote = await dbGetQuote({
      db: request.pg,
      reference: request.params.reference
    })

    if (!quote) {
      return Boom.notFound()
    }
    const { id, reference, disableAnalyticsAudit } = quote
    const { edps, impactRequestedAt } = request.payload

    const applied = await withQuoteLock({
      db: request.pg,
      quoteId: id,
      work: (client) =>
        dbApplyImpactAssessment({
          db: client,
          quoteId: id,
          edps,
          impactRequestedAt
        })
    })

    if (!applied) {
      logger.info(
        { event: { action: 'impact-assessment-ignored' } },
        `Ignored the impact assessment for ${reference} requested at ${impactRequestedAt.toISOString()}: a later request has overtaken it`
      )
      return h.response().code(statusCodes.ok)
    }

    auditImpactAssessment({
      reference,
      internal: disableAnalyticsAudit,
      edps
    })

    return h.response().code(statusCodes.ok)
  }
}
