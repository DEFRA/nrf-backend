import { audit } from '@defra/cdp-auditing'
import { routePath } from '../../routes/quote.js'
import { publishEvent } from '../../services/sns/publish-event.js'
import { getTraceId } from '@defra/hapi-tracing'
import { statusCodes } from '../../common/constants/status-codes.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { boundaryGeojson } from '../../test-utils/fixtures/boundaryGeojson.js'
import {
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
  const getServer = setupTestServer()

  beforeEach(() => {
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

  it('should publish an SNS event with the quote payload', async () => {
    await sendPostRequest({
      server: getServer(),
      payload: validPayload
    })
    expect(publishEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        topicArn: expect.any(String),
        data: {
          housingUnits: 10,
          boundaryGeojson,
          reference: expect.stringMatching(/NRL-\d{6}/),
          traceId: 'trace-abc-123'
        }
      }),
      expect.anything()
    )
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
