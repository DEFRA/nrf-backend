import { audit } from '@defra/cdp-auditing'

import {
  LPA_BROADLAND,
  LPA_LOOKUP_FAILED,
  QUOTE_LPA_NAMES
} from '../../test-utils/fixtures/lpas.js'
import { auditActions } from '../../test-utils/fixtures/auditActions.js'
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
import { auditedEvents } from '../../test-utils/audited-events.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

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
   * @returns {Promise<string>} the quote's reference
   */
  const createQuoteWithResults = async ({
    handler = failedBoundaryLpasHandler()
  } = {}) => {
    mswServer.use(handler)
    const reference = await createQuoteWithEdps(getServer())
    mswServer.resetHandlers()
    notifySendEmail.mockClear()
    vi.mocked(audit).mockClear()
    return reference
  }

  const operationsEmailContent = () =>
    notifySendEmail.mock.calls[1][2].personalisation.content

  const savedLpaNames = async (reference) =>
    (await getQuote({ server: getServer(), reference })).lpaNames

  // The LPAs go out with the certificate's own event, never in one of their own
  const expectAuditedOnce = (lpaNames) => {
    expect(auditedEvents(auditActions.createCommitmentCertificate)).toEqual([
      expect.objectContaining({
        context: expect.objectContaining({
          quote: expect.objectContaining({ lpaNames })
        })
      })
    ])
    expect(auditedEvents(auditActions.updateQuote)).toEqual([])
  }

  it.each([
    { case: 'replace those saved with it', handler: boundaryLpasHandler() },
    {
      case: 'fill them in when it had none',
      handler: failedBoundaryLpasHandler()
    }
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
      expectAuditedOnce(CURRENT_LPA_NAMES)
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
    expectAuditedOnce(CURRENT_LPA_NAMES)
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
      expect(await savedLpaNames(reference)).toEqual(QUOTE_LPA_NAMES)
      mswServer.use(handler)

      const response = await sendCommitmentCertificateRequest({
        server: getServer(),
        reference,
        payload
      })

      expect(response.statusCode).toBe(200)
      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.commitmentCertificate).not.toBeNull()
      expect(quote.lpaNames).toEqual([])
      expect(notifySendEmail).toHaveBeenCalledTimes(2)
      expect(operationsEmailContent()).toContain(
        lpasEmailLine(LPA_LOOKUP_FAILED)
      )
      expectAuditedOnce([])
    }
  )
})
