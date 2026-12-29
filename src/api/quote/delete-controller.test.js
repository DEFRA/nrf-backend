import { audit } from '@defra/cdp-auditing'
import { config } from '../../config.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { unknownReference } from '../../test-utils/fixtures/quotePayloads.js'
import { approvedEmailPatterns } from '../../test-utils/fixtures/quoteDelete.js'
import {
  buildCommitmentCertificatePayload,
  createCommittedQuote,
  createQuote,
  getDeleteEligibility,
  getLevyRows,
  getQuote,
  getQuoteId,
  insertEmailNotification,
  issueAccessToken,
  sendCommitmentCertificateRequest,
  sendDeleteRequest,
  sendGetRequest,
  sendImpactAssessment,
  uniqueApprovedEmail,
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

    expect(response.statusCode).toBe(204)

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

    expect(response.statusCode).toBe(404)
  })

  it('returns 400 when the reference format is invalid', async () => {
    const response = await sendDeleteRequest({
      server: getServer(),
      reference: 'not-a-reference'
    })

    expect(response.statusCode).toBe(400)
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
    const eligibility = await getDeleteEligibility({ server: getServer() })

    expect(eligibility.committed).toBe(true)
  })

  it('lets only one of two deletes sent together remove a quote', async () => {
    const server = getServer()
    const { reference } = JSON.parse((await createQuote(server)).payload)

    const responses = await Promise.all([
      sendDeleteRequest({ server, reference }),
      sendDeleteRequest({ server, reference })
    ])

    expect(responses.map((response) => response.statusCode).sort()).toEqual([
      204, 404
    ])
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

    it.each([
      {
        approved: 'original',
        asParams: () => ({ email: uniqueApprovedEmail() })
      },
      {
        approved: 'certificate',
        asParams: () => ({ certificateEmail: uniqueApprovedEmail() })
      }
    ])(
      'deletes a committed quote whose $approved email is an approved internal address',
      async ({ asParams }) => {
        const server = getServer()
        const reference = await createCommittedQuote({ server, ...asParams() })

        const response = await sendDeleteRequest({ server, reference })

        expect(response.statusCode).toBe(204)
        expect((await sendGetRequest({ server, reference })).statusCode).toBe(
          404
        )
      }
    )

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

    it('never deletes a quote that is given a commitment certificate while a delete is under way', async () => {
      const server = getServer()
      const { reference } = JSON.parse((await createQuote(server)).payload)
      await sendImpactAssessment({ server, reference })

      const [deletion, certificate] = await Promise.all([
        sendDeleteRequest({ server, reference }),
        sendCommitmentCertificateRequest({
          server,
          reference,
          payload: buildCommitmentCertificatePayload({
            user: uniqueCommitmentUser()
          })
        })
      ])

      // Either the delete wins and the certificate finds no quote, or the
      // certificate wins and the delete is refused
      expect([
        [204, 404],
        [409, 200]
      ]).toContainEqual([deletion.statusCode, certificate.statusCode])

      if (deletion.statusCode === 204) {
        expect((await sendGetRequest({ server, reference })).statusCode).toBe(
          404
        )
      } else {
        const { commitmentCertificateCreatedAt } = await getQuote({
          server,
          reference
        })
        expect(commitmentCertificateCreatedAt).not.toBeNull()
      }
    })

    it('still deletes a quote that has no commitment certificate', async () => {
      const server = getServer()
      const { reference } = JSON.parse((await createQuote(server)).payload)

      const response = await sendDeleteRequest({ server, reference })

      expect(response.statusCode).toBe(204)
      expect((await sendGetRequest({ server, reference })).statusCode).toBe(404)
    })

    it('lists only a committed quote with no approved email as not deletable', async () => {
      const eligibility = await getDeleteEligibility({ server: getServer() })

      expect(eligibility.committed).toBe(false)
      expect(eligibility.internal).toBe(true)
      expect(eligibility.uncommitted).toBe(true)
    })
  })
})
