import {
  commitmentCertificateEmailCommittedQuoteRow,
  NE_OPERATIONS_TEST_EMAIL_ADDRESS
} from '../../../test-utils/fixtures/emails.js'
import { commitmentLevy } from '../../../test-utils/fixtures/quotePayloads.js'
import {
  INSERT_EMAIL_NOTIFICATION,
  mockNotifyClient,
  mockQuoteEmailDb
} from '../../../test-utils/mock-notify-client.js'
import { sendCertificateCreatedEmails } from './send-certificate-created-emails.js'
import { dbConnectionError } from '../../../test-utils/fixtures/db-errors.js'
import { mockLogger } from '../../../test-utils/mock-logger.js'

vi.mock('../../../services/send-email/notify-client.js')

vi.mock('../../../common/helpers/logging/logger.js', async () =>
  (await import('../../../test-utils/mock-logger.js')).mockLoggerModule()
)

const { reference: REFERENCE } = commitmentCertificateEmailCommittedQuoteRow

describe('sendCertificateCreatedEmails', () => {
  let db
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
    db = mockQuoteEmailDb(commitmentCertificateEmailCommittedQuoteRow)
  })

  const send = () =>
    sendCertificateCreatedEmails({
      db,
      reference: REFERENCE,
      levy: commitmentLevy
    })

  const quoteReads = () =>
    db.query.mock.calls.filter(
      ([sql]) => !sql.includes(INSERT_EMAIL_NOTIFICATION)
    )

  it('emails the developer, then the operations team, from one read of the quote', async () => {
    await send()

    const recipients = notifySendEmail.mock.calls.map(
      ([, recipient]) => recipient
    )
    // The developer's email follows the Defra ID account that completed the
    // request to use; the operations email goes to the team
    expect(recipients).toEqual([
      commitmentCertificateEmailCommittedQuoteRow.user_email,
      NE_OPERATIONS_TEST_EMAIL_ADDRESS
    ])
    expect(quoteReads()).toHaveLength(1)
  })

  it('logs and sends nothing when the saved quote cannot be read back', async () => {
    db.query.mockRejectedValue(dbConnectionError())

    await expect(send()).resolves.toBeUndefined()

    expect(notifySendEmail).not.toHaveBeenCalled()
    expect(db.query).toHaveBeenCalledTimes(1)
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
