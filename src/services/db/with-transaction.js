/**
 * Runs `work` in a transaction on a client from the pool: committed when it
 * resolves, rolled back when it throws.
 *
 * @template T
 * @param {object} params
 * @param {import('../../common/helpers/postgres.js').Pool} params.db the connection pool
 * @param {(client: import('../../common/helpers/postgres.js').Db) => Promise<T>} params.work
 * @returns {Promise<T>} what `work` returns
 */
export const withTransaction = async ({ db, work }) => {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
