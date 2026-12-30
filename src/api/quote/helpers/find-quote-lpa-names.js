import { createLogger } from '../../../common/helpers/logging/logger.js'
import { dbGetQuoteBoundary } from '../../../services/db/quotes/get-quote-boundary.js'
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
 * Looks up the names of the LPAs the quote's saved boundary overlaps. Never
 * throws: a boundary that cannot be read is logged and gives null.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @returns {Promise<string[] | null>} the names, or null when they are not known or there is no such quote
 */
export const findSavedBoundaryLpaNames = async ({ db, reference }) => {
  try {
    const boundary = await dbGetQuoteBoundary({ db, reference })
    return boundary && (await findQuoteLpaNames({ boundary, reference }))
  } catch (error) {
    logger.error(
      error,
      `Could not read the boundary of ${reference} to look up its LPAs`
    )
    return null
  }
}

/**
 * The LPAs to save with a commitment certificate, looked up each time one is
 * created because LPA boundaries may have changed since the quote was. They
 * are those of the boundary saved in request to use, if any, otherwise of the
 * quote's saved boundary. Never throws.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @param {import('../../../services/db/quotes/request-to-use-boundary.js').RequestToUseBoundary} [params.newBoundary] - absent when the user saved no new boundary
 * @returns {Promise<string[] | null>} the names, or null when they are not known
 */
export const findCertificateLpaNames = ({ db, reference, newBoundary }) =>
  newBoundary
    ? findQuoteLpaNames({
        boundary: newBoundary.boundaryGeojson.boundaryGeometryOriginal,
        reference
      })
    : findSavedBoundaryLpaNames({ db, reference })
