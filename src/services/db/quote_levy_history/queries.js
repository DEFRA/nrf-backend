/**
 * A levy calculation as the impact assessor's levy endpoint returns it, with
 * the EDP it priced.
 * @typedef {object} LevyCalculation
 * @property {number} edpId
 * @property {string} edpName the EDP's name when the levy was calculated
 * @property {Date | string} calculationDate when the levy was calculated
 * @property {number} provisionalAmount
 * @property {number} inflationAdjustedAmount
 * @property {number} originalBaseAmount
 * @property {number} baseChargePerUnit
 * @property {number} originalBaseChargePerUnit
 * @property {number} calculatorVersion
 * @property {number} units
 */

/**
 * Appends a levy calculation to the quote's levy history. Nothing is updated
 * in place: the latest row for a quote and EDP is the current calculation and
 * earlier rows are the history. A row is written even when the amounts are
 * unchanged.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.quoteId
 * @param {import('../../../common/constants/journey.js').Journey} params.journey which journey the calculation was made in
 * @param {LevyCalculation} params.levy
 * @returns {Promise<void>}
 */
export const dbSaveLevyCalculation = async ({ db, quoteId, journey, levy }) => {
  await db.query(
    `INSERT INTO quote_levy_history (quote_id, journey, edp_id, edp_name, levy_provisional_amount, levy_inflation_adjusted, levy_original_base_amount, levy_base_charge_per_unit, levy_original_base_charge_per_unit, levy_units, levy_model_version, levy_calculated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      quoteId,
      journey,
      levy.edpId,
      levy.edpName,
      levy.provisionalAmount,
      levy.inflationAdjustedAmount,
      levy.originalBaseAmount,
      levy.baseChargePerUnit,
      levy.originalBaseChargePerUnit,
      levy.units,
      levy.calculatorVersion,
      levy.calculationDate
    ]
  )
}
