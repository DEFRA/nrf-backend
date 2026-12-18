import { INVALID_EMAIL } from '../../test-utils/fixtures/emails.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { config } from '../../config.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import {
  unknownReference,
  validEdpsPayload
} from '../../test-utils/fixtures/quotePayloads.js'
import {
  createQuote,
  issueAccessToken,
  sendPatchRequest,
  sendCommitmentCertificateRequest,
  redeemToken,
  sendEmailQuoteLinkRequest,
  getAccessTokenRowsForReference,
  getEmailNotificationRowsForReference,
  tokenFromLastEmail
} from '../../test-utils/quote-request-helpers.js'
import { levyEndpointHandler } from '../../test-utils/levy-endpoint.js'
import { setupMswServer } from '../../test-utils/setup-msw-server.js'

vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

const OWNER_EMAIL = 'developer@housebuilder.com'
const OTHER_EMAIL = 'someone.else@example.com'
const RETRIEVE_EMAIL_TYPE = 'retrieve_quote_link'
const MATCHED_NOT_COMMITTED = { matched: true, committed: false }

describe('Email quote link endpoint', () => {
  setupMswServer(levyEndpointHandler())

  const getServer = setupTestServer()
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
  })

  const createQuoteReference = async () => {
    const postResponse = await createQuote(getServer())
    // Creating the quote sends the quote results email
    notifySendEmail.mockClear()
    return JSON.parse(postResponse.payload).reference
  }

  const emailQuoteLink = (params) =>
    sendEmailQuoteLinkRequest({ server: getServer(), ...params })

  describe('when the reference and email match a quote', () => {
    it('reports a match and emails a magic link using the retrieve template', async () => {
      const reference = await createQuoteReference()

      const response = await emailQuoteLink({ reference, email: OWNER_EMAIL })

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(JSON.parse(response.payload)).toEqual(MATCHED_NOT_COMMITTED)
      expect(notifySendEmail).toHaveBeenCalledTimes(1)
      const [templateId, recipient, options] = notifySendEmail.mock.calls[0]
      expect(templateId).toBe(config.get('notify.templateIds.retrieveQuote'))
      expect(recipient).toBe(OWNER_EMAIL)
      // The two placeholders the Notify template declares: no more, no fewer
      expect(Object.keys(options.personalisation).toSorted()).toEqual([
        'content',
        'subject'
      ])
      expect(options.personalisation.content).toContain(
        `/request-to-use/retrieve/${reference}/`
      )
      expect(options.personalisation.content).toContain(
        `NRL reference: ${reference}`
      )
    })

    it('matches the email ignoring case', async () => {
      const reference = await createQuoteReference()

      const response = await emailQuoteLink({
        reference,
        email: OWNER_EMAIL.toUpperCase()
      })

      expect(JSON.parse(response.payload)).toEqual(MATCHED_NOT_COMMITTED)
    })

    it('issues a single-use token that the emailed link redeems once', async () => {
      const reference = await createQuoteReference()

      await emailQuoteLink({ reference, email: OWNER_EMAIL })
      const token = tokenFromLastEmail(notifySendEmail)
      const params = { server: getServer(), reference, token }

      expect((await redeemToken(params)).accessStatus).toBe('valid')
      expect((await redeemToken(params)).accessStatus).toBe('expired')
    })

    it('expires an earlier token and records a retrieve notification', async () => {
      const reference = await createQuoteReference()
      const earlierToken = await issueAccessToken({
        server: getServer(),
        reference
      })

      await emailQuoteLink({ reference, email: OWNER_EMAIL })

      const tokens = await getAccessTokenRowsForReference({
        server: getServer(),
        reference
      })
      expect(tokens).toHaveLength(2)
      expect(
        tokens.filter((t) => new Date(t.expires_at) > new Date())
      ).toHaveLength(1)
      expect(
        (
          await redeemToken({
            server: getServer(),
            reference,
            token: earlierToken
          })
        ).accessStatus
      ).toBe('expired')
      const notifications = await getEmailNotificationRowsForReference({
        server: getServer(),
        reference
      })
      expect(notifications.map((n) => n.email_type)).toContain(
        RETRIEVE_EMAIL_TYPE
      )
    })

    it('responds as if the email was sent when Notify rejects it, so a match is not revealed', async () => {
      const reference = await createQuoteReference()
      notifySendEmail.mockRejectedValue(new Error('rejected'))

      const response = await emailQuoteLink({ reference, email: OWNER_EMAIL })

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(JSON.parse(response.payload)).toEqual(MATCHED_NOT_COMMITTED)
    })

    it('records the failed send without a Notify id so it can be retried', async () => {
      const reference = await createQuoteReference()
      notifySendEmail.mockRejectedValue(new Error('rejected'))

      await emailQuoteLink({ reference, email: OWNER_EMAIL })

      const notifications = await getEmailNotificationRowsForReference({
        server: getServer(),
        reference
      })
      expect(
        notifications.filter((n) => n.email_type === RETRIEVE_EMAIL_TYPE)
      ).toEqual([
        expect.objectContaining({
          email_type: RETRIEVE_EMAIL_TYPE,
          notification_id: null
        })
      ])
    })
  })

  describe('when the reference and email match a committed quote', () => {
    const createCommittedQuoteReference = async () => {
      const reference = await createQuoteReference()
      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: validEdpsPayload
      })
      await sendCommitmentCertificateRequest({ server: getServer(), reference })
      return reference
    }

    it('reports a committed match and sends no magic link', async () => {
      const reference = await createCommittedQuoteReference()

      const response = await emailQuoteLink({ reference, email: OWNER_EMAIL })

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(JSON.parse(response.payload)).toEqual({
        matched: true,
        committed: true
      })
      const notifications = await getEmailNotificationRowsForReference({
        server: getServer(),
        reference
      })
      expect(notifications.map((n) => n.email_type)).not.toContain(
        RETRIEVE_EMAIL_TYPE
      )
    })

    it('reports no match when the email is not the owner, so the commitment is not revealed', async () => {
      const reference = await createCommittedQuoteReference()

      const response = await emailQuoteLink({
        reference,
        email: OTHER_EMAIL
      })

      expect(JSON.parse(response.payload)).toEqual({
        matched: false,
        committed: false
      })
    })
  })

  describe('when nothing matches', () => {
    it.each([
      ['the email is not the quote owner', OTHER_EMAIL],
      ['the reference does not exist', OWNER_EMAIL]
    ])('reports no match and sends nothing when %s', async (name, email) => {
      const reference =
        name === 'the reference does not exist'
          ? unknownReference
          : await createQuoteReference()

      const response = await emailQuoteLink({ reference, email })

      expect(response.statusCode).toBe(statusCodes.ok)
      expect(JSON.parse(response.payload)).toEqual({
        matched: false,
        committed: false
      })
      expect(notifySendEmail).not.toHaveBeenCalled()
      if (reference !== unknownReference) {
        const tokens = await getAccessTokenRowsForReference({
          server: getServer(),
          reference
        })
        expect(tokens).toHaveLength(0)
      }
    })
  })

  it.each([
    ['the reference format is invalid', 'INVALID', OWNER_EMAIL],
    ['the email format is invalid', unknownReference, INVALID_EMAIL],
    ['the email is missing', unknownReference, undefined]
  ])('returns 400 when %s', async (_name, reference, email) => {
    const response = await emailQuoteLink({ reference, email })

    expect(response.statusCode).toBe(statusCodes.badRequest)
  })
})
