/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @param {number} params.edpId
 * @returns {Promise<number | null>} the quote's housing units, or null when it has no commitment certificate or is in another EDP
 */
export const dbGetCommittedQuoteUnits = async ({ db, reference, edpId }) => {
  const { rows } = await db.query(
    `SELECT COALESCE(q.residential_building_count, 0) AS housing_units
       FROM quotes q
      WHERE q.reference = $1
        AND q.commitment_certificate_created_at IS NOT NULL
        AND EXISTS (SELECT 1 FROM quote_levy_history r WHERE r.quote_id = q.id AND r.edp_id = $2)`,
    [reference, edpId]
  )
  return rows[0]?.housing_units ?? null
}
