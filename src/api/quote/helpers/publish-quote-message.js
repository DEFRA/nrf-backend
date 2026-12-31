import { publishEvent } from '../../../services/sns/publish-event.js'
import { config } from '../../../config.js'

/**
 * What the impact assessor needs to assess a quote.
 * @typedef {object} QuoteToAssess
 * @property {string} reference
 * @property {import('../../../services/impact-assessor/impact-assessor.js').BoundaryToAssess} boundaryGeojson
 * @property {number} housingUnits
 * @property {Date} impactRequestedAt
 */

/**
 * Requests an impact assessment for the quote. The impact assessor echoes
 * impactRequestedAt in its callback, so the backend can ignore a callback
 * that does not answer the latest request.
 *
 * @param {object} params
 * @param {QuoteToAssess} params.quoteData
 * @param {import('pino').Logger} params.logger
 * @param {string} [params.traceId]
 * @returns {Promise<void>}
 */
export const publishQuoteMessage = ({ quoteData, logger, traceId }) => {
  return publishEvent(
    {
      topicArn: config.get('sns.topic.nrfQuoteEstimateRequest.arn'),
      data: {
        reference: quoteData.reference,
        boundaryGeojson: quoteData.boundaryGeojson,
        housingUnits: quoteData.housingUnits,
        impactRequestedAt: quoteData.impactRequestedAt.toISOString(),
        traceId
      }
    },
    logger
  )
}
