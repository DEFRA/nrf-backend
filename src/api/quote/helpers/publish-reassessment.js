import { createLogger } from '../../../common/helpers/logging/logger.js'
import { dbGetBoundaryToAssess } from '../../../services/db/quotes/request-to-use-boundary.js'
import { publishQuoteMessage } from './publish-quote-message.js'

const logger = createLogger()

/**
 * The boundary to assess again: the one the user saved in request to use, or
 * for a housing units change the quote's saved boundary, in the EDP of the
 * levy the user accepted.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @param {import('../../../services/db/quote_levy_history/queries.js').LevyCalculation} params.levy
 * @param {import('../../../services/db/quotes/create-commitment-certificate.js').ReassessImpact} params.reassessImpact
 * @returns {Promise<import('../../../services/impact-assessor/impact-assessor.js').BoundaryToAssess>}
 */
const getBoundaryToAssess = async ({ db, reference, levy, reassessImpact }) =>
  reassessImpact.boundary?.boundaryGeojson ?? {
    boundaryGeometryOriginal: await dbGetBoundaryToAssess({ db, reference }),
    intersectingEdps: [{ label: levy.edpName, edpId: levy.edpId }]
  }

/**
 * Requests the impact assessment again once the commitment certificate is
 * created. The certificate is already saved and its emails sent, so a
 * failure is logged rather than failing the request.
 *
 * @param {object} params
 * @param {import('@hapi/hapi').Request} params.request
 * @param {string} params.reference
 * @param {import('../../../services/db/quote_levy_history/queries.js').LevyCalculation} params.levy the levy the user accepted, whose units are assessed
 * @param {import('../../../services/db/quotes/create-commitment-certificate.js').ReassessImpact} params.reassessImpact
 * @param {Date} params.impactRequestedAt
 * @param {string} [params.traceId]
 * @returns {Promise<void>}
 */
export const publishReassessment = async ({
  request,
  reference,
  levy,
  reassessImpact,
  impactRequestedAt,
  traceId
}) => {
  try {
    const boundaryGeojson = await getBoundaryToAssess({
      db: request.pg,
      reference,
      levy,
      reassessImpact
    })
    await publishQuoteMessage({
      quoteData: {
        reference,
        boundaryGeojson,
        housingUnits: levy.units,
        impactRequestedAt
      },
      logger: request.logger,
      traceId
    })
  } catch (error) {
    logger.error(
      error,
      `Could not request the impact assessment again for ${reference}; the commitment certificate is saved`
    )
  }
}
