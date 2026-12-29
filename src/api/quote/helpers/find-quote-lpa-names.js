import { createLogger } from '../../../common/helpers/logging/logger.js'
import { getBoundaryLpaNames } from '../../../services/impact-assessor/impact-assessor.js'

const logger = createLogger()

/**
 * Looks up the names of the LPAs a quote's boundary overlaps. Never throws.
 *
 * A failed lookup is logged by the impact assessor service. A lookup that
 * finds no LPA is logged here: the LPAs cover the whole EDP area, so it
 * points at the LPA data.
 *
 * @param {object} params
 * @param {import('../../../services/impact-assessor/impact-assessor.js').GeoJson} params.boundary - in its original CRS
 * @param {string} [params.reference] - the quote's reference, for the log; absent before the quote is saved
 * @returns {Promise<string[] | null>} the names, or null when they are not known
 */
export const findQuoteLpaNames = async ({ boundary, reference }) => {
  const lpaNames = await getBoundaryLpaNames(boundary)
  if (lpaNames?.length === 0) {
    logger.warn(
      { event: { action: 'quote-lpas-not-found' } },
      `No LPA overlaps the boundary of ${reference ?? 'a new quote'}; its LPAs are not recorded`
    )
  }
  return lpaNames?.length ? lpaNames : null
}

/**
 * The LPAs of a boundary saved in request to use, looked up before the
 * certificate is saved so they can be saved with it.
 *
 * @param {object} params
 * @param {import('../../../services/db/quotes/request-to-use-boundary.js').RequestToUseBoundary} [params.boundary] - absent when the user saved no new boundary
 * @param {string} params.reference
 * @returns {Promise<string[] | null>} null without a new boundary, or when the names are not known
 */
export const findNewBoundaryLpaNames = async ({ boundary, reference }) =>
  boundary
    ? findQuoteLpaNames({
        boundary: boundary.boundaryGeojson.boundaryGeometryOriginal,
        reference
      })
    : null
