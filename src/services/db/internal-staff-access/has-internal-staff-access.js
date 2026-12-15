/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.accessType
 * @param {string} params.email Defra ID email, matched regardless of case
 * @returns {Promise<boolean>}
 */
export const dbHasInternalStaffAccess = async ({ db, accessType, email }) => {
  const { rows } = await db.query(
    `SELECT 1
     FROM internal_staff_access
     WHERE access_type = $1 AND staff_defra_id_email = $2
     LIMIT 1`,
    [accessType, email]
  )
  return rows.length > 0
}
