import { audit } from '@defra/cdp-auditing'

import {
  LPA_BROADLAND,
  LPA_LOOKUP_FAILED,
  QUOTE_LPA_NAMES
} from '../../test-utils/fixtures/lpas.js'
import { lpasEmailLine } from '../../test-utils/fixtures/emails.js'
import { drawnRequestToUseBoundary } from '../../test-utils/fixtures/boundaryGeojson.js'
import {
  boundaryLpasHandler,
  failedBoundaryLpasHandler,
  observedBoundaryLpasHandler,
  recordingBoundaryLpasHandler,
  setupImpactAssessorMswServer
} from '../../test-utils/impact-assessor-handlers.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import {
  createQuoteWithEdps,
  getQuote,
  sendCommitmentCertificateRequest,
  uniqueUserCommitmentCertificatePayload
} from '../../test-utils/quote-request-helpers.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { auditedEvents, failAuditOf } from '../../test-utils/audited-events.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

const UPDATE_QUOTE = 'update-quote'
// What a lookup finds once the LPA boundaries have changed since the quote
const CURRENT_LPA_NAMES = [LPA_BROADLAND]

const newBoundaryPayload = () =>
  uniqueUserCommitmentCertificatePayload({
    reassessImpact: { boundary: drawnRequestToUseBoundary }
  })

describe('LPAs on completing request to use', () => {
  const getServer = setupTestServer()
  const mswServer = setupImpactAssessorMswServer()
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
  })

  /**
   * Creates a quote with levy results, its LPA lookup answered by `handler`.
   * @param {object} [params]
   * @param {import('msw').RequestHandler} [params.handler]
   * @param {Parameters<typeof createQuoteWithEdps>[1]} [params.overrides]
   * @returns {Promise<string>} the quote's reference
   */
  const createQuoteWithResults = async ({
    handler = failedBoundaryLpasHandler(),
    overrides
  } = {}) => {
    mswServer.use(handler)
    const reference = await createQuoteWithEdps(getServer(), overrides)
    mswServer.resetHandlers()
    notifySendEmail.mockClear()
    vi.mocked(audit).mockClear()
    return reference
  }

  const operationsEmailContent = () =>
    notifySendEmail.mock.calls[1][2].personalisation.content

  const savedLpaNames = async (reference) =>
    (await getQuote({ server: getServer(), reference })).lpaNames

  const lpasAuditEvent = (reference) => ({
    event: { category: 'quote', action: UPDATE_QUOTE },
    context: {
      internal: false,
      quote: { reference, lpaNames: CURRENT_LPA_NAMES }
    }
  })

  it.each([
    { case: 'replace those saved with it', handler: boundaryLpasHandler() },
    { case: 'fill them in when it had none' }
  ])(
    "should look up the LPAs of the quote's saved boundary before the certificate is saved, and $case",
    async ({ handler }) => {
      const reference = await createQuoteWithResults({ handler })
      const certificatesAtLookup = []
      mswServer.use(
        observedBoundaryLpasHandler({
          lpaNames: CURRENT_LPA_NAMES,
          onLookup: async () => {
            const quote = await getQuote({ server: getServer(), reference })
            certificatesAtLookup.push(quote.commitmentCertificate)
          }
        })
      )

      await sendCommitmentCertificateRequest({ server: getServer(), reference })

      // One lookup, made while there was no certificate yet
      expect(certificatesAtLookup).toEqual([null])
      expect(await savedLpaNames(reference)).toEqual(CURRENT_LPA_NAMES)
      expect(operationsEmailContent()).toContain(
        lpasEmailLine(CURRENT_LPA_NAMES)
      )
      expect(auditedEvents(UPDATE_QUOTE)).toEqual([lpasAuditEvent(reference)])
    }
  )

  it('should look up the LPAs from the boundary saved with the quote', async () => {
    const reference = await createQuoteWithResults()
    const { handler, requests } =
      recordingBoundaryLpasHandler(CURRENT_LPA_NAMES)
    mswServer.use(handler)

    await sendCommitmentCertificateRequest({ server: getServer(), reference })

    expect(requests).toEqual([
      {
        boundary: expect.objectContaining({
          type: 'Polygon',
          crs: { type: 'name', properties: { name: 'EPSG:27700' } }
        })
      }
    ])
  })

  it('should look up the LPAs of a new boundary once, and replace those saved with the quote', async () => {
    const reference = await createQuoteWithResults({
      handler: boundaryLpasHandler()
    })
    const { handler, requests } =
      recordingBoundaryLpasHandler(CURRENT_LPA_NAMES)
    mswServer.use(handler)

    await sendCommitmentCertificateRequest({
      server: getServer(),
      reference,
      payload: newBoundaryPayload()
    })

    expect(requests).toEqual([
      {
        boundary:
          drawnRequestToUseBoundary.boundaryGeojson.boundaryGeometryOriginal
      }
    ])
    expect(await savedLpaNames(reference)).toEqual(CURRENT_LPA_NAMES)
    expect(operationsEmailContent()).toContain(lpasEmailLine(CURRENT_LPA_NAMES))
    expect(auditedEvents(UPDATE_QUOTE)).toEqual([lpasAuditEvent(reference)])
  })

  it.each([
    { case: 'fails', handler: failedBoundaryLpasHandler() },
    { case: 'finds no LPA', handler: boundaryLpasHandler([]) },
    {
      case: 'of a new boundary fails',
      handler: failedBoundaryLpasHandler(),
      payload: newBoundaryPayload()
    }
  ])(
    "should create the certificate, send both emails and clear the quote's LPAs when the lookup $case",
    async ({ handler, payload }) => {
      const reference = await createQuoteWithResults({
        handler: boundaryLpasHandler()
      })
      const before = await savedLpaNames(reference)
      mswServer.use(handler)

      const response = await sendCommitmentCertificateRequest({
        server: getServer(),
        reference,
        payload
      })

      expect(response.statusCode).toBe(200)
      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.commitmentCertificate).not.toBeNull()
      expect(before).toEqual(QUOTE_LPA_NAMES)
      expect(quote.lpaNames).toEqual([])
      expect(notifySendEmail).toHaveBeenCalledTimes(2)
      expect(operationsEmailContent()).toContain(
        lpasEmailLine(LPA_LOOKUP_FAILED)
      )
      expect(auditedEvents(UPDATE_QUOTE)).toEqual([])
    }
  )

  it('should audit the LPAs found flagged internal when the quote has auditing turned off', async () => {
    const reference = await createQuoteWithResults({
      overrides: { disableAnalyticsAudit: true }
    })
    mswServer.use(boundaryLpasHandler(CURRENT_LPA_NAMES))

    await sendCommitmentCertificateRequest({ server: getServer(), reference })

    expect(await savedLpaNames(reference)).toEqual(CURRENT_LPA_NAMES)
    expect(auditedEvents(UPDATE_QUOTE)).toEqual([
      expect.objectContaining({
        context: expect.objectContaining({ internal: true })
      })
    ])
  })

  it('should still complete request to use and keep the LPAs found when auditing them fails', async () => {
    const reference = await createQuoteWithResults()
    mswServer.use(boundaryLpasHandler(CURRENT_LPA_NAMES))
    failAuditOf(UPDATE_QUOTE)

    const response = await sendCommitmentCertificateRequest({
      server: getServer(),
      reference
    })

    expect(response.statusCode).toBe(200)
    expect(operationsEmailContent()).toContain(lpasEmailLine(CURRENT_LPA_NAMES))
    expect(await savedLpaNames(reference)).toEqual(CURRENT_LPA_NAMES)
  })
})
