import { audit } from '@defra/cdp-auditing'

import {
  LPA_BROADLAND,
  LPAS_NOT_RECORDED,
  QUOTE_LPA_NAMES
} from '../../test-utils/fixtures/lpas.js'
import { lpasEmailLine } from '../../test-utils/fixtures/emails.js'
import { boundaryGeojson } from '../../test-utils/fixtures/boundaryGeojson.js'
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
const RECOVERED_LPA_NAMES = [LPA_BROADLAND]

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

  it('should save the LPAs found at submit, and email them without looking them up again', async () => {
    const reference = await createQuoteWithResults({
      handler: boundaryLpasHandler()
    })
    const { handler, requests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)

    await sendCommitmentCertificateRequest({ server: getServer(), reference })

    expect(operationsEmailContent()).toContain(lpasEmailLine(QUOTE_LPA_NAMES))
    expect(requests).toEqual([])
    expect(auditedEvents(UPDATE_QUOTE)).toEqual([])
  })

  it('should look up LPAs missing since submit, save them, email them and audit them', async () => {
    const reference = await createQuoteWithResults()
    expect(
      (await getQuote({ server: getServer(), reference })).lpaNames
    ).toEqual([])
    mswServer.use(boundaryLpasHandler(RECOVERED_LPA_NAMES))

    const response = await sendCommitmentCertificateRequest({
      server: getServer(),
      reference
    })

    expect(response.statusCode).toBe(200)
    expect(operationsEmailContent()).toContain(
      lpasEmailLine(RECOVERED_LPA_NAMES)
    )
    expect(
      (await getQuote({ server: getServer(), reference })).lpaNames
    ).toEqual(RECOVERED_LPA_NAMES)
    expect(auditedEvents(UPDATE_QUOTE)).toEqual([
      {
        event: { category: 'quote', action: UPDATE_QUOTE },
        context: {
          internal: false,
          quote: { reference, lpaNames: RECOVERED_LPA_NAMES }
        }
      }
    ])
  })

  describe('when request to use saves a new boundary', () => {
    const completeWithNewBoundary = (reference) =>
      sendCommitmentCertificateRequest({
        server: getServer(),
        reference,
        payload: uniqueUserCommitmentCertificatePayload({
          reassessImpact: {
            boundary: { boundaryEntryType: 'draw', boundaryGeojson }
          }
        })
      })

    it('should look up its LPAs before the certificate is saved, save them, email them and audit them', async () => {
      const reference = await createQuoteWithResults({
        handler: boundaryLpasHandler()
      })
      const certificatesAtLookup = []
      const onLookup = async () => {
        const quote = await getQuote({ server: getServer(), reference })
        certificatesAtLookup.push(quote.commitmentCertificate)
      }
      mswServer.use(
        observedBoundaryLpasHandler({
          lpaNames: RECOVERED_LPA_NAMES,
          onLookup
        })
      )

      await completeWithNewBoundary(reference)

      // One lookup, made while there was no certificate yet
      expect(certificatesAtLookup).toEqual([null])
      expect(
        (await getQuote({ server: getServer(), reference })).lpaNames
      ).toEqual(RECOVERED_LPA_NAMES)
      expect(operationsEmailContent()).toContain(
        lpasEmailLine(RECOVERED_LPA_NAMES)
      )
      expect(auditedEvents(UPDATE_QUOTE)).toEqual([
        {
          event: { category: 'quote', action: UPDATE_QUOTE },
          context: {
            internal: false,
            quote: { reference, lpaNames: RECOVERED_LPA_NAMES }
          }
        }
      ])
    })

    it('should still create the certificate when that lookup fails, and fill the LPAs in afterwards', async () => {
      const reference = await createQuoteWithResults({
        handler: boundaryLpasHandler()
      })
      mswServer.use(
        failedBoundaryLpasHandler({ once: true }),
        boundaryLpasHandler(RECOVERED_LPA_NAMES)
      )

      const response = await completeWithNewBoundary(reference)

      expect(response.statusCode).toBe(200)
      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.commitmentCertificate).not.toBeNull()
      expect(quote.lpaNames).toEqual(RECOVERED_LPA_NAMES)
    })

    it("should not keep the old boundary's LPAs when the lookups keep failing", async () => {
      const reference = await createQuoteWithResults({
        handler: boundaryLpasHandler()
      })
      mswServer.use(failedBoundaryLpasHandler())

      await completeWithNewBoundary(reference)

      expect(
        (await getQuote({ server: getServer(), reference })).lpaNames
      ).toEqual([])
      expect(operationsEmailContent()).toContain(
        lpasEmailLine(LPAS_NOT_RECORDED)
      )
    })
  })

  it('should look up the LPAs from the boundary saved with the quote', async () => {
    const reference = await createQuoteWithResults()
    const { handler, requests } =
      recordingBoundaryLpasHandler(RECOVERED_LPA_NAMES)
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

  it.each([
    { case: 'fails again', handler: failedBoundaryLpasHandler() },
    { case: 'finds none', handler: boundaryLpasHandler([]) }
  ])(
    'should still complete request to use and send both emails when the lookup $case',
    async ({ handler }) => {
      const reference = await createQuoteWithResults()
      mswServer.use(handler)

      const response = await sendCommitmentCertificateRequest({
        server: getServer(),
        reference
      })

      expect(response.statusCode).toBe(200)
      expect(notifySendEmail).toHaveBeenCalledTimes(2)
      expect(operationsEmailContent()).toContain(
        lpasEmailLine(LPAS_NOT_RECORDED)
      )
      expect(
        (await getQuote({ server: getServer(), reference })).lpaNames
      ).toEqual([])
      expect(auditedEvents(UPDATE_QUOTE)).toEqual([])
    }
  )

  it('should audit the recovered LPAs flagged internal when the quote has auditing turned off', async () => {
    const reference = await createQuoteWithResults({
      overrides: { disableAnalyticsAudit: true }
    })
    mswServer.use(boundaryLpasHandler(RECOVERED_LPA_NAMES))

    await sendCommitmentCertificateRequest({ server: getServer(), reference })

    expect(
      (await getQuote({ server: getServer(), reference })).lpaNames
    ).toEqual(RECOVERED_LPA_NAMES)
    expect(auditedEvents(UPDATE_QUOTE)).toEqual([
      expect.objectContaining({
        context: expect.objectContaining({ internal: true })
      })
    ])
  })

  it('should still complete request to use and keep the recovered LPAs when auditing them fails', async () => {
    const reference = await createQuoteWithResults()
    mswServer.use(boundaryLpasHandler(RECOVERED_LPA_NAMES))
    failAuditOf(UPDATE_QUOTE)

    const response = await sendCommitmentCertificateRequest({
      server: getServer(),
      reference
    })

    expect(response.statusCode).toBe(200)
    expect(operationsEmailContent()).toContain(
      lpasEmailLine(RECOVERED_LPA_NAMES)
    )
    expect(
      (await getQuote({ server: getServer(), reference })).lpaNames
    ).toEqual(RECOVERED_LPA_NAMES)
  })
})
