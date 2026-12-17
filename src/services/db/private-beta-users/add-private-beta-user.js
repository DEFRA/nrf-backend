import { createLogger } from '../../../common/helpers/logging/logger.js'
import { PRIVATE_BETA_USER_COLUMNS } from './columns.js'

const logger = createLogger()

/**
 * Adds a user, unless their email address is already on the list. The address
 * is unique regardless of case, so two concurrent adds cannot both insert.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {import('./columns.js').NewPrivateBetaUser} params.user
 * @returns {Promise<import('./columns.js').PrivateBetaUser | undefined>} the new row, or undefined when the email address is already on the list
 */
export const dbAddPrivateBetaUser = async ({ db, user }) => {
  const { email, requestor, jiraTicket, createdByEmail, createdByName } = user
  const { rows } = await db.query(
    `INSERT INTO private_beta_users
       (email, requestor, jira_ticket, created_by_email, created_by_name)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO NOTHING
     RETURNING ${PRIVATE_BETA_USER_COLUMNS}`,
    [email, requestor, jiraTicket, createdByEmail, createdByName]
  )

  if (rows[0]) {
    logger.info(
      { event: { action: 'private-beta-user-added' } },
      `Private beta user ${rows[0].id} added`
    )
  }
  return rows[0]
}
