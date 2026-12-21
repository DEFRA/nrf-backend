import { audit } from '@defra/cdp-auditing'

import {
  commitmentCertificateEmailQuoteRow,
  NE_OPERATIONS_TEST_EMAIL_ADDRESS
} from '../../../test-utils/fixtures/emails.js'
import { commitmentLevy } from '../../../test-utils/fixtures/quotePayloads.js'
import {
  INSERT_EMAIL_NOTIFICATION,
  mockNotifyClient,
  mockQuoteEmailDb
} from '../../../test-utils/mock-notify-client.js'
import { onCertificateCreated } from './on-certificate-created.js'
import { dbConnectionError } from '../../../test-utils/fixtures/db-errors.js'
import { mockLogger } from '../../../test-utils/mock-logger.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../../services/send-email/notify-client.js')

vi.mock('../../../common/helpers/logging/logger.js', async () =>
  (await import('../../../test-utils/mock-logger.js')).mockLoggerModule()
)

const { reference: REFERENCE } = commitmentCertificateEmailQuoteRow

describe('onCertificateCreated', () => {
  let db
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
    db = mockQuoteEmailDb(commitmentCertificateEmailQuoteRow)
  })

  const send = () =>
    onCertificateCreated({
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
      commitmentCertificateEmailQuoteRow.user_email,
      NE_OPERATIONS_TEST_EMAIL_ADDRESS
    ])
    expect(quoteReads()).toHaveLength(1)
  })

  it('audits the commitment certificate with the quote read back, before emailing', async () => {
    await send()

    expect(vi.mocked(audit)).toHaveBeenCalledWith({
      event: {
        category: 'quote',
        action: 'create-commitment-certificate',
        actor: { type: 'user', id: commitmentCertificateEmailQuoteRow.user_id }
      },
      context: {
        quote: expect.objectContaining({ reference: REFERENCE })
      }
    })
    expect(vi.mocked(audit).mock.invocationCallOrder[0]).toBeLessThan(
      notifySendEmail.mock.invocationCallOrder[0]
    )
  })

  it('does not audit a quote with auditing turned off, and still emails', async () => {
    db = mockQuoteEmailDb({
      ...commitmentCertificateEmailQuoteRow,
      disable_analytics_audit: true
    })

    await send()

    expect(vi.mocked(audit)).not.toHaveBeenCalled()
    expect(notifySendEmail).toHaveBeenCalledTimes(2)
  })

  it('logs an audit that fails and still sends both emails', async () => {
    vi.mocked(audit).mockImplementation(() => {
      throw new Error('Audit unavailable')
    })

    await expect(send()).resolves.toBeUndefined()

    expect(notifySendEmail).toHaveBeenCalledTimes(2)
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining(
        `Could not audit the commitment certificate of ${REFERENCE}`
      )
    )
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
