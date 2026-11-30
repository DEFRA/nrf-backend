import { sumEdpLevyAmount } from './sum-edp-levy-amount.js'

describe('sumEdpLevyAmount', () => {
  it('sums the named amount across every EDP, reading numbers and NUMERIC strings', () => {
    const edps = [
      { levyGbp: { baseAmount: 1000.5, amountInflationAdjusted: 9 } },
      { levyGbp: { baseAmount: '250.25', amountInflationAdjusted: 9 } }
    ]

    expect(sumEdpLevyAmount({ edps, amount: 'baseAmount' })).toBe(1250.75)
  })

  it('returns 0 when there are no EDPs', () => {
    expect(sumEdpLevyAmount({ edps: [], amount: 'baseAmount' })).toBe(0)
  })
})
