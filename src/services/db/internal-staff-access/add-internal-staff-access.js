import { createLogger } from '../../../common/helpers/logging/logger.js'
import { INTERNAL_STAFF_ACCESS_COLUMNS } from './columns.js'

const logger = createLogger()

/**
 * @typedef {object} NewInternalStaffAccess
 * @property {string} email Defra ID email of the person given access
 * @property {string} accessType
 * @property {string} createdByEmail
 * @property {string} createdByName
 */

/**
 * Adds a person, unless they already have this access. The email is unique
 * regardless of case, so two concurrent adds cannot both insert.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {NewInternalStaffAccess} params.access
 * @returns {Promise<import('./columns.js').InternalStaffAccess | undefined>} the new row, or undefined when the email already has this access
 */
export const dbAddInternalStaffAccess = async ({ db, access }) => {
  const { email, accessType, createdByEmail, createdByName } = access
  const { rows } = await db.query(
    `INSERT INTO internal_staff_access
       (staff_defra_id_email, access_type, created_by_email, created_by_name)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (access_type, staff_defra_id_email) DO NOTHING
     RETURNING ${INTERNAL_STAFF_ACCESS_COLUMNS}`,
    [email, accessType, createdByEmail, createdByName]
  )

  if (rows[0]) {
    logger.info(
      { event: { action: 'internal-staff-access-added' } },
      `Internal staff access ${rows[0].id} (${accessType}) added`
    )
  }
  return rows[0]
}
