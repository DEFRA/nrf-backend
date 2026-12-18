/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.email Email address, matched regardless of case
 * @returns {Promise<boolean>}
 */
export const dbHasPrivateBetaUser = async ({ db, email }) => {
  const { rows } = await db.query(
    `SELECT 1
     FROM private_beta_users
     WHERE email = $1
     LIMIT 1`,
    [email]
  )
  return rows.length > 0
}
