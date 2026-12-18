import { withTransaction } from '../with-transaction.js'

/**
 * Runs `work` in a transaction that holds a lock on the quote, so concurrent
 * callers for the same quote run one after another, and a callback older than
 * another being applied waits and then sees the newer request time.
 *
 * The lock is keyed on the quote id and released when the transaction ends.
 *
 * @template T
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Pool} params.db the connection pool
 * @param {number} params.quoteId
 * @param {(client: import('../../../common/helpers/postgres.js').Db) => Promise<T>} params.work
 * @returns {Promise<T>} what `work` returns
 */
export const withQuoteLock = ({ db, quoteId, work }) =>
  withTransaction({
    db,
    work: async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [quoteId])
      return work(client)
    }
  })
