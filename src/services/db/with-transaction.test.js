import { withTransaction } from './with-transaction.js'

describe('withTransaction', () => {
  const setup = () => {
    const client = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn()
    }
    return { client, db: { connect: vi.fn().mockResolvedValue(client) } }
  }

  const statements = (client) => client.query.mock.calls.map(([sql]) => sql)

  it('runs the work in a transaction and commits', async () => {
    const { client, db } = setup()
    const work = vi.fn().mockResolvedValue('done')

    expect(await withTransaction({ db, work })).toBe('done')
    expect(work).toHaveBeenCalledWith(client)
    expect(statements(client)).toEqual(['BEGIN', 'COMMIT'])
    expect(client.release).toHaveBeenCalled()
  })

  it('rolls back, releases the connection and rethrows when the work fails', async () => {
    const { client, db } = setup()
    const error = new Error('insert failed')

    await expect(
      withTransaction({ db, work: vi.fn().mockRejectedValue(error) })
    ).rejects.toThrow(error)

    expect(statements(client)).toEqual(['BEGIN', 'ROLLBACK'])
    expect(client.release).toHaveBeenCalled()
  })
})
