import { config } from '../../config.js'
import { isCommittedQuoteDeletionBlocked } from './is-committed-quote-deletion-blocked.js'

const blockSetting = 'quoteDelete.blockCommittedQuotes'
const environmentSetting = 'cdpEnvironment'

describe('isCommittedQuoteDeletionBlocked', () => {
  const original = {
    block: config.get(blockSetting),
    environment: config.get(environmentSetting)
  }

  afterEach(() => {
    config.set(blockSetting, original.block)
    config.set(environmentSetting, original.environment)
  })

  it.each([
    { block: false, environment: 'prod', expected: true },
    { block: true, environment: 'prod', expected: true },
    { block: true, environment: 'test', expected: true },
    { block: true, environment: 'local', expected: true },
    { block: false, environment: 'test', expected: false },
    { block: false, environment: 'local', expected: false }
  ])(
    'returns $expected with the switch $block in the $environment environment',
    ({ block, environment, expected }) => {
      config.set(blockSetting, block)
      config.set(environmentSetting, environment)

      expect(isCommittedQuoteDeletionBlocked()).toBe(expected)
    }
  )
})
