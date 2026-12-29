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
  findNewBoundaryLpaNames,
  findQuoteLpaNames
} from './find-quote-lpa-names.js'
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

describe('findNewBoundaryLpaNames', () => {
  it('looks up the LPAs of the new boundary in its original CRS', async () => {
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)

    const lpaNames = await findNewBoundaryLpaNames({
      boundary: drawnRequestToUseBoundary,
      reference: REFERENCE
    })

    expect(requests).toEqual([{ boundary }])
    expect(lpaNames).toEqual(QUOTE_LPA_NAMES)
  })

  it('looks nothing up without a new boundary', async () => {
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)

    expect(await findNewBoundaryLpaNames({ reference: REFERENCE })).toBeNull()
    expect(requests).toEqual([])
  })
})
