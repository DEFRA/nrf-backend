/**
 * Hard-deletes a quote. Joined rows in quote_levy_history, quote_edp_impacts,
 * quote_access_tokens and quote_email_notifications are removed by their
 * ON DELETE CASCADE foreign keys.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.id - quote id
 * @param {boolean} [params.refuseCommitted=false] - leave a quote that has a commitment certificate in place
 * @returns {Promise<boolean>} whether a quote was deleted
 */
export const dbDeleteQuote = async ({ db, id, refuseCommitted = false }) => {
  const { rowCount } = await db.query(
    'DELETE FROM quotes WHERE id = $1 AND (NOT $2 OR commitment_certificate_created_at IS NULL)',
    [id, refuseCommitted]
  )

  return rowCount === 1
}
