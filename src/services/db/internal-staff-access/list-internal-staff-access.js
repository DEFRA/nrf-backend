import { INTERNAL_STAFF_ACCESS_COLUMNS } from './columns.js'

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.accessType
 * @returns {Promise<import('./columns.js').InternalStaffAccess[]>} newest first
 */
export const dbListInternalStaffAccess = async ({ db, accessType }) => {
  const { rows } = await db.query(
    `SELECT ${INTERNAL_STAFF_ACCESS_COLUMNS}
     FROM internal_staff_access
     WHERE access_type = $1
     ORDER BY created_at DESC, id DESC`,
    [accessType]
  )
  return rows
}
