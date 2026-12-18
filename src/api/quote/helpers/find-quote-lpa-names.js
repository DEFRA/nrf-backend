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
