import { config } from '../../../config.js'
import {
  commitmentCertificateEmailQuoteRow,
  expectedNeOperationsCertificateEmail,
  lpasEmailLine,
  NE_OPERATIONS_CERTIFICATE_EMAIL_TYPE,
  NE_OPERATIONS_TEST_EMAIL_ADDRESS
} from '../../../test-utils/fixtures/emails.js'
import {
  LPAS_NOT_RECORDED,
  QUOTE_LPA_NAMES
} from '../../../test-utils/fixtures/lpas.js'
import {
  failedBoundaryLpasHandler,
  setupImpactAssessorMswServer
} from '../../../test-utils/impact-assessor-handlers.js'
import {
  FAILED_NOTIFY_SENDS,
  INSERT_EMAIL_NOTIFICATION,
  mockNotifyClient,
  mockQuoteEmailDb,
  SAVE_QUOTE_LPAS,
  sentNotificationId
} from '../../../test-utils/mock-notify-client.js'
import { mapQuoteRows } from '../../../services/db/quotes/quote-row-mapper.js'
import {
  resendNeOperationsCertificateEmail,
  sendNeOperationsCertificateEmail
} from './send-ne-operations-certificate-email.js'
import { dbConnectionError } from '../../../test-utils/fixtures/db-errors.js'
import { mockLogger } from '../../../test-utils/mock-logger.js'

vi.mock('../../../services/send-email/notify-client.js')

vi.mock('../../../common/helpers/logging/logger.js', async () =>
  (await import('../../../test-utils/mock-logger.js')).mockLoggerModule()
)

const { id: QUOTE_ID, reference: REFERENCE } =
  commitmentCertificateEmailQuoteRow

const storedQuote = mapQuoteRows([commitmentCertificateEmailQuoteRow])
// A quote whose LPAs were not found when it was saved, and whose names found
// when request to use was completed could not be saved either
const quoteWithoutLpas = mapQuoteRows([
  { ...commitmentCertificateEmailQuoteRow, lpas: null }
])

const mswServer = setupImpactAssessorMswServer()

describe('sendNeOperationsCertificateEmail', () => {
  let db
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
    db = mockQuoteEmailDb(commitmentCertificateEmailQuoteRow)
  })

  const send = (quote = storedQuote) =>
    sendNeOperationsCertificateEmail({ db, quote })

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
    await send(mapQuoteRows([rowWithoutUser]))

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
})

describe('resendNeOperationsCertificateEmail', () => {
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
  })

  it('sends the same email again, with a Notify reference that names the retry', async () => {
    const sent = await resendNeOperationsCertificateEmail({
      db: mockQuoteEmailDb(commitmentCertificateEmailQuoteRow),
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
        resendNeOperationsCertificateEmail({
          db: mockQuoteEmailDb(commitmentCertificateEmailQuoteRow),
          quote: storedQuote,
          retryNo: 1
        })
      ).resolves.toBeNull()

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.any(Error),
        expect.any(String)
      )
    }
  )

  describe('for a quote whose LPAs were never saved', () => {
    const resend = (db) =>
      resendNeOperationsCertificateEmail({
        db,
        quote: quoteWithoutLpas,
        retryNo: 1
      })

    const sentContent = () =>
      notifySendEmail.mock.calls[0][2].personalisation.content

    it('looks the LPAs up again, saves them and sends them', async () => {
      const db = mockQuoteEmailDb(commitmentCertificateEmailQuoteRow)

      await resend(db)

      expect(sentContent()).toContain(lpasEmailLine(QUOTE_LPA_NAMES))
      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining(SAVE_QUOTE_LPAS),
        [QUOTE_ID, JSON.stringify(QUOTE_LPA_NAMES)]
      )
    })

    it('still sends the names found when saving them fails again', async () => {
      await resend(
        mockQuoteEmailDb(commitmentCertificateEmailQuoteRow, {
          saveLpasError: dbConnectionError()
        })
      )

      expect(sentContent()).toContain(lpasEmailLine(QUOTE_LPA_NAMES))
    })

    it('sends the email saying the LPAs were not recorded when the lookup fails', async () => {
      mswServer.use(failedBoundaryLpasHandler())

      await resend(mockQuoteEmailDb(commitmentCertificateEmailQuoteRow))

      expect(sentContent()).toContain(lpasEmailLine(LPAS_NOT_RECORDED))
    })
  })
})
