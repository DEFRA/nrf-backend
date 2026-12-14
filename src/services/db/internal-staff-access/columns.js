export const INTERNAL_STAFF_ACCESS_COLUMNS = `id,
  staff_defra_id_email AS "email",
  access_type AS "accessType",
  created_by_email AS "createdByEmail",
  created_by_name AS "createdByName",
  created_at AS "createdAt"`

/**
 * @typedef {object} InternalStaffAccess
 * @property {number} id
 * @property {string} email Defra ID email of the person with access
 * @property {string} accessType
 * @property {string} createdByEmail Entra ID email of the admin who added them
 * @property {string} createdByName Entra ID name of the admin who added them
 * @property {Date} createdAt
 */
