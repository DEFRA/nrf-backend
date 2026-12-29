import { COMMITTED_DEVELOPMENTS_SQL } from './committed-developments-sql.js'

/**
 * The housing units already committed for the development a request amends.
 * @typedef {object} AmendedDevelopmentUnits
 * @property {number | null} originalUnits the units on the certificate the request names, or null when the request is not an amendment of one in the EDP
 * @property {number} committedUnits the most units on any certificate of that development, which is what it holds; 0 when there is none
 */

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string | null} [params.originalNrlReference] the certificate the request amends, if any
 * @param {number} params.edpId
 * @returns {Promise<AmendedDevelopmentUnits>}
 */
export const dbGetAmendedDevelopmentUnits = async ({
  db,
  originalNrlReference,
  edpId
}) => {
  if (!originalNrlReference) {
    return { originalUnits: null, committedUnits: 0 }
  }
  const { rows } = await db.query(
    `${COMMITTED_DEVELOPMENTS_SQL}
     SELECT named.units AS original_units,
            (SELECT MAX(c.units)
               FROM certificate c
              WHERE c.development_reference = named.development_reference) AS committed_units
       FROM certificate named
      WHERE named.reference = $2`,
    [edpId, originalNrlReference]
  )
  const [row] = rows
  return {
    originalUnits: row?.original_units ?? null,
    committedUnits: row?.committed_units ?? 0
  }
}
