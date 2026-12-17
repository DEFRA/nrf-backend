/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @returns {Promise<number | null>} the quote's housing units, or null when it has no commitment certificate
 */
export const dbGetCommittedQuoteUnits = async ({ db, reference }) => {
  const { rows } = await db.query(
    `SELECT COALESCE(residential_building_count, 0) AS housing_units
       FROM quotes
      WHERE reference = $1
        AND commitment_certificate_created_at IS NOT NULL`,
    [reference]
  )
  return rows[0]?.housing_units ?? null
}
