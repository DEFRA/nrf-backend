import { audit } from '@defra/cdp-auditing'
import { statusCodes } from '../../common/constants/status-codes.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { unknownReference } from '../../test-utils/fixtures/quotePayloads.js'
import {
  buildCommitmentCertificatePayload,
  createQuote,
  getQuote,
  getQuoteId,
  insertEmailNotification,
  issueAccessToken,
  sendCommitmentCertificateRequest,
  sendDeleteRequest,
  sendImpactAssessment,
  uniqueCommitmentUser
} from '../../test-utils/quote-request-helpers.js'
import { routePath } from '../../routes/quote.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

setupImpactAssessorMswServer()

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
          internal: false,
          quote: { reference }
        }
      })
    )
  })

  it('should audit the delete-quote event flagged internal when the quote has analytics and audit turned off', async () => {
    const server = getServer()
    const postResponse = await createQuote(server, {
      disableAnalyticsAudit: true
    })
    const { reference } = JSON.parse(postResponse.payload)

    await sendDeleteRequest({ server, reference })

    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({
        event: expect.objectContaining({ action: 'delete-quote' }),
        context: { internal: true, quote: { reference } }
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
          action: 'delete-quote',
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
})
