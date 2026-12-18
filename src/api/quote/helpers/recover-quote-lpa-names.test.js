import { audit } from '@defra/cdp-auditing'

import { dbGetQuoteBoundary } from '../../../services/db/quotes/get-quote-boundary.js'
import { dbSaveQuoteLpas } from '../../../services/db/quotes/save-quote-lpas.js'
import { boundaryGeojson } from '../../../test-utils/fixtures/boundaryGeojson.js'
import { commitmentCertificateEmailQuoteRow } from '../../../test-utils/fixtures/emails.js'
import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'
import { findQuoteLpaNames } from './find-quote-lpa-names.js'
import { recoverQuoteLpaNames } from './recover-quote-lpa-names.js'

vi.mock('../../../services/db/quotes/get-quote-boundary.js')
vi.mock('../../../services/db/quotes/save-quote-lpas.js')
vi.mock('./find-quote-lpa-names.js')

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
}))
vi.mock('../../../common/helpers/logging/logger.js', () => ({
  createLogger: vi.fn(() => mockLogger)
}))

const { id, reference } = commitmentCertificateEmailQuoteRow
const { boundaryGeometryOriginal: boundary } = boundaryGeojson
const quoteWithoutLpas = { id, reference, lpaNames: [] }
const db = { query: vi.fn() }

describe('recoverQuoteLpaNames', () => {
  beforeEach(() => {
    vi.mocked(dbGetQuoteBoundary).mockResolvedValue(boundary)
    vi.mocked(findQuoteLpaNames).mockResolvedValue(QUOTE_LPA_NAMES)
    vi.mocked(dbSaveQuoteLpas).mockResolvedValue(true)
  })

  const recover = (quote = quoteWithoutLpas) =>
    recoverQuoteLpaNames({ db, quote })

  it('returns the saved names without looking them up when the quote has some', async () => {
    const lpaNames = await recover({
      ...quoteWithoutLpas,
      lpaNames: QUOTE_LPA_NAMES
    })

    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
    expect(dbGetQuoteBoundary).not.toHaveBeenCalled()
  })

  it('looks the names up from the saved boundary, saves them and returns them', async () => {
    const lpaNames = await recover()

    expect(dbGetQuoteBoundary).toHaveBeenCalledWith({ db, quoteId: id })
    expect(findQuoteLpaNames).toHaveBeenCalledWith({ boundary, reference })
    expect(dbSaveQuoteLpas).toHaveBeenCalledWith({
      db,
      quoteId: id,
      lpaNames: QUOTE_LPA_NAMES
    })
    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
  })

  it('does not audit names it did not save', async () => {
    vi.mocked(dbSaveQuoteLpas).mockResolvedValue(false)

    expect(await recover()).toEqual(QUOTE_LPA_NAMES)
    expect(audit).not.toHaveBeenCalled()
  })

  it('returns no names when the quote is no longer there', async () => {
    vi.mocked(dbGetQuoteBoundary).mockResolvedValue(null)

    expect(await recover()).toEqual([])
    expect(findQuoteLpaNames).not.toHaveBeenCalled()
  })

  it('logs and returns no names when the boundary cannot be read', async () => {
    vi.mocked(dbGetQuoteBoundary).mockRejectedValue(
      new Error('Connection terminated')
    )

    expect(await recover()).toEqual([])
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining(reference)
    )
  })

  it('logs and still returns the names when they cannot be saved', async () => {
    vi.mocked(dbSaveQuoteLpas).mockRejectedValue(
      new Error('Connection terminated')
    )

    expect(await recover()).toEqual(QUOTE_LPA_NAMES)
    expect(audit).not.toHaveBeenCalled()
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining(reference)
    )
  })
})
