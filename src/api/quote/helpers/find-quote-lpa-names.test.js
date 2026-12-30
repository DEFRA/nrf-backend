import {
  boundaryGeojson,
  drawnRequestToUseBoundary
} from '../../../test-utils/fixtures/boundaryGeojson.js'
import { commitmentCertificateEmailQuoteRow } from '../../../test-utils/fixtures/emails.js'
import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'
import {
  boundaryLpasHandler,
  failedBoundaryLpasHandler,
  recordingBoundaryLpasHandler,
  setupImpactAssessorMswServer
} from '../../../test-utils/impact-assessor-handlers.js'
import {
  findCertificateLpaNames,
  findQuoteLpaNames,
  findSavedBoundaryLpaNames
} from './find-quote-lpa-names.js'
import {
  mockQuoteEmailDb,
  READ_QUOTE_BOUNDARY
} from '../../../test-utils/mock-notify-client.js'
import { dbConnectionError } from '../../../test-utils/fixtures/db-errors.js'
import { mockLogger } from '../../../test-utils/mock-logger.js'

vi.mock('../../../common/helpers/logging/logger.js', async () =>
  (await import('../../../test-utils/mock-logger.js')).mockLoggerModule()
)

const { boundaryGeometryOriginal: boundary } = boundaryGeojson
const { reference: REFERENCE } = commitmentCertificateEmailQuoteRow

const mswServer = setupImpactAssessorMswServer()

describe('findQuoteLpaNames', () => {
  it('returns the names the impact assessor finds for the boundary', async () => {
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)

    const lpaNames = await findQuoteLpaNames({ boundary })

    expect(requests).toEqual([{ boundary }])
    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
    expect(mockLogger.warn).not.toHaveBeenCalled()
  })

  it('returns null, and warns naming the quote, when no LPA overlaps the boundary', async () => {
    mswServer.use(boundaryLpasHandler([]))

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

  it('returns null, logged as a failed lookup rather than a warning, when the lookup fails', async () => {
    mswServer.use(failedBoundaryLpasHandler())

    expect(await findQuoteLpaNames({ boundary })).toBeNull()
    expect(mockLogger.warn).not.toHaveBeenCalled()
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining('LPA lookup failed')
    )
  })
})

describe('findSavedBoundaryLpaNames', () => {
  it('looks up the LPAs of the boundary saved with the quote', async () => {
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)
    const db = mockQuoteEmailDb(commitmentCertificateEmailQuoteRow)

    const lpaNames = await findSavedBoundaryLpaNames({
      db,
      reference: REFERENCE
    })

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining(READ_QUOTE_BOUNDARY),
      [REFERENCE]
    )
    expect(requests).toEqual([{ boundary }])
    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
  })

  it('returns null, and looks nothing up, when there is no such quote', async () => {
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) }

    expect(
      await findSavedBoundaryLpaNames({ db, reference: REFERENCE })
    ).toBeNull()
    expect(requests).toEqual([])
  })

  it('returns null, and logs the quote, when the boundary cannot be read', async () => {
    const db = { query: vi.fn().mockRejectedValue(dbConnectionError()) }

    expect(
      await findSavedBoundaryLpaNames({ db, reference: REFERENCE })
    ).toBeNull()
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining(REFERENCE)
    )
  })
})

describe('findCertificateLpaNames', () => {
  it('looks up the LPAs of a new boundary in its original CRS, without reading the saved one', async () => {
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)
    const db = mockQuoteEmailDb(commitmentCertificateEmailQuoteRow)

    const lpaNames = await findCertificateLpaNames({
      db,
      reference: REFERENCE,
      newBoundary: drawnRequestToUseBoundary
    })

    expect(requests).toEqual([{ boundary }])
    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
    expect(db.query).not.toHaveBeenCalled()
  })

  it('looks up the LPAs of the saved boundary without a new one', async () => {
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)

    const lpaNames = await findCertificateLpaNames({
      db: mockQuoteEmailDb(commitmentCertificateEmailQuoteRow),
      reference: REFERENCE
    })

    expect(requests).toEqual([{ boundary }])
    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
  })
})
