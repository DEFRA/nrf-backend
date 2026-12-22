import {
  dbApplyImpactAssessment,
  dbRecordImpactRequest
} from './impact-assessment.js'
import {
  testQuoteId,
  validEdpsPayload
} from '../../../test-utils/fixtures/quotePayloads.js'
import { LATER_IMPACT_REQUESTED_AT } from '../../../test-utils/fixtures/impact-requests.js'

const requestedAt = new Date(LATER_IMPACT_REQUESTED_AT)

describe('dbRecordImpactRequest', () => {
  it('should set the request time to the millisecond and return it', async () => {
    const db = {
      query: vi
        .fn()
        .mockResolvedValue({ rows: [{ impact_requested_at: requestedAt }] })
    }

    expect(await dbRecordImpactRequest({ db, quoteId: testQuoteId })).toBe(
      requestedAt
    )
    const [sql, params] = db.query.mock.calls[0]
    expect(sql).toContain("date_trunc('milliseconds', now())")
    expect(params).toEqual([testQuoteId])
  })
})

describe('dbApplyImpactAssessment', () => {
  /**
   * @param {boolean | null} stale what the staleness check returns
   * @returns {{ query: import('vitest').Mock }}
   */
  const dbReturningStale = (stale) => ({
    query: vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ stale }] })
      .mockResolvedValue({ rowCount: 1 })
  })

  it('should change nothing when a later request has overtaken the callback', async () => {
    const db = dbReturningStale(true)

    const applied = await dbApplyImpactAssessment({
      db,
      quoteId: testQuoteId,
      edps: validEdpsPayload.edps,
      impactRequestedAt: requestedAt
    })

    expect(applied).toBe(false)
    expect(db.query).toHaveBeenCalledTimes(1)
  })

  it('should replace the impact and record the request it answers', async () => {
    const db = dbReturningStale(false)

    const applied = await dbApplyImpactAssessment({
      db,
      quoteId: testQuoteId,
      edps: validEdpsPayload.edps,
      impactRequestedAt: requestedAt
    })

    expect(applied).toBe(true)
    const [sql, params] = db.query.mock.calls.at(-1)
    expect(sql).toContain('impact_assessed_request_at')
    expect(params).toEqual([testQuoteId, requestedAt])
  })

  it('should apply the callback for a quote with no request time recorded, as one created before the time was kept', async () => {
    const db = dbReturningStale(null)

    const applied = await dbApplyImpactAssessment({
      db,
      quoteId: testQuoteId,
      edps: validEdpsPayload.edps,
      impactRequestedAt: requestedAt
    })

    expect(applied).toBe(true)
    expect(db.query.mock.calls.at(-1)[1]).toEqual([testQuoteId, requestedAt])
  })
})
