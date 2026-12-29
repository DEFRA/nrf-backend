import { config } from '../../config.js'
import { routePath } from '../../routes/quote.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { boundaryGeojson } from '../../test-utils/fixtures/boundaryGeojson.js'
import { levyEndpointHandler } from '../../test-utils/levy-endpoint.js'
import { setupMswServer } from '../../test-utils/setup-msw-server.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { approvedEmailPatterns } from '../../test-utils/fixtures/quoteDelete.js'
import {
  createQuote,
  getDeleteEligibility,
  sendGetAllRequest
} from '../../test-utils/quote-request-helpers.js'

vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

const validPayload = {
  planningType: 'full-planning-permission',
  boundaryEntryType: 'draw',
  boundaryGeojson,
  housingUnits: 10,
  email: 'developer@housebuilder.com'
}

const sendPostRequest = ({ server }) => {
  return server.inject({
    method: 'POST',
    url: routePath,
    payload: validPayload
  })
}

describe('Get all quotes endpoint', () => {
  setupMswServer(levyEndpointHandler())

  const getServer = setupTestServer()

  beforeEach(() => {
    mockNotifyClient()
  })

  it('returns 200 with an array', async () => {
    const response = await sendGetAllRequest({ server: getServer() })

    expect(response.statusCode).toBe(200)
    expect(Array.isArray(JSON.parse(response.payload))).toBe(true)
  })

  it('returns all quotes with the expected shape', async () => {
    await sendPostRequest({ server: getServer() })

    const response = await sendGetAllRequest({ server: getServer() })

    expect(response.statusCode).toBe(200)
    const quotes = JSON.parse(response.payload)
    expect(quotes.length).toBeGreaterThan(0)
    expect(quotes[0]).toMatchObject({
      id: expect.any(Number),
      reference: expect.stringMatching(/^NRL-\d{6}$/),
      createdAt: expect.any(String),
      housingUnits: expect.any(Number),
      boundary: expect.any(Object),
      email: expect.any(Object),
      edps: expect.any(Array),
      deleteEligible: true
    })
  })

  it('includes newly created quotes in the response', async () => {
    const postResponse1 = await sendPostRequest({ server: getServer() })
    const postResponse2 = await sendPostRequest({ server: getServer() })
    expect(postResponse1.statusCode).toBe(201)
    expect(postResponse2.statusCode).toBe(201)
    const { reference: ref1 } = JSON.parse(postResponse1.payload)
    const { reference: ref2 } = JSON.parse(postResponse2.payload)

    const response = await sendGetAllRequest({ server: getServer() })

    const quotes = JSON.parse(response.payload)
    const references = quotes.map((q) => q.reference)
    expect(references).toContain(ref1)
    expect(references).toContain(ref2)
  })

  it('marks a quote without a commitment certificate as deletable', async () => {
    const server = getServer()
    const { reference } = JSON.parse((await createQuote(server)).payload)

    const response = await sendGetAllRequest({ server })

    const quote = JSON.parse(response.payload).find(
      (item) => item.reference === reference
    )
    expect(quote.deleteEligible).toBe(true)
  })

  it('lists a committed quote as deletable when committed quotes are not protected', async () => {
    const eligibility = await getDeleteEligibility({ server: getServer() })

    expect(eligibility.committed).toBe(true)
  })

  describe('while committed quotes are protected', () => {
    const blockSetting = 'quoteDelete.blockCommittedQuotes'
    const patternsSetting = 'quoteDelete.eligibleEmailPatterns'
    const originalBlock = config.get(blockSetting)
    const originalPatterns = config.get(patternsSetting)

    beforeAll(() => {
      config.set(blockSetting, true)
      config.set(patternsSetting, approvedEmailPatterns)
    })

    afterAll(() => {
      config.set(blockSetting, originalBlock)
      config.set(patternsSetting, originalPatterns)
    })

    it('lists only a committed quote with no approved email as not deletable', async () => {
      const eligibility = await getDeleteEligibility({ server: getServer() })

      expect(eligibility.committed).toBe(false)
      expect(eligibility.internal).toBe(true)
      expect(eligibility.uncommitted).toBe(true)
    })
  })
})
