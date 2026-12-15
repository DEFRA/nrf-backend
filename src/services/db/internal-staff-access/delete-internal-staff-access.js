import { createLogger } from '../../../common/helpers/logging/logger.js'
import { INTERNAL_STAFF_ACCESS_COLUMNS } from './columns.js'

const logger = createLogger()

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.id
 * @returns {Promise<import('./columns.js').InternalStaffAccess | undefined>} the removed row, or undefined when there is none with this id
 */
export const dbDeleteInternalStaffAccess = async ({ db, id }) => {
  const { rows } = await db.query(
    `DELETE FROM internal_staff_access
     WHERE id = $1
     RETURNING ${INTERNAL_STAFF_ACCESS_COLUMNS}`,
    [id]
  )

  if (rows[0]) {
    logger.info(
      { event: { action: 'internal-staff-access-removed' } },
      `Internal staff access ${id} (${rows[0].accessType}) removed`
    )
  }
  return rows[0]
}
