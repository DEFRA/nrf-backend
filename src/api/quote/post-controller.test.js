import { audit } from '@defra/cdp-auditing'
import { publishEvent } from '../../services/sns/publish-event.js'
import { getTraceId } from '@defra/hapi-tracing'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { boundaryGeojson } from '../../test-utils/fixtures/boundaryGeojson.js'
import { UNDER_MINIMUM_LEVY_EMAIL_LINES } from '../../test-utils/fixtures/emails.js'
import {
  quoteLevy,
  quoteLevyStoredAmounts,
  underMinimumLevy,
  validQuotePayload
} from '../../test-utils/fixtures/quotePayloads.js'
import { mockLevyEndpoint } from '../../test-utils/levy-endpoint.js'
import {
  FAILED_NOTIFY_SENDS,
  mockNotifyClient
} from '../../test-utils/mock-notify-client.js'
import {
  countQuotesFor,
  getAccessTokenRowsForReference,
  getEmailNotificationRowsForReference,
  getImpactRequestTimes,
  getQuote,
  linkUrlsFromEmailContent,
  getUserRowsByEmail,
  sendGetRequest,
  uniqueEmail
} from '../../test-utils/quote-request-helpers.js'
import {
  boundaryLpasHandler,
  failedBoundaryLpasHandler,
  recordingBoundaryLpasHandler,
  setupImpactAssessorMswServer,
  unnamedLpaBoundaryLpasHandler
} from '../../test-utils/impact-assessor-handlers.js'
import { QUOTE_LPA_NAMES } from '../../test-utils/fixtures/lpas.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')
vi.mock('@defra/hapi-tracing', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, getTraceId: vi.fn() }
})

const CREATE_QUOTE = 'create-quote'

const quotesPath = '/quotes'

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @param {Record<string, unknown>} params.payload
 */
const sendPostRequest = ({ server, payload }) => {
  return server.inject({
    method: 'POST',
    url: quotesPath,
    payload
  })
}

const validPayload = validQuotePayload

const mswServer = setupImpactAssessorMswServer()

