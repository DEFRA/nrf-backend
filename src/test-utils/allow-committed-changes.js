import { withTransaction } from '../services/db/with-transaction.js'

/**
 * Switches off, until the client's current transaction ends, the database
 * triggers that refuse changes to a committed quote, as a migration does.
 *
 * @param {import('../common/helpers/postgres.js').Db} client - inside a transaction
 * @returns {Promise<void>}
 */
export const allowCommittedChanges = async (client) => {
  await client.query(
    "SELECT set_config('nrf.allow_committed_changes', 'on', true)"
  )
}

/**
 * Runs one statement that the database refuses for a committed quote, so a
 * test can put the quote in a state the service cannot.
 *
 * @param {object} params
 * @param {import('../common/helpers/postgres.js').Pool} params.db - the connection pool
 * @param {string} params.sql
 * @param {unknown[]} params.values
 * @returns {Promise<void>}
 */
export const changeCommittedQuote = ({ db, sql, values }) =>
  withTransaction({
    db,
    work: async (client) => {
      await allowCommittedChanges(client)
      await client.query(sql, values)
    }
  })
