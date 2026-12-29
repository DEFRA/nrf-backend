import { COMMITTED_DEVELOPMENTS_SQL } from './committed-developments-sql.js'

/**
 * The housing units held by every commitment certificate for a quote whose
 * current levy is in the EDP. Each development counts once, at the most units
 * on any of its certificates, so a 1000-unit certificate amended to 1200 units
 * and then to 1300 holds 1300 units in total.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.edpId
 * @returns {Promise<number>}
 */
export const dbGetCapacityHeld = async ({ db, edpId }) => {
  const { rows } = await db.query(
    `${COMMITTED_DEVELOPMENTS_SQL}
     SELECT COALESCE(SUM(held.units), 0)::int AS capacity_held
       FROM (SELECT MAX(units) AS units FROM certificate GROUP BY development_reference) held`,
    [edpId]
  )
  return rows[0].capacity_held
}
