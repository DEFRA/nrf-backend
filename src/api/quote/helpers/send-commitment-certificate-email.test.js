import { createNotifyClient } from '../../../services/send-email/notify-client.js'
import { config } from '../../../config.js'
import {
  COMMITMENT_CERTIFICATE_LINK_EMAIL_TYPE,
  commitmentCertificateEmailQuoteRow,
  validCommitmentCertificateEmailInput
} from '../../../test-utils/fixtures/emails.js'
import { commitmentLevy } from '../../../test-utils/fixtures/quotePayloads.js'
import { mockNotifyClient } from '../../../test-utils/mock-notify-client.js'
import { sendCommitmentCertificateEmail } from './send-commitment-certificate-email.js'

vi.mock('../../../services/send-email/notify-client.js')

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
}))
vi.mock('../../../common/helpers/logging/logger.js', () => ({
  createLogger: vi.fn(() => mockLogger)
}))

const INSERT_NOTIFICATION = 'INSERT INTO quote_email_notifications'

describe('sendCommitmentCertificateEmail', () => {
  let db
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
    // One query reads the saved quote back; the other records the notification
    db = {
      query: vi.fn((sql) =>
        Promise.resolve(
          sql.includes(INSERT_NOTIFICATION)
            ? { rows: [] }
            : { rows: [commitmentCertificateEmailQuoteRow] }
        )
      )
    }
  })

  const send = () =>
    sendCommitmentCertificateEmail({
      db,
      reference: commitmentCertificateEmailQuoteRow.reference,
      levy: commitmentLevy
    })

  it("emails the quote's email address through the commitment certificate template", async () => {
    await send()

    expect(notifySendEmail).toHaveBeenCalledTimes(1)
    const [templateId, recipient, options] = notifySendEmail.mock.calls[0]
    expect(templateId).toBe(
      config.get('notify.templateIds.commitmentCertificate')
    )
    expect(recipient).toBe(commitmentCertificateEmailQuoteRow.email_address)
    expect(options.reference).toBe(commitmentCertificateEmailQuoteRow.reference)
    // The two placeholders the Notify template declares: no more, no fewer
    expect(Object.keys(options.personalisation).toSorted()).toEqual([
      'content',
      'subject'
    ])
    expect(options.personalisation.content).toContain(
      `[Download your commitment certificate](${validCommitmentCertificateEmailInput.certificateUrl})`
    )
  })

  it('records the notification with the id Notify returns', async () => {
    await send()

    const { data } = await notifySendEmail.mock.results[0].value
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining(INSERT_NOTIFICATION),
      [
        commitmentCertificateEmailQuoteRow.id,
        data.id,
        COMMITMENT_CERTIFICATE_LINK_EMAIL_TYPE
      ]
    )
  })

  it.each([
    [
      'Notify rejects the send',
      (sendEmail) => sendEmail.mockRejectedValue(new Error('Rejected'))
    ],
    [
      'the Notify client cannot be created',
      () => {
        vi.mocked(createNotifyClient).mockImplementation(() => {
          throw new Error('Notify API key is not set')
        })
      }
    ]
  ])(
    'records the notification without an id and logs when %s',
    async (_description, arrange) => {
      arrange(notifySendEmail)

      await expect(send()).resolves.toBeUndefined()

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining(INSERT_NOTIFICATION),
        [
          commitmentCertificateEmailQuoteRow.id,
          null,
          COMMITMENT_CERTIFICATE_LINK_EMAIL_TYPE
        ]
      )
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.any(Error),
        expect.any(String)
      )
    }
  )

  it('logs and sends nothing when the saved quote cannot be read back', async () => {
    db.query.mockRejectedValue(new Error('Connection terminated'))

    await expect(send()).resolves.toBeUndefined()

    expect(notifySendEmail).not.toHaveBeenCalled()
    expect(db.query).toHaveBeenCalledTimes(1)
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining(commitmentCertificateEmailQuoteRow.reference)
    )
  })

  it('sends nothing when the quote is no longer there', async () => {
    db.query.mockResolvedValue({ rows: [] })

    await send()

    expect(notifySendEmail).not.toHaveBeenCalled()
    expect(db.query).toHaveBeenCalledTimes(1)
  })
})
