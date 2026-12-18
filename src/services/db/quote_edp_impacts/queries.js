/**
 * @typedef {object} NutrientAmount
 * @property {number} amount
 * @property {string} unit
 * @property {{ min: number, max: number }} band
 */

/**
 * The nutrient impact the impact assessor calculated for an EDP.
 * @typedef {object} EdpImpact
 * @property {NutrientAmount} nitrogenTotal
 * @property {NutrientAmount} phosphorusTotal
 */

/**
 * @typedef {object} EdpCatchment
 * @property {string} label
 * @property {string | null} catchmentId
 * @property {number} catchmentOverlapPercentage 0-100
 */

/**
 * One EDP's impact assessment as the impact assessor's callback sends it.
 * @typedef {object} EdpImpactAssessment
 * @property {number} edpId
 * @property {string} edpName
 * @property {EdpImpact} impact
 * @property {EdpCatchment[]} [catchments]
 * @property {Record<string, unknown>} [fullOutput] the impact assessor's full assessment output
 */

/**
 * Replaces the quote's impact assessment with the EDPs of a new assessment:
 * each EDP returned is upserted, and any EDP it no longer returns is deleted.
 * Run inside the caller's transaction so the two statements land together.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db a client inside the caller's transaction
 * @param {number} params.quoteId
 * @param {EdpImpactAssessment[]} params.edps
 * @returns {Promise<void>}
 */
export const dbReplaceImpactAssessment = async ({ db, quoteId, edps }) => {
  await db.query(
    `DELETE FROM quote_edp_impacts
      WHERE quote_id = $1 AND NOT (edp_id = ANY($2::int[]))`,
    [quoteId, edps.map(({ edpId }) => edpId)]
  )
  for (const edp of edps) {
    await upsertEdpImpact({ db, quoteId, edp })
  }
}

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.quoteId
 * @param {EdpImpactAssessment} params.edp
 * @returns {Promise<void>}
 */
const upsertEdpImpact = ({ db, quoteId, edp }) =>
  db.query(
    `INSERT INTO quote_edp_impacts (quote_id, edp_id, edp_name, impact, catchments, full_output, assessed_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (quote_id, edp_id) DO UPDATE
        SET edp_name = EXCLUDED.edp_name,
            impact = EXCLUDED.impact,
            catchments = EXCLUDED.catchments,
            full_output = EXCLUDED.full_output,
            assessed_at = EXCLUDED.assessed_at`,
    [
      quoteId,
      edp.edpId,
      edp.edpName,
      JSON.stringify(edp.impact),
      edp.catchments ? JSON.stringify(edp.catchments) : null,
      edp.fullOutput ? JSON.stringify(edp.fullOutput) : null
    ]
  )
