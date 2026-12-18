/**
 * The housing units held by every commitment certificate for a quote in the
 * EDP. An amendment of a committed quote whose permission relied on the levy
 * holds only the units it adds to that original, so a 1000-unit certificate
 * amended to 1200 units holds 1200 units in total, not 2200. The original
 * counts only when it is in the same EDP.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.edpId
 * @returns {Promise<number>}
 */
export const dbGetCapacityHeld = async ({ db, edpId }) => {
  const { rows } = await db.query(
    `SELECT COALESCE(SUM(
              CASE WHEN q.is_amendment AND q.is_original_nrl AND original.id IS NOT NULL
                   THEN GREATEST(COALESCE(q.residential_building_count, 0) - COALESCE(original.residential_building_count, 0), 0)
                   ELSE COALESCE(q.residential_building_count, 0)
              END
            ), 0)::int AS capacity_held
       FROM quotes q
       LEFT JOIN quotes original
              ON original.reference = q.original_nrl_reference
             AND original.commitment_certificate_created_at IS NOT NULL
             AND original.id <> q.id
             AND EXISTS (SELECT 1 FROM quote_levy_history r WHERE r.quote_id = original.id AND r.edp_id = $1)
      WHERE q.commitment_certificate_created_at IS NOT NULL
        AND EXISTS (SELECT 1 FROM quote_levy_history r WHERE r.quote_id = q.id AND r.edp_id = $1)`,
    [edpId]
  )
  return rows[0].capacity_held
}
