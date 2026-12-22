import { dbSaveLevyCalculation } from './queries.js'
import {
  commitmentLevy,
  testQuoteId
} from '../../../test-utils/fixtures/quotePayloads.js'

describe('dbSaveLevyCalculation', () => {
  it('should append one row holding the levy and the EDP it priced', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

    await dbSaveLevyCalculation({
      db,
      quoteId: testQuoteId,
      journey: 'request_to_use',
      levy: commitmentLevy
    })

    const [sql, params] = db.query.mock.calls[0]
    expect(sql).toContain('INSERT INTO quote_levy_history')
    expect(sql).not.toContain('SELECT')
    expect(params).toEqual([
      testQuoteId,
      'request_to_use',
      commitmentLevy.edpId,
      commitmentLevy.edpName,
      commitmentLevy.provisionalAmount,
      commitmentLevy.inflationAdjustedAmount,
      commitmentLevy.originalBaseAmount,
      commitmentLevy.baseChargePerUnit,
      commitmentLevy.originalBaseChargePerUnit,
      commitmentLevy.units,
      commitmentLevy.calculatorVersion,
      commitmentLevy.calculationDate
    ])
  })
})
