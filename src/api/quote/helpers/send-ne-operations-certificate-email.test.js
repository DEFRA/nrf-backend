import { config } from '../../../config.js'
import {
  commitmentCertificateEmailQuoteRow,
  expectedNeOperationsCertificateEmail,
  NE_OPERATIONS_CERTIFICATE_EMAIL_TYPE,
  NE_OPERATIONS_TEST_EMAIL_ADDRESS
} from '../../../test-utils/fixtures/emails.js'
import {
  FAILED_NOTIFY_SENDS,
  INSERT_EMAIL_NOTIFICATION,
  mockNotifyClient,
  mockQuoteEmailDb,
  sentNotificationId
} from '../../../test-utils/mock-notify-client.js'
import { mapQuoteRows } from '../../../services/db/quotes/quote-row-mapper.js'
import {
  resendNeOperationsCertificateEmail,
  sendNeOperationsCertificateEmail
} from './send-ne-operations-certificate-email.js'

vi.mock('../../../services/send-email/notify-client.js')

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
}))
vi.mock('../../../common/helpers/logging/logger.js', () => ({
  createLogger: vi.fn(() => mockLogger)
}))

const { id: QUOTE_ID, reference: REFERENCE } =
  commitmentCertificateEmailQuoteRow

const storedQuote = mapQuoteRows([commitmentCertificateEmailQuoteRow])

describe('sendNeOperationsCertificateEmail', () => {
  let db
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
    db = mockQuoteEmailDb(commitmentCertificateEmailQuoteRow)
  })

  const send = () =>
    sendNeOperationsCertificateEmail({ db, reference: REFERENCE })

  it("emails the operations address, not the developer, with the quote's details", async () => {
    await send()

    expect(notifySendEmail).toHaveBeenCalledTimes(1)
    const [templateId, recipient, options] = notifySendEmail.mock.calls[0]
    expect(templateId).toBe(
      config.get('notify.templateIds.commitmentCertificate')
    )
    expect(recipient).toBe(NE_OPERATIONS_TEST_EMAIL_ADDRESS)
    expect(options.reference).toBe(`${REFERENCE}-ne-operations`)
    expect(options.personalisation).toEqual(
      expectedNeOperationsCertificateEmail
    )
  })

  it("shows the quote journey's email when the quote has no signed-in user", async () => {
    const { user_id: _userId, ...rowWithoutUser } =
      commitmentCertificateEmailQuoteRow
    db = mockQuoteEmailDb(rowWithoutUser)

    await send()

    const [, , options] = notifySendEmail.mock.calls[0]
    expect(options.personalisation.content).toContain(
      `Developer email address: ${rowWithoutUser.email_address}\n`
    )
  })

  it('records the notification with the id Notify returns', async () => {
    await send()

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining(INSERT_EMAIL_NOTIFICATION),
      [
        QUOTE_ID,
        await sentNotificationId(notifySendEmail),
        NE_OPERATIONS_CERTIFICATE_EMAIL_TYPE
      ]
    )
  })

  it.each(FAILED_NOTIFY_SENDS)(
    'records the notification without an id and logs when %s',
    async (_description, arrange) => {
      arrange(notifySendEmail)

      await expect(send()).resolves.toBeUndefined()

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining(INSERT_EMAIL_NOTIFICATION),
        [QUOTE_ID, null, NE_OPERATIONS_CERTIFICATE_EMAIL_TYPE]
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
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining(REFERENCE)
    )
  })

  it('sends nothing when the quote is no longer there', async () => {
    db.query.mockResolvedValue({ rows: [] })

    await send()

    expect(notifySendEmail).not.toHaveBeenCalled()
    expect(db.query).toHaveBeenCalledTimes(1)
  })
})

describe('resendNeOperationsCertificateEmail', () => {
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
  })

  it('sends the same email again, with a Notify reference that names the retry', async () => {
    const sent = await resendNeOperationsCertificateEmail({
      quote: storedQuote,
      retryNo: 2
    })

    expect(sent.notificationId).toBe(await sentNotificationId(notifySendEmail))
    const [, recipient, options] = notifySendEmail.mock.calls[0]
    expect(recipient).toBe(NE_OPERATIONS_TEST_EMAIL_ADDRESS)
    expect(options.reference).toBe(`${REFERENCE}-ne-operations-retry-2`)
    expect(options.personalisation).toEqual(
      expectedNeOperationsCertificateEmail
    )
  })

  it.each(FAILED_NOTIFY_SENDS)(
    'returns null and logs when %s',
    async (_description, arrange) => {
      arrange(notifySendEmail)

      await expect(
        resendNeOperationsCertificateEmail({ quote: storedQuote, retryNo: 1 })
      ).resolves.toBeNull()

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.any(Error),
        expect.any(String)
      )
    }
  )
})
