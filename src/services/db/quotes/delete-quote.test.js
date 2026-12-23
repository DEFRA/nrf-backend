import { dbDeleteQuote } from './delete-quote.js'

describe('dbDeleteQuote', () => {
  it.each([
    { refuseCommitted: true, bound: true },
    { refuseCommitted: undefined, bound: false }
  ])(
    'sends a delete that keeps a committed quote only when refuseCommitted is $bound, and reports a row was removed',
    async ({ refuseCommitted, bound }) => {
      const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

      const result = await dbDeleteQuote({ db, id: 42, refuseCommitted })

      const [sql, params] = db.query.mock.calls[0]
      expect(sql).toBe(
        'DELETE FROM quotes WHERE id = $1 AND (NOT $2 OR commitment_certificate_created_at IS NULL)'
      )
      expect(params).toEqual([42, bound])
      expect(result).toBe(true)
    }
  )

  it('reports no row was removed when the statement matched none', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 0 }) }

    const result = await dbDeleteQuote({ db, id: 42, refuseCommitted: true })

    expect(result).toBe(false)
  })
})
