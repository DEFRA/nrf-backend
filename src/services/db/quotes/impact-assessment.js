import { dbReplaceImpactAssessment } from '../quote_edp_impacts/queries.js'

/**
 * Records that a new impact assessment has been requested for the quote, in
 * the caller's transaction. The time is cut to milliseconds so it survives the
 * round trip through a JavaScript Date and the impact assessor's echo
 * unchanged.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.quoteId
 * @returns {Promise<Date>} the quote's new impact_requested_at, sent in the SNS message
 */
export const dbRecordImpactRequest = async ({ db, quoteId }) => {
  const { rows } = await db.query(
    `UPDATE quotes
        SET impact_requested_at = date_trunc('milliseconds', now())
      WHERE id = $1
      RETURNING impact_requested_at`,
    [quoteId]
  )
  return rows[0].impact_requested_at
}

/**
 * Applies an impact assessment callback to the quote if it answers the quote's
 * latest request: a callback whose echoed request time is not exactly the
 * quote's impact_requested_at changes nothing. Otherwise the quote's impact
 * assessment is replaced and impact_assessed_request_at records the request
 * it answers. The caller holds the quote's lock.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db a client holding the quote's lock
 * @param {number} params.quoteId
 * @param {import('../quote_edp_impacts/queries.js').EdpImpactAssessment[]} params.edps
 * @param {Date} params.impactRequestedAt the request time the impact assessor echoed
 * @returns {Promise<boolean>} false when the callback did not answer the latest request and was ignored
 */
export const dbApplyImpactAssessment = async ({
  db,
  quoteId,
  edps,
  impactRequestedAt
}) => {
  const { rows } = await db.query(
    `SELECT impact_requested_at = $2 AS answers_latest_request
       FROM quotes
      WHERE id = $1`,
    [quoteId, impactRequestedAt]
  )
  if (!rows[0]?.answers_latest_request) {
    return false
  }

  await dbReplaceImpactAssessment({ db, quoteId, edps })
  await db.query(
    `UPDATE quotes
        SET impact_assessed_request_at = $2
      WHERE id = $1`,
    [quoteId, impactRequestedAt]
  )
  return true
}