describe('Submit quote endpoint', () => {
  const getServer = setupTestServer()
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
    vi.mocked(publishEvent).mockResolvedValue(true)
    vi.mocked(getTraceId).mockReturnValue('trace-abc-123')
  })

  it('should return 201 with the quote reference and a location header', async () => {
    const response = await sendPostRequest({
      server: getServer(),
      payload: validPayload
    })
    expect(response.statusCode).toBe(201)
    const { reference } = JSON.parse(response.payload)
    expect(reference).toMatch(/NRL-\d{6}/)
    expect(response.headers.location).toBe(`${quotesPath}/${reference}`)
  })

  it('should record the user for the email as the quote creator and leave the request to use user unset', async () => {
    const server = getServer()
    const email = uniqueEmail()

    const response = await sendPostRequest({
      server,
      payload: { ...validPayload, email }
    })

    const { reference } = JSON.parse(response.payload)
    const quote = JSON.parse(
      (await sendGetRequest({ server, reference })).payload
    )
    const [creator] = await getUserRowsByEmail({ server, email })
    expect(quote.userId).toBeNull()
    expect(quote.user).toBeNull()
    expect(quote.quoteCreatorUserId).toBe(creator.id)
    expect(quote.email.address).toBe(email)
  })

  it('should audit the create-quote event', async () => {
    const response = await sendPostRequest({
      server: getServer(),
      payload: validPayload
    })
    const { reference } = JSON.parse(response.payload)

    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({
        event: {
          category: 'quote',
          action: CREATE_QUOTE,
          actor: { type: 'user', id: expect.any(String) }
        },
        context: {
          internal: false,
          quote: expect.objectContaining({ reference })
        }
      })
    )
  })

  it('should audit the create-user and create-quote events flagged internal when analytics and audit are turned off', async () => {
    await sendPostRequest({
      server: getServer(),
      payload: {
        ...validPayload,
        email: uniqueEmail(),
        disableAnalyticsAudit: true
      }
    })

    expect(
      vi.mocked(audit).mock.calls.map(([{ event, context }]) => ({
        action: event.action,
        internal: context.internal
      }))
    ).toEqual([
      { action: 'create-user', internal: true },
      { action: CREATE_QUOTE, internal: true }
    ])
  })

  describe('local planning authorities', () => {
    const submitAndRead = async (payload = validPayload) => {
      const server = getServer()
      const response = await sendPostRequest({ server, payload })
      const { reference } = JSON.parse(response.payload)
      return {
        response,
        reference,
        quote: await getQuote({ server, reference })
      }
    }

    it('should save the LPAs the boundary overlaps and audit them with the quote', async () => {
      const { reference, quote } = await submitAndRead()

      expect(quote.lpaNames).toEqual(QUOTE_LPA_NAMES)
      expect(vi.mocked(audit)).toHaveBeenCalledWith(
        expect.objectContaining({
          event: expect.objectContaining({ action: CREATE_QUOTE }),
          context: {
            internal: false,
            quote: expect.objectContaining({
              reference,
              lpaNames: QUOTE_LPA_NAMES
            })
          }
        })
      )
    })

    it('should look the LPAs up from the boundary in the CRS it was drawn or uploaded in', async () => {
      const { handler, requests } = recordingBoundaryLpasHandler()
      mswServer.use(handler)

      await submitAndRead()

      expect(requests).toEqual([
        { boundary: boundaryGeojson.boundaryGeometryOriginal }
      ])
    })

    it.each([
      { case: 'fails', handler: failedBoundaryLpasHandler },
      {
        case: 'responds with an error',
        handler: unnamedLpaBoundaryLpasHandler
      },
      {
        case: 'responds with something unexpected',
        handler: () => boundaryLpasHandler([''])
      },
      { case: 'finds none', handler: () => boundaryLpasHandler([]) }
    ])(
      'should still save the quote, without LPAs, when the lookup $case',
      async ({ handler }) => {
        mswServer.use(handler())

        const { response, quote } = await submitAndRead()

        expect(response.statusCode).toBe(201)
        expect(quote.lpaNames).toEqual([])
      }
    )

    it('should reject LPA names sent by the caller', async () => {
      const response = await sendPostRequest({
        server: getServer(),
        payload: { ...validPayload, lpaNames: QUOTE_LPA_NAMES }
      })

      expect(response.statusCode).toBe(400)
    })
  })

  it('should audit the create-user event when a new user is created', async () => {
    const uniqueEmail = `new-user-${Date.now()}@housebuilder.com`
    await sendPostRequest({
      server: getServer(),
      payload: { ...validPayload, email: uniqueEmail }
    })

    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({
        event: {
          category: 'user',
          action: 'create-user'
        },
        context: {
          internal: false,
          user: expect.objectContaining({ email: uniqueEmail })
        }
      })
    )
  })

  it('should publish an SNS event with the quote payload and the time the impact assessment was requested', async () => {
    const server = getServer()
    const response = await sendPostRequest({ server, payload: validPayload })
    const { reference } = JSON.parse(response.payload)
    const { impact_requested_at: impactRequestedAt } =
      await getImpactRequestTimes({ server, reference })

    expect(publishEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        topicArn: expect.any(String),
        data: {
          housingUnits: validPayload.housingUnits,
          boundaryGeojson,
          reference,
          impactRequestedAt: impactRequestedAt.toISOString(),
          traceId: 'trace-abc-123'
        }
      }),
      expect.anything()
    )
  })

  it('should price the quote with the levy endpoint for the first EDP, the housing units and today', async () => {
    const requests = mockLevyEndpoint({ mswServer })

    await sendPostRequest({ server: getServer(), payload: validPayload })

    expect(requests).toEqual([
      {
        edpId: boundaryGeojson.intersectingEdps[0].edpId,
        units: validPayload.housingUnits,
        requestDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}/)
      }
    ])
  })

  it('should save the levy as one quote journey row before any impact assessment arrives', async () => {
    const server = getServer()
    const response = await sendPostRequest({ server, payload: validPayload })
    const { reference } = JSON.parse(response.payload)

    const quote = JSON.parse(
      (await sendGetRequest({ server, reference })).payload
    )
    expect(quote.edps).toEqual([
      expect.objectContaining({
        edpId: quoteLevy.edpId,
        edpName: quoteLevy.edpName,
        impact: null,
        levyGbp: expect.objectContaining({
          journey: 'quote',
          units: validPayload.housingUnits,
          amountExcludingVat: quoteLevyStoredAmounts.provisionalAmount,
          amountInflationAdjusted:
            quoteLevyStoredAmounts.inflationAdjustedAmount
        }),
        previousLevyCalculations: []
      })
    ])
  })

  it('should email the quote results with the levy and record the notification', async () => {
    const server = getServer()
    const response = await sendPostRequest({ server, payload: validPayload })
    const { reference } = JSON.parse(response.payload)

    expect(notifySendEmail).toHaveBeenCalledTimes(1)
    const [, recipient, options] = notifySendEmail.mock.calls[0]
    expect(recipient).toBe(validPayload.email)
    expect(options.personalisation.content).toContain('£26,750')
    const notifications = await getEmailNotificationRowsForReference({
      server,
      reference
    })
    expect(notifications.map((n) => n.email_type)).toEqual(['quote_results'])
  })

  it('should email the provisional amount and a £0 inflation-adjusted amount when the levy is under £50', async () => {
    mockLevyEndpoint({ mswServer, levy: underMinimumLevy })

    await sendPostRequest({ server: getServer(), payload: validPayload })

    const { content } = notifySendEmail.mock.calls[0][2].personalisation
    for (const line of UNDER_MINIMUM_LEVY_EMAIL_LINES) {
      expect(content).toContain(line)
    }
  })

  it('should link to the request to use journey in the email, without a token', async () => {
    const server = getServer()
    const response = await sendPostRequest({ server, payload: validPayload })
    const { reference } = JSON.parse(response.payload)

    const { content } = notifySendEmail.mock.calls[0][2].personalisation
    const requestToUseLink = linkUrlsFromEmailContent(content).find((url) =>
      url.includes('/request-to-use/enter-nrl-reference')
    )
    expect(requestToUseLink).toMatch(
      new RegExp(
        `/request-to-use/enter-nrl-reference\\?nrlReference=${reference}$`
      )
    )
    expect(
      await getAccessTokenRowsForReference({ server, reference })
    ).toHaveLength(0)
  })

  it('should return 502, save no quote, send no email and publish nothing when the levy endpoint fails', async () => {
    const server = getServer()
    const email = uniqueEmail()
    mockLevyEndpoint({ mswServer, status: 500 })

    const response = await sendPostRequest({
      server,
      payload: { ...validPayload, email }
    })

    expect(response.statusCode).toBe(502)
    expect(response.result.message).toBe('The levy could not be calculated')
    expect(await countQuotesFor({ server, email })).toBe(0)
    expect(notifySendEmail).not.toHaveBeenCalled()
    expect(publishEvent).not.toHaveBeenCalled()
  })

  it('should still return 201 when the impact assessment cannot be requested', async () => {
    vi.mocked(publishEvent).mockRejectedValue(new Error('SNS is down'))

    const response = await sendPostRequest({
      server: getServer(),
      payload: validPayload
    })

    expect(response.statusCode).toBe(201)
  })

  it.each(FAILED_NOTIFY_SENDS)(
    'should still return 201 and request the impact assessment when %s',
    async (_case, arrange) => {
      const server = getServer()
      const email = uniqueEmail()
      arrange(notifySendEmail)

      const response = await sendPostRequest({
        server,
        payload: { ...validPayload, email }
      })

      expect(response.statusCode).toBe(201)
      expect(await countQuotesFor({ server, email })).toBe(1)
      expect(publishEvent).toHaveBeenCalledTimes(1)
    }
  )

  it('should return 400, price no levy, look up no LPAs, publish nothing and send no email when the boundary has no intersecting EDP', async () => {
    const levyRequests = mockLevyEndpoint({ mswServer })
    const { handler, requests: lpaRequests } = recordingBoundaryLpasHandler()
    mswServer.use(handler)

    const response = await sendPostRequest({
      server: getServer(),
      payload: {
        ...validPayload,
        boundaryGeojson: { ...boundaryGeojson, intersectingEdps: [] }
      }
    })

    expect(response.statusCode).toBe(400)
    expect(levyRequests).toEqual([])
    expect(lpaRequests).toEqual([])
    expect(publishEvent).not.toHaveBeenCalled()
    expect(notifySendEmail).not.toHaveBeenCalled()
  })

  describe('Request payload validation', () => {
    it('should return 400 if email is missing', async () => {
      const { email: _, ...rest } = validPayload
      const response = await sendPostRequest({
        server: getServer(),
        payload: rest
      })
      expect(response.statusCode).toBe(400)
    })

    it('should return 400 if boundaryEntryType is missing', async () => {
      const { boundaryEntryType: _, ...rest } = validPayload
      const response = await sendPostRequest({
        server: getServer(),
        payload: rest
      })
      expect(response.statusCode).toBe(400)
    })

    it('should return 400 if boundaryFilename is missing for an upload entry', async () => {
      const response = await sendPostRequest({
        server: getServer(),
        payload: { ...validPayload, boundaryEntryType: 'upload' }
      })
      expect(response.statusCode).toBe(400)
    })

    it('should return 400 if housingUnits is missing', async () => {
      const { housingUnits: _, ...rest } = validPayload
      const response = await sendPostRequest({
        server: getServer(),
        payload: rest
      })
      expect(response.statusCode).toBe(400)
    })
  })
})
