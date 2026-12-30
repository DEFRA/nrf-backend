import { publishEvent } from '../../../services/sns/publish-event.js'
import { config } from '../../../config.js'

/**
 * Requests an impact assessment for the quote. The impact assessor echoes
 * impactRequestedAt in its callback, so the backend can ignore a callback
 * that does not answer the latest request.
 *
 * @param {object} params
 * @param {{ reference: string, boundaryGeojson: import('../../../services/impact-assessor/impact-assessor.js').BoundaryToAssess, housingUnits: number, impactRequestedAt: Date }} params.quoteData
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
