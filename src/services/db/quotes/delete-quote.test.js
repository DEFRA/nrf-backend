import { dbDeleteQuote } from './delete-quote.js'

const deleteSql =
  'DELETE FROM quotes WHERE id = $1 AND (NOT $2 OR commitment_certificate_created_at IS NULL)'

describe('dbDeleteQuote', () => {
  it('sends a delete that keeps a committed quote when refuseCommitted is true, and reports a row was removed', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

    const result = await dbDeleteQuote({ db, id: 42, refuseCommitted: true })

    const [sql, params] = db.query.mock.calls[0]
    expect(sql).toBe(deleteSql)
    expect(params).toEqual([42, true])
    expect(result).toBe(true)
  })

  it('sends a delete that keeps no committed quote when refuseCommitted is left out, and reports a row was removed', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

    const result = await dbDeleteQuote({ db, id: 42 })

    const [sql, params] = db.query.mock.calls[0]
    expect(sql).toBe(deleteSql)
    expect(params).toEqual([42, false])
    expect(result).toBe(true)
  })

  it('reports no row was removed when the statement matched none', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 0 }) }

    const result = await dbDeleteQuote({ db, id: 42, refuseCommitted: true })

    expect(result).toBe(false)
  })
})
