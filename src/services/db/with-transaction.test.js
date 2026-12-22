import { withTransaction } from './with-transaction.js'
import { fakePool, statements } from '../../test-utils/fake-pool.js'

describe('withTransaction', () => {
  it('runs the work in a transaction and commits', async () => {
    const { client, db } = fakePool()
    const work = vi.fn().mockResolvedValue('done')

    expect(await withTransaction({ db, work })).toBe('done')
    expect(work).toHaveBeenCalledWith(client)
    expect(statements(client)).toEqual(['BEGIN', 'COMMIT'])
    expect(client.release).toHaveBeenCalled()
  })

  it('rolls back, releases the connection and rethrows when the work fails', async () => {
    const { client, db } = fakePool()
    const error = new Error('insert failed')

    await expect(
      withTransaction({ db, work: vi.fn().mockRejectedValue(error) })
    ).rejects.toThrow(error)

    expect(statements(client)).toEqual(['BEGIN', 'ROLLBACK'])
    expect(client.release).toHaveBeenCalled()
  })
})
