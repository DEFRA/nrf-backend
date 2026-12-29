import { config } from '../../config.js'
import {
  approvedEmailAddress,
  approvedEmailPatterns,
  customerEmailAddress
} from '../../test-utils/fixtures/quoteDelete.js'
import { isCommittedQuoteProtected } from './is-committed-quote-protected.js'

const blockSetting = 'quoteDelete.blockCommittedQuotes'
const patternsSetting = 'quoteDelete.eligibleEmailPatterns'

describe('isCommittedQuoteProtected', () => {
  const original = {
    block: config.get(blockSetting),
    patterns: config.get(patternsSetting)
  }

  afterEach(() => {
    config.set(blockSetting, original.block)
    config.set(patternsSetting, original.patterns)
  })

  it.each([
    { block: true, address: customerEmailAddress, expected: true },
    { block: true, address: approvedEmailAddress, expected: false },
    { block: false, address: customerEmailAddress, expected: false },
    { block: false, address: approvedEmailAddress, expected: false }
  ])(
    'returns $expected with the switch $block for a quote created by $address',
    ({ block, address, expected }) => {
      config.set(blockSetting, block)
      config.set(patternsSetting, approvedEmailPatterns)

      const quote = { email: { address }, user: null }

      expect(isCommittedQuoteProtected({ quote })).toBe(expected)
    }
  )
})
