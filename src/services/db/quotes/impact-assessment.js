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
 * Applies an impact assessment callback to the quote, unless a later request
 * has overtaken it: a callback whose echoed request time is earlier than the
 * quote's impact_requested_at changes nothing. Otherwise the quote's impact
 * assessment is replaced and impact_assessed_request_at records the request
 * it answers. A callback with no echoed time, from an impact assessor that
 * predates it, is taken to answer the latest request. The caller holds the
 * quote's lock.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db a client holding the quote's lock
 * @param {number} params.quoteId
 * @param {import('../quote_edp_impacts/queries.js').EdpImpactAssessment[]} params.edps
 * @param {Date} [params.impactRequestedAt] the request time the impact assessor echoed
 * @returns {Promise<boolean>} false when the callback was stale and ignored
 */
export const dbApplyImpactAssessment = async ({
  db,
  quoteId,
  edps,
  impactRequestedAt
}) => {
  const { rows } = await db.query(
    `SELECT $2::timestamptz < impact_requested_at AS stale
       FROM quotes
      WHERE id = $1`,
    [quoteId, impactRequestedAt ?? null]
  )
  if (rows[0]?.stale) {
    return false
  }

  await dbReplaceImpactAssessment({ db, quoteId, edps })
  await db.query(
    `UPDATE quotes
        SET impact_assessed_request_at = COALESCE($2::timestamptz, impact_requested_at)
      WHERE id = $1`,
    [quoteId, impactRequestedAt ?? null]
  )
  return true
}
