import { audit } from '@defra/cdp-auditing'
import { routePath } from '../../routes/quote.js'
import { publishEvent } from '../../services/sns/publish-event.js'
import { getTraceId } from '@defra/hapi-tracing'
import { statusCodes } from '../../common/constants/status-codes.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { boundaryGeojson } from '../../test-utils/fixtures/boundaryGeojson.js'
import {
  quoteLevy,
  quoteLevyStoredAmounts
} from '../../test-utils/fixtures/quotePayloads.js'
import {
  levyEndpointHandler,
  mockLevyEndpoint
} from '../../test-utils/levy-endpoint.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { setupMswServer } from '../../test-utils/setup-msw-server.js'
import {
  countQuotesFor,
  getAccessTokenRowsForReference,
  getEmailNotificationRowsForReference,
  linkUrlsFromEmailContent,
  getUserRowsByEmail,
  sendGetRequest,
  uniqueEmail
} from '../../test-utils/quote-request-helpers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')
vi.mock('@defra/hapi-tracing', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, getTraceId: vi.fn() }
})

const sendPostRequest = ({ server, payload }) => {
  return server.inject({
    method: 'POST',
    url: routePath,
    payload
  })
}

const validPayload = {
  planningType: 'full-planning-permission',
  boundaryEntryType: 'draw',
  housingUnits: 10,
  email: 'developer@housebuilder.com',
  boundaryGeojson
}

describe('Submit quote endpoint', () => {
  const mswServer = setupMswServer(levyEndpointHandler())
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
    expect(response.statusCode).toBe(statusCodes.created)
    const { reference } = JSON.parse(response.payload)
    expect(reference).toMatch(/NRL-\d{6}/)
    expect(response.headers.location).toBe(`/quotes/${reference}`)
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
          action: 'create-quote',
          actor: { type: 'user', id: expect.any(String) }
        },
        context: {
          quote: expect.objectContaining({ reference })
        }
      })
    )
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
          user: expect.objectContaining({ email: uniqueEmail })
        }
      })
    )
  })

  it('should publish an SNS event with the quote payload and the time the impact assessment was requested', async () => {
    const server = getServer()
    const response = await sendPostRequest({ server, payload: validPayload })
    const { reference } = JSON.parse(response.payload)
    const { rows } = await server.pg.query(
      'SELECT impact_requested_at FROM quotes WHERE reference = $1',
      [reference]
    )

    expect(publishEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        topicArn: expect.any(String),
        data: {
          housingUnits: 10,
          boundaryGeojson,
          reference,
          impactRequestedAt: rows[0].impact_requested_at.toISOString(),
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
        units: 10,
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
          units: 10,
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
    mockLevyEndpoint({
      mswServer,
      levy: {
        ...quoteLevy,
        provisionalAmount: 49.99,
        inflationAdjustedAmount: 0
      }
    })

    await sendPostRequest({ server: getServer(), payload: validPayload })

    const { content } = notifySendEmail.mock.calls[0][2].personalisation
    expect(content).toContain(
      '### Provisional nature restoration levy amount: £49.99 (plus VAT)'
    )
    expect(content).toContain(
      '### Inflation-adjusted nature restoration levy amount: £0 (plus VAT)'
    )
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

  it('should return 400 and call nothing when the boundary has no intersecting EDP', async () => {
    const requests = mockLevyEndpoint({ mswServer })

    const response = await sendPostRequest({
      server: getServer(),
      payload: {
        ...validPayload,
        boundaryGeojson: { ...boundaryGeojson, intersectingEdps: [] }
      }
    })

    expect(response.statusCode).toBe(400)
    expect(requests).toEqual([])
  })

  describe('Request payload validation', () => {
    it('should return 400 if email is missing', async () => {
      const { email: _, ...rest } = validPayload
      const response = await sendPostRequest({
        server: getServer(),
        payload: rest
      })
      expect(response.statusCode).toBe(statusCodes.badRequest)
    })

    it('should return 400 if boundaryEntryType is missing', async () => {
      const { boundaryEntryType: _, ...rest } = validPayload
      const response = await sendPostRequest({
        server: getServer(),
        payload: rest
      })
      expect(response.statusCode).toBe(statusCodes.badRequest)
    })

    it('should return 400 if boundaryFilename is missing for an upload entry', async () => {
      const response = await sendPostRequest({
        server: getServer(),
        payload: { ...validPayload, boundaryEntryType: 'upload' }
      })
      expect(response.statusCode).toBe(statusCodes.badRequest)
    })

    it('should return 400 if housingUnits is missing', async () => {
      const { housingUnits: _, ...rest } = validPayload
      const response = await sendPostRequest({
        server: getServer(),
        payload: rest
      })
      expect(response.statusCode).toBe(statusCodes.badRequest)
    })
  })
})
