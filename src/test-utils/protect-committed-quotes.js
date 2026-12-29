import { config } from '../config.js'
import { approvedEmailPatterns } from './fixtures/quoteDelete.js'

const blockSetting = 'quoteDelete.blockCommittedQuotes'
const patternsSetting = 'quoteDelete.eligibleEmailPatterns'

/**
 * Protects committed quotes, with the tests' approved internal addresses, for
 * the tests of the describe block it is called in, then restores the settings.
 */
export const protectCommittedQuotes = () => {
  const originalBlock = config.get(blockSetting)
  const originalPatterns = config.get(patternsSetting)

  beforeAll(() => {
    config.set(blockSetting, true)
    config.set(patternsSetting, approvedEmailPatterns)
  })

  afterAll(() => {
    config.set(blockSetting, originalBlock)
    config.set(patternsSetting, originalPatterns)
  })
}
