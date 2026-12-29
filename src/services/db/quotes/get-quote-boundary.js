/**
 * The quote's saved boundary as GeoJSON in the CRS it was saved in, which its
 * `crs` member names, to 9 decimal places.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.quoteId
 * @returns {Promise<import('../../impact-assessor/impact-assessor.js').GeoJson | null>} null when the quote does not exist
 */
export const dbGetQuoteBoundary = async ({ db, quoteId }) => {
  const { rows } = await db.query(
    'SELECT ST_AsGeoJSON(boundary_geodata, 9, 2) AS boundary FROM quotes WHERE id = $1',
    [quoteId]
  )
  return rows[0] ? JSON.parse(rows[0].boundary) : null
}
