import { PRIVATE_BETA_USER_COLUMNS } from './columns.js'

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @returns {Promise<import('./columns.js').PrivateBetaUser[]>} newest first
 */
export const dbListPrivateBetaUsers = async ({ db }) => {
  const { rows } = await db.query(
    `SELECT ${PRIVATE_BETA_USER_COLUMNS}
     FROM private_beta_users
     ORDER BY created_at DESC, id DESC`
  )
  return rows
}
