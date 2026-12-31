/**
 * Records on the quote who completed request to use, and the organisation they
 * completed it for.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.quoteId
 * @param {string} params.userId the user who completed request to use
 * @param {string} [params.organisationDefraId] absent for an individual
 * @returns {Promise<void>}
 */
export const dbSaveRequestToUseUserOnQuote = async ({
  db,
  quoteId,
  userId,
  organisationDefraId
}) => {
  await db.query(
    `UPDATE quotes
        SET user_id = $2,
            organisation_defra_id = $3
      WHERE id = $1`,
    [quoteId, userId, organisationDefraId ?? null]
  )
}
