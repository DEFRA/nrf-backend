import { audit } from '@defra/cdp-auditing'

import { boundaryGeojson } from '../../../test-utils/fixtures/boundaryGeojson.js'
import { commitmentCertificateEmailQuoteRow } from '../../../test-utils/fixtures/emails.js'
import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'
import {
  failedBoundaryLpasHandler,
  recordingBoundaryLpasHandler,
  setupImpactAssessorMswServer
} from '../../../test-utils/impact-assessor-handlers.js'
import {
  mockQuoteEmailDb,
  READ_QUOTE_BOUNDARY,
  SAVE_QUOTE_LPAS
} from '../../../test-utils/mock-notify-client.js'
import { recoverQuoteLpaNames } from './recover-quote-lpa-names.js'
import { dbConnectionError } from '../../../test-utils/fixtures/db-errors.js'
import { mockLogger } from '../../../test-utils/mock-logger.js'

vi.mock('../../../common/helpers/logging/logger.js', async () =>
  (await import('../../../test-utils/mock-logger.js')).mockLoggerModule()
)

const { id, reference } = commitmentCertificateEmailQuoteRow
const quoteWithoutLpas = {
  id,
  reference,
  lpaNames: [],
  disableAnalyticsAudit: false
}

describe('recoverQuoteLpaNames', () => {
  const mswServer = setupImpactAssessorMswServer()

  const quoteDb = (options) =>
    mockQuoteEmailDb(commitmentCertificateEmailQuoteRow, options)

  const savesOf = (db) =>
    db.query.mock.calls.filter(([sql]) => sql.includes(SAVE_QUOTE_LPAS))

  it('returns the saved names without looking them up when the quote has some', async () => {
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)
    const db = quoteDb()

    const lpaNames = await recoverQuoteLpaNames({
      db,
      quote: { ...quoteWithoutLpas, lpaNames: QUOTE_LPA_NAMES }
    })

    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
    expect(requests).toEqual([])
    expect(db.query).not.toHaveBeenCalled()
  })

  it('looks the names up from the saved boundary, saves them, audits them and returns them', async () => {
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)
    const db = quoteDb()

    const lpaNames = await recoverQuoteLpaNames({ db, quote: quoteWithoutLpas })

    expect(requests).toEqual([
      { boundary: boundaryGeojson.boundaryGeometryOriginal }
    ])
    expect(savesOf(db)).toEqual([
      [expect.any(String), [id, JSON.stringify(QUOTE_LPA_NAMES)]]
    ])
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        context: {
          internal: false,
          quote: { reference, lpaNames: QUOTE_LPA_NAMES }
        }
      })
    )
    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
  })

  it('does not audit names it did not save', async () => {
    const db = quoteDb({ lpasAlreadySaved: true })

    expect(await recoverQuoteLpaNames({ db, quote: quoteWithoutLpas })).toEqual(
      QUOTE_LPA_NAMES
    )
    expect(audit).not.toHaveBeenCalled()
  })

  it('returns no names, and saves none, when the lookup fails', async () => {
    mswServer.use(failedBoundaryLpasHandler())
    const db = quoteDb()

    expect(await recoverQuoteLpaNames({ db, quote: quoteWithoutLpas })).toEqual(
      []
    )
    expect(savesOf(db)).toEqual([])
  })

  it('returns no names when the quote is no longer there', async () => {
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) }

    expect(await recoverQuoteLpaNames({ db, quote: quoteWithoutLpas })).toEqual(
      []
    )
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining(READ_QUOTE_BOUNDARY),
      [reference]
    )
    expect(requests).toEqual([])
  })

  it('logs and returns no names when the boundary cannot be read', async () => {
    const db = {
      query: vi.fn().mockRejectedValue(dbConnectionError())
    }

    expect(await recoverQuoteLpaNames({ db, quote: quoteWithoutLpas })).toEqual(
      []
    )
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining(reference)
    )
  })

  it('logs and still returns the names when they cannot be saved', async () => {
    const db = quoteDb({ saveLpasError: dbConnectionError() })

    expect(await recoverQuoteLpaNames({ db, quote: quoteWithoutLpas })).toEqual(
      QUOTE_LPA_NAMES
    )
    expect(audit).not.toHaveBeenCalled()
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining(reference)
    )
  })
})
