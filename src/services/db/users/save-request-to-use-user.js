import Boom from '@hapi/boom'

import { createLogger } from '../../../common/helpers/logging/logger.js'

const logger = createLogger()

const USER_COLUMNS = 'id, defra_id, email, first_name, last_name'

/**
 * A users row, as USER_COLUMNS selects it.
 * @typedef {object} UserRow
 * @property {string} id
 * @property {string|null} defra_id
 * @property {string} email
 * @property {string|null} first_name
 * @property {string|null} last_name
 */

/**
 * @typedef {object} RequestToUseUser
 * @property {string} defraId
 * @property {string} email
 * @property {string} [firstName]
 * @property {string} [lastName]
 */

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.defraId
 * @returns {Promise<UserRow | undefined>} the locked users row
 */
const findByDefraId = async ({ db, defraId }) => {
  const { rows } = await db.query(
    `SELECT ${USER_COLUMNS} FROM users WHERE defra_id = $1 FOR UPDATE`,
    [defraId]
  )
  return rows[0]
}

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.email
 * @returns {Promise<UserRow | undefined>} the locked users row
 */
const findByEmail = async ({ db, email }) => {
  const { rows } = await db.query(
    `SELECT ${USER_COLUMNS} FROM users WHERE email = $1 FOR UPDATE`,
    [email]
  )
  return rows[0]
}

/**
 * @param {object} params
 * @param {UserRow} params.existing
 * @param {RequestToUseUser} params.user
 * @returns {boolean} whether the row already holds exactly these details
 */
const isUnchanged = ({ existing, user }) =>
  existing.defra_id === user.defraId &&
  existing.email.toLowerCase() === user.email.toLowerCase() &&
  existing.first_name === (user.firstName || null) &&
  existing.last_name === (user.lastName || null)

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {UserRow} params.existing - the users row to update
 * @param {RequestToUseUser} params.user
 * @returns {Promise<string>} the user's id
 */
const updateUser = async ({ db, existing, user }) => {
  if (isUnchanged({ existing, user })) {
    return existing.id
  }

  await db.query(
    `UPDATE users
        SET defra_id = $2, email = $3, first_name = $4, last_name = $5, updated_at = now()
      WHERE id = $1`,
    [
      existing.id,
      user.defraId,
      user.email,
      user.firstName || null,
      user.lastName || null
    ]
  )
  return existing.id
}

/**
 * Inserts the user unless a concurrent request has just inserted one with the
 * same email or Defra ID: ON CONFLICT DO NOTHING waits for that request to
 * finish, then inserts nothing, without aborting the caller's transaction as a
 * unique violation would.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {RequestToUseUser} params.user
 * @returns {Promise<string | undefined>} the new user's id, or undefined when a concurrent request got there first
 */
const insertUser = async ({ db, user }) => {
  const { rows } = await db.query(
    `INSERT INTO users (defra_id, email, first_name, last_name)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [user.defraId, user.email, user.firstName || null, user.lastName || null]
  )
  return rows[0]?.id
}

/**
 * Logs and throws a 500 for a user that cannot be saved without taking over
 * another Defra ID's row. The message names row ids only, never the email or
 * Defra ID.
 *
 * @param {string} message
 * @returns {never}
 */
const failOnConflict = (message) => {
  const error = Boom.internal(message)
  logger.error(error, 'Request to use user conflicts with an existing user')
  throw error
}

/**
 * Moves the quotes a quote journey user created onto the Defra ID user, then
 * deletes the quote journey user. The quotes keep the email they were created
 * with, because the Defra ID user is about to take it. A quote journey user
 * has never completed request to use, so no quote has it as its user_id.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.fromId - the quote journey user to remove
 * @param {string} params.intoId - the Defra ID user that replaces it
 * @returns {Promise<void>}
 */
const mergeUser = async ({ db, fromId, intoId }) => {
  await db.query(
    'UPDATE quotes SET quote_creator_user_id = $2 WHERE quote_creator_user_id = $1',
    [fromId, intoId]
  )
  await db.query('DELETE FROM users WHERE id = $1', [fromId])
}

/**
 * Saves a user already known by Defra ID. When their email has changed to one
 * held by a quote journey user (no Defra ID), that row is merged into this one
 * so the email can move; when another Defra ID holds it, nothing is saved.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {UserRow} params.existing - the users row found by Defra ID
 * @param {RequestToUseUser} params.user
 * @returns {Promise<string>} the user's id
 */
const saveKnownUser = async ({ db, existing, user }) => {
  const holder = await findByEmail({ db, email: user.email })
  if (holder && holder.id !== existing.id) {
    if (holder.defra_id) {
      failOnConflict(
        `User ${existing.id} cannot take the email of user ${holder.id}, which has a different Defra ID`
      )
    }
    await mergeUser({ db, fromId: holder.id, intoId: existing.id })
  }
  return updateUser({ db, existing, user })
}

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {RequestToUseUser} params.user
 * @returns {Promise<string | undefined>} the user's id, or undefined when a concurrent request inserted the user first
 */
const findOrCreateUser = async ({ db, user }) => {
  const byDefraId = await findByDefraId({ db, defraId: user.defraId })
  if (byDefraId) {
    return saveKnownUser({ db, existing: byDefraId, user })
  }

  const byEmail = await findByEmail({ db, email: user.email })
  if (!byEmail) {
    return insertUser({ db, user })
  }
  if (byEmail.defra_id && byEmail.defra_id !== user.defraId) {
    // One email belongs to one Defra ID account: the same person, new Defra ID
    logger.warn(
      { user: { id: byEmail.id } },
      `Request to use user took over row ${byEmail.id} of a different Defra ID with the same email`
    )
  }
  return updateUser({ db, existing: byEmail, user })
}

/**
 * Makes concurrent request to use transactions for the same Defra ID user run
 * one after another. Take it before the quote row is locked: a merge updates
 * the quote journey user's quotes, so a concurrent request for one of those
 * quotes that waits for this user's row would deadlock.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db a client inside the caller's transaction
 * @param {string} params.defraId
 * @returns {Promise<void>}
 */
export const dbLockRequestToUseUser = async ({ db, defraId }) => {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtext('request-to-use-user'), hashtext($1))",
    [defraId]
  )
}

/**
 * Finds or creates the user who completed request to use, from their Defra ID
 * profile. A user is found by Defra ID, so their email follows any change they
 * make in Defra ID. Otherwise the row the quote journey created for the email
 * is claimed, which gives it its Defra ID; a row with that email that already
 * has a different Defra ID is also taken over, because one email belongs to one
 * Defra ID account, so the row follows its owner to a new Defra ID. When a concurrent request inserts the same new user first, the lookup
 * runs once more and finds that row.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db a client inside the caller's transaction
 * @param {RequestToUseUser} params.user
 * @returns {Promise<string>} the user's id
 */
export const dbSaveRequestToUseUser = async ({ db, user }) => {
  const userId =
    (await findOrCreateUser({ db, user })) ??
    (await findOrCreateUser({ db, user }))
  if (!userId) {
    throw Boom.internal('The request to use user could not be saved')
  }
  return userId
}
