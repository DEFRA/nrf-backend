import { routePath } from '../../routes/quote.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { boundaryGeojson } from '../../test-utils/fixtures/boundaryGeojson.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'
import { completeRequestToUse } from '../../test-utils/quote-request-helpers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

const validPayload = {
  planningType: 'full-planning-permission',
  boundaryEntryType: 'draw',
  boundaryGeojson,
  housingUnits: 10,
  email: 'developer@housebuilder.com'
}

const sendGetAllRequest = ({ server }) => {
  return server.inject({ method: 'GET', url: routePath })
}

const sendPostRequest = ({ server }) => {
  return server.inject({
    method: 'POST',
    url: routePath,
    payload: validPayload
  })
}

describe('Get all quotes endpoint', () => {
  setupImpactAssessorMswServer()

  const getServer = setupTestServer()

  it('returns 200 with an array', async () => {
    const response = await sendGetAllRequest({ server: getServer() })

    expect(response.statusCode).toBe(200)
    expect(Array.isArray(JSON.parse(response.payload))).toBe(true)
  })

  // Other test files share the database, so a quote is found by its reference
  const listedQuote = async (reference) =>
    JSON.parse((await sendGetAllRequest({ server: getServer() })).payload).find(
      (quote) => quote.reference === reference
    )

  it('returns all quotes with the expected shape', async () => {
    const created = await sendPostRequest({ server: getServer() })

    const quote = await listedQuote(JSON.parse(created.payload).reference)

    expect(quote).toMatchObject({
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

  it("lists a committed quote's EDPs under its certificate only, with their impact apart", async () => {
    const reference = await completeRequestToUse({ server: getServer() })

    const quote = await listedQuote(reference)

    expect(quote).not.toHaveProperty('edps')
    expect(quote.commitmentCertificate.edps).toHaveLength(1)
    expect(quote.edpImpacts).toHaveLength(1)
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
})
