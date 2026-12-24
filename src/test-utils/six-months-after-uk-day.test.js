import { EXPIRY_CASES } from './fixtures/expiry-dates.js'
import { sixMonthsAfterUkDay } from './six-months-after-uk-day.js'

describe('sixMonthsAfterUkDay', () => {
  it.each(EXPIRY_CASES)('gives %s as %s (%s)', (instant, expected) => {
    expect(sixMonthsAfterUkDay(instant)).toBe(expected)
  })
})
