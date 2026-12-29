import { audit } from '@defra/cdp-auditing'

import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'
import { testReference } from '../../../test-utils/fixtures/quotePayloads.js'
import { mockLogger } from '../../../test-utils/mock-logger.js'
import { auditQuoteLpaNames } from './audit-quote-lpa-names.js'

vi.mock('@defra/cdp-auditing')

vi.mock('../../../common/helpers/logging/logger.js', async () =>
  (await import('../../../test-utils/mock-logger.js')).mockLoggerModule()
)

const params = {
  reference: testReference,
  lpaNames: QUOTE_LPA_NAMES,
  internal: true
}

describe('auditQuoteLpaNames', () => {
  it('should record the reference and the names, flagged as the quote is', () => {
    auditQuoteLpaNames(params)

    expect(audit).toHaveBeenCalledExactlyOnceWith({
      event: { category: 'quote', action: 'update-quote' },
      context: {
        internal: true,
        quote: { reference: testReference, lpaNames: QUOTE_LPA_NAMES }
      }
    })
  })

  it('should log a failure to audit without throwing', () => {
    vi.mocked(audit).mockImplementationOnce(() => {
      throw new Error('audit unavailable')
    })

    expect(() => auditQuoteLpaNames(params)).not.toThrow()
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining(testReference)
    )
  })
})
