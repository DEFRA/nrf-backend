import { audit } from '@defra/cdp-auditing'
import { config } from '../../config.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { unknownReference } from '../../test-utils/fixtures/quotePayloads.js'
import {
  buildCommitmentCertificatePayload,
  createCommittedQuote,
  createQuote,
  getLevyRows,
  getQuote,
  getQuoteId,
  insertEmailNotification,
  issueAccessToken,
  sendCommitmentCertificateRequest,
  sendDeleteRequest,
  sendGetRequest,
  sendImpactAssessment,
  uniqueCommitmentUser
} from '../../test-utils/quote-request-helpers.js'
import { routePath } from '../../routes/quote.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

setupImpactAssessorMswServer()

/**
 * What the quotes list says about deleting a committed quote and a quote
 * without a certificate.
 * @param {{ server: import('@hapi/hapi').Server }} params
 * @returns {Promise<{ committed: boolean, uncommitted: boolean }>} each quote's deleteEligible
 */
const loadDeleteEligibility = async ({ server }) => {
  const committedReference = await createCommittedQuote({ server })
  const { reference } = JSON.parse((await createQuote(server)).payload)

  const listResponse = await server.inject({ method: 'GET', url: '/quotes' })
  const deleteEligible = new Map(
    JSON.parse(listResponse.payload).map((quote) => [
      quote.reference,
      quote.deleteEligible
    ])
  )

  return {
    committed: deleteEligible.get(committedReference),
    uncommitted: deleteEligible.get(reference)
  }
}

describe('Delete quote endpoint', () => {
  const getServer = setupTestServer()

  beforeEach(() => {
    mockNotifyClient()
  })

  it('deletes the quote and all joined records', async () => {
    const server = getServer()
    const postResponse = await createQuote(server)
    const { reference } = JSON.parse(postResponse.payload)
    const quoteId = await getQuoteId({ server, reference })

    await sendImpactAssessment({ server, reference })
    await issueAccessToken({ server, reference })
    await insertEmailNotification({
      server,
      quoteId,
      emailType: 'quote_results'
    })

    const response = await sendDeleteRequest({ server, reference })

    expect(response.statusCode).toBe(statusCodes.noContent)

    const [quotes, levies, impacts, tokens, notifications] = await Promise.all([
      server.pg.query('SELECT 1 FROM quotes WHERE id = $1', [quoteId]),
      server.pg.query('SELECT 1 FROM quote_levy_history WHERE quote_id = $1', [
        quoteId
      ]),
      server.pg.query('SELECT 1 FROM quote_edp_impacts WHERE quote_id = $1', [
        quoteId
      ]),
      server.pg.query('SELECT 1 FROM quote_access_tokens WHERE quote_id = $1', [
        quoteId
      ]),
      server.pg.query(
        'SELECT 1 FROM quote_email_notifications WHERE quote_id = $1',
        [quoteId]
      )
    ])

    expect(quotes.rowCount).toBe(0)
    expect(levies.rowCount).toBe(0)
    expect(impacts.rowCount).toBe(0)
    expect(tokens.rowCount).toBe(0)
    expect(notifications.rowCount).toBe(0)
  })

  it('should audit the delete-quote event with the reference only, as the quote creator before request to use', async () => {
    const server = getServer()
    const postResponse = await createQuote(server)
    const { reference } = JSON.parse(postResponse.payload)
    const { quoteCreatorUserId } = await getQuote({
      server: getServer(),
      reference
    })

    await sendDeleteRequest({ server, reference })

    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({
        event: {
          category: 'quote',
          action: 'delete-quote',
          actor: { type: 'user', id: quoteCreatorUserId }
        },
        context: {
          quote: { reference }
        }
      })
    )
  })

  it('should audit the delete-quote event as the user who completed request to use', async () => {
    const server = getServer()
    const postResponse = await createQuote(server)
    const { reference } = JSON.parse(postResponse.payload)
    await sendImpactAssessment({ server, reference })
    await sendCommitmentCertificateRequest({
      server,
      reference,
      payload: buildCommitmentCertificatePayload({
        user: uniqueCommitmentUser()
      })
    })
    const { userId, quoteCreatorUserId } = await getQuote({
      server: getServer(),
      reference
    })

    await sendDeleteRequest({ server, reference })

    expect(userId).not.toBe(quoteCreatorUserId)
    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({
        event: expect.objectContaining({
          actor: { type: 'user', id: userId }
        })
      })
    )
  })

  it('returns 404 when the quote does not exist', async () => {
    const response = await sendDeleteRequest({
      server: getServer(),
      reference: unknownReference
    })

    expect(response.statusCode).toBe(statusCodes.notFound)
  })

  it('returns 400 when the reference format is invalid', async () => {
    const response = await sendDeleteRequest({
      server: getServer(),
      reference: 'not-a-reference'
    })

    expect(response.statusCode).toBe(statusCodes.badRequest)
  })

  it('marks the quote as deletable in the list', async () => {
    const server = getServer()
    const postResponse = await createQuote(server)
    const { reference } = JSON.parse(postResponse.payload)

    const listResponse = await server.inject({ method: 'GET', url: routePath })
    const quotes = JSON.parse(listResponse.payload)
    const quote = quotes.find((item) => item.reference === reference)

    expect(quote.deleteEligible).toBe(true)
  })

  it('deletes a committed quote when committed quotes are not protected', async () => {
    const server = getServer()
    const reference = await createCommittedQuote({ server })

    const response = await sendDeleteRequest({ server, reference })

    expect(response.statusCode).toBe(204)
    expect((await sendGetRequest({ server, reference })).statusCode).toBe(404)
  })

  it('lists a committed quote as deletable when committed quotes are not protected', async () => {
    const eligibility = await loadDeleteEligibility({ server: getServer() })

    expect(eligibility.committed).toBe(true)
  })

  describe('while committed quotes are protected', () => {
    const blockSetting = 'quoteDelete.blockCommittedQuotes'
    const originalBlock = config.get(blockSetting)

    beforeEach(() => {
      config.set(blockSetting, true)
    })

    afterAll(() => {
      config.set(blockSetting, originalBlock)
    })

    it('keeps a quote that has a commitment certificate, with its certificate and its levy rows', async () => {
      const server = getServer()
      const reference = await createCommittedQuote({ server })
      const levyRowsBefore = await getLevyRows({ server, reference })

      const response = await sendDeleteRequest({ server, reference })

      expect(response.statusCode).toBe(409)
      const { commitmentCertificateCreatedAt } = await getQuote({
        server,
        reference
      })
      expect(commitmentCertificateCreatedAt).not.toBeNull()
      expect(levyRowsBefore).not.toEqual([])
      expect(await getLevyRows({ server, reference })).toEqual(levyRowsBefore)
    })

    it('still deletes a quote that has no commitment certificate', async () => {
      const server = getServer()
      const { reference } = JSON.parse((await createQuote(server)).payload)

      const response = await sendDeleteRequest({ server, reference })

      expect(response.statusCode).toBe(204)
      expect((await sendGetRequest({ server, reference })).statusCode).toBe(404)
    })

    it('lists a committed quote as not deletable and another quote as deletable', async () => {
      const eligibility = await loadDeleteEligibility({ server: getServer() })

      expect(eligibility.committed).toBe(false)
      expect(eligibility.uncommitted).toBe(true)
    })
  })
})
