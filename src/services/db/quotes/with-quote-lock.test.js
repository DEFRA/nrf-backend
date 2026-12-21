import { withQuoteLock } from './with-quote-lock.js'
import { fakePool, statements } from '../../../test-utils/fake-pool.js'
import { testQuoteId } from '../../../test-utils/fixtures/quotePayloads.js'

const QUOTE_LOCK = 'SELECT pg_advisory_xact_lock($1)'

describe('withQuoteLock', () => {
  it('locks the quote, runs the work and commits', async () => {
    const { client, db } = fakePool()
    const work = vi.fn().mockResolvedValue('done')

    const result = await withQuoteLock({ db, quoteId: testQuoteId, work })

    expect(result).toBe('done')
    expect(work).toHaveBeenCalledWith(client)
    expect(statements(client)).toEqual(['BEGIN', QUOTE_LOCK, 'COMMIT'])
    expect(client.query).toHaveBeenNthCalledWith(2, QUOTE_LOCK, [testQuoteId])
    expect(client.release).toHaveBeenCalled()
  })

  it('rolls back, releases the connection and rethrows when the work fails', async () => {
    const { client, db } = fakePool()
    const error = new Error('insert failed')

    await expect(
      withQuoteLock({
        db,
        quoteId: testQuoteId,
        work: vi.fn().mockRejectedValue(error)
      })
    ).rejects.toThrow(error)

    expect(statements(client)).toEqual(['BEGIN', QUOTE_LOCK, 'ROLLBACK'])
    expect(client.release).toHaveBeenCalled()
  })
})
