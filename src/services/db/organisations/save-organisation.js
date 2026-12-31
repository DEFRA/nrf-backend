/**
 * @typedef {object} RequestToUseOrganisation
 * @property {string} defraId
 * @property {string} name
 * @property {'employee' | 'agent'} relationshipType
 */

/**
 * Creates the organisation, or renames it when its name has changed.
 * updated_at only moves when the name does.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {RequestToUseOrganisation} params.organisation
 * @returns {Promise<void>}
 */
export const dbSaveOrganisation = async ({ db, organisation }) => {
  await db.query(
    `INSERT INTO organisations (defra_id, name)
     VALUES ($1, $2)
     ON CONFLICT (defra_id) DO UPDATE
       SET name = EXCLUDED.name, updated_at = now()
       WHERE organisations.name IS DISTINCT FROM EXCLUDED.name`,
    [organisation.defraId, organisation.name]
  )
}

/**
 * Links the user to the organisation, or updates the relationship type of an
 * existing link.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.userId
 * @param {RequestToUseOrganisation} params.organisation
 * @returns {Promise<void>}
 */
export const dbSaveUserOrganisation = async ({ db, userId, organisation }) => {
  await db.query(
    `INSERT INTO user_organisations (user_id, organisation_defra_id, relationship_type)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, organisation_defra_id) DO UPDATE
       SET relationship_type = EXCLUDED.relationship_type`,
    [userId, organisation.defraId, organisation.relationshipType]
  )
}
