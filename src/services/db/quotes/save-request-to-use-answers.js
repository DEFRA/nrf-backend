/**
 * @typedef {object} RequestToUseAnswers
 * @property {string} developerFullName
 * @property {{ addressLine1: string, addressLine2?: string, townOrCity: string, county?: string, postcode: string }} address
 * @property {{ isAmendment: boolean, isOriginalNrl?: boolean, originalNrlReference?: string }} amendment
 * @property {{ planningType: string }} quote
 */

/**
 * Records the request to use answers on the quote, and re-saves the planning
 * type, which the user may have changed.
 *
 * @param {object} params
 * @param {{ query: Function }} params.db
 * @param {number} params.quoteId
 * @param {RequestToUseAnswers} params.answers
 * @returns {Promise<void>}
 */
export const dbSaveRequestToUseAnswers = async ({ db, quoteId, answers }) => {
  const { address, amendment, quote } = answers

  await db.query(
    `UPDATE quotes
        SET developer_full_name = $2,
            address_line1 = $3,
            address_line2 = $4,
            town_or_city = $5,
            county = $6,
            postcode = $7,
            is_amendment = $8,
            is_original_nrl = $9,
            original_nrl_reference = $10,
            planning_type = $11
      WHERE id = $1`,
    [
      quoteId,
      answers.developerFullName,
      address.addressLine1,
      address.addressLine2 ?? '',
      address.townOrCity,
      address.county ?? '',
      address.postcode,
      amendment.isAmendment,
      amendment.isOriginalNrl ?? null,
      amendment.originalNrlReference ?? null,
      quote.planningType
    ]
  )
}
