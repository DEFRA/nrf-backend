import { vi } from 'vitest'

/**
 * A pooled client whose queries `answer` resolves, and the pool that hands it
 * out, for testing code that runs its queries in a transaction.
 * @param {(sql: string, params?: unknown[]) => Promise<unknown>} [answer] - the result of each query; by default no rows
 * @returns {{ client: { query: import('vitest').Mock, release: import('vitest').Mock }, db: { connect: import('vitest').Mock } }}
 */
export const fakePool = (answer = async () => ({ rows: [] })) => {
  const client = {
    query: vi.fn().mockImplementation(answer),
    release: vi.fn()
  }
  return { client, db: { connect: vi.fn().mockResolvedValue(client) } }
}

/**
 * The SQL of each query the client ran, in order, with its whitespace
 * collapsed.
 * @param {{ query: import('vitest').Mock }} client
 * @returns {string[]}
 */
export const statements = (client) =>
  client.query.mock.calls.map(([sql]) => sql.replace(/\s+/g, ' ').trim())
