import { getBoundaryLpaNames } from '../../../services/impact-assessor/impact-assessor.js'
import { boundaryGeojson } from '../../../test-utils/fixtures/boundaryGeojson.js'
import { commitmentCertificateEmailQuoteRow } from '../../../test-utils/fixtures/emails.js'
import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'
import { findQuoteLpaNames } from './find-quote-lpa-names.js'

vi.mock('../../../services/impact-assessor/impact-assessor.js')

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
}))
vi.mock('../../../common/helpers/logging/logger.js', () => ({
  createLogger: vi.fn(() => mockLogger)
}))

const { boundaryGeometryOriginal: boundary } = boundaryGeojson
const { reference: REFERENCE } = commitmentCertificateEmailQuoteRow

describe('findQuoteLpaNames', () => {
  it('returns the names the impact assessor finds for the boundary', async () => {
    vi.mocked(getBoundaryLpaNames).mockResolvedValue(QUOTE_LPA_NAMES)

    const lpaNames = await findQuoteLpaNames({ boundary })

    expect(getBoundaryLpaNames).toHaveBeenCalledWith(boundary)
    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
    expect(mockLogger.warn).not.toHaveBeenCalled()
  })

  it('returns null, and warns naming the quote, when no LPA overlaps the boundary', async () => {
    vi.mocked(getBoundaryLpaNames).mockResolvedValue([])

    const lpaNames = await findQuoteLpaNames({
      boundary,
      reference: REFERENCE
    })

    expect(lpaNames).toBeNull()
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { event: { action: 'quote-lpas-not-found' } },
      expect.stringContaining(REFERENCE)
    )
  })

  it('returns null without a warning when the lookup failed, which the service logged', async () => {
    vi.mocked(getBoundaryLpaNames).mockResolvedValue(null)

    expect(await findQuoteLpaNames({ boundary })).toBeNull()
    expect(mockLogger.warn).not.toHaveBeenCalled()
  })
})
