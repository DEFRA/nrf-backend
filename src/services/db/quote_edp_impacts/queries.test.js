import { dbReplaceImpactAssessment } from './queries.js'
import {
  testQuoteId,
  validEdpsPayload
} from '../../../test-utils/fixtures/quotePayloads.js'

const [{ fullOutput: _, ...edp }] = validEdpsPayload.edps
const fullOutput = { total: { nitrogen_total_kg_yr: 80 } }

describe('dbReplaceImpactAssessment', () => {
  it('should delete the EDPs the assessment no longer returns, then upsert each it returns', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

    await dbReplaceImpactAssessment({
      db,
      quoteId: testQuoteId,
      edps: [{ ...edp, fullOutput }]
    })

    const [[deleteSql, deleteParams], [upsertSql, upsertParams]] =
      db.query.mock.calls
    expect(deleteSql).toContain('DELETE FROM quote_edp_impacts')
    expect(deleteParams).toEqual([testQuoteId, [edp.edpId]])
    expect(upsertSql).toContain('ON CONFLICT (quote_id, edp_id) DO UPDATE')
    expect(upsertParams).toEqual([
      testQuoteId,
      edp.edpId,
      edp.edpName,
      JSON.stringify(edp.impact),
      JSON.stringify(edp.catchments),
      JSON.stringify(fullOutput)
    ])
  })

  it('should save no catchments or full output when the callback has none', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }
    const { catchments, ...edpWithoutCatchments } = edp

    await dbReplaceImpactAssessment({
      db,
      quoteId: testQuoteId,
      edps: [edpWithoutCatchments]
    })

    expect(db.query.mock.calls[1][1].slice(4)).toEqual([null, null])
  })

  it('should delete every EDP when the assessment returns none', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

    await dbReplaceImpactAssessment({ db, quoteId: testQuoteId, edps: [] })

    expect(db.query).toHaveBeenCalledTimes(1)
    expect(db.query.mock.calls[0][1]).toEqual([testQuoteId, []])
  })
})
