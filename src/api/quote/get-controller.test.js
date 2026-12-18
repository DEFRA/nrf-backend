import { statusCodes } from '../../common/constants/status-codes.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import {
  createQuote,
  createQuoteWithEdps,
  sendGetRequest
} from '../../test-utils/quote-request-helpers.js'
import {
  quoteLevy,
  unknownReference
} from '../../test-utils/fixtures/quotePayloads.js'
import { levyEndpointHandler } from '../../test-utils/levy-endpoint.js'
import { setupMswServer } from '../../test-utils/setup-msw-server.js'

vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

describe('Get quote endpoint', () => {
  setupMswServer(levyEndpointHandler())

  const getServer = setupTestServer()

  it('should return the quote without needing an access token', async () => {
    const postResponse = await createQuote(getServer())
    const { reference } = JSON.parse(postResponse.payload)

    const response = await sendGetRequest({ server: getServer(), reference })

    expect(response.statusCode).toBe(statusCodes.ok)
    expect(JSON.parse(response.payload).reference).toBe(reference)
  })

  it('should return the totalled levyGbp when the quote has EDPs', async () => {
    const reference = await createQuoteWithEdps(getServer())

    const response = await sendGetRequest({ server: getServer(), reference })

    const quote = JSON.parse(response.payload)
    expect(quote.edps).toHaveLength(1)
    expect(quote.levyGbp).toEqual({
      levyAmountExcludingVat: quoteLevy.provisionalAmount,
      levyAmountInflationAdjusted: quoteLevy.inflationAdjustedAmount
    })
  })

  it('should return 404 for an unknown reference', async () => {
    const response = await sendGetRequest({
      server: getServer(),
      reference: unknownReference
    })

    expect(response.statusCode).toBe(statusCodes.notFound)
  })

  it('should return 400 when the reference format is invalid', async () => {
    const response = await sendGetRequest({
      server: getServer(),
      reference: 'INVALID'
    })

    expect(response.statusCode).toBe(statusCodes.badRequest)
  })
})
