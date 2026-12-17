import { createLogger } from '../../../common/helpers/logging/logger.js'
import { PRIVATE_BETA_USER_COLUMNS } from './columns.js'

const logger = createLogger()

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.id
 * @returns {Promise<import('./columns.js').PrivateBetaUser | undefined>} the removed row, or undefined when there is none with this id
 */
export const dbDeletePrivateBetaUser = async ({ db, id }) => {
  const { rows } = await db.query(
    `DELETE FROM private_beta_users
     WHERE id = $1
     RETURNING ${PRIVATE_BETA_USER_COLUMNS}`,
    [id]
  )

  if (rows[0]) {
    logger.info(
      { event: { action: 'private-beta-user-removed' } },
      `Private beta user ${id} removed`
    )
  }
  return rows[0]
}
