import { audit } from '@defra/cdp-auditing'

import {
  LPA_BROADLAND,
  LPAS_NOT_RECORDED,
  QUOTE_LPA_NAMES
} from '../../test-utils/fixtures/lpas.js'
import { lpasEmailLine } from '../../test-utils/fixtures/emails.js'
import {
  boundaryLpasHandler,
  boundaryLpasUrl,
  failedBoundaryLpasHandler,
  recordingBoundaryLpasHandler,
  setupImpactAssessorMswServer
} from '../../test-utils/impact-assessor-handlers.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import {
  createQuoteWithEdps,
  getQuote,
  sendCommitmentCertificateRequest
} from '../../test-utils/quote-request-helpers.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

const UPDATE_QUOTE = 'update-quote'
const RECOVERED_LPA_NAMES = [LPA_BROADLAND]

describe('LPAs on completing request to use', () => {
  const getServer = setupTestServer()
  const mswServer = setupImpactAssessorMswServer()
  let notifySendEmail
  let lookups

  const countLookups = () => {
    lookups = 0
    mswServer.events.on('request:start', ({ request }) => {
      if (request.url === boundaryLpasUrl()) {
        lookups += 1
      }
    })
  }

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
    mswServer.events.removeAllListeners()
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

  const updateQuoteEvents = () =>
    vi
      .mocked(audit)
      .mock.calls.filter(([{ event }]) => event.action === UPDATE_QUOTE)

  it('should save the LPAs found at submit, and email them without looking them up again', async () => {
    const reference = await createQuoteWithResults({
      handler: boundaryLpasHandler()
    })
    countLookups()

    await sendCommitmentCertificateRequest({ server: getServer(), reference })

    expect(operationsEmailContent()).toContain(lpasEmailLine(QUOTE_LPA_NAMES))
    expect(lookups).toBe(0)
    expect(updateQuoteEvents()).toEqual([])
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
    expect(updateQuoteEvents()).toEqual([
      [
        {
          event: { category: 'quote', action: UPDATE_QUOTE },
          context: { quote: { reference, lpaNames: RECOVERED_LPA_NAMES } }
        }
      ]
    ])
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
      expect(updateQuoteEvents()).toEqual([])
    }
  )

  it('should save the recovered LPAs without auditing them when the quote has auditing turned off', async () => {
    const reference = await createQuoteWithResults({
      overrides: { disableAnalyticsAudit: true }
    })
    mswServer.use(boundaryLpasHandler(RECOVERED_LPA_NAMES))

    await sendCommitmentCertificateRequest({ server: getServer(), reference })

    expect(
      (await getQuote({ server: getServer(), reference })).lpaNames
    ).toEqual(RECOVERED_LPA_NAMES)
    expect(updateQuoteEvents()).toEqual([])
  })

  it('should still complete request to use and keep the recovered LPAs when auditing them fails', async () => {
    const reference = await createQuoteWithResults()
    mswServer.use(boundaryLpasHandler(RECOVERED_LPA_NAMES))
    vi.mocked(audit).mockImplementation(({ event }) => {
      if (event.action === UPDATE_QUOTE) {
        throw new Error('Audit unavailable')
      }
    })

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
