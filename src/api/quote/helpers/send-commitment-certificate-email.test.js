import { createNotifyClient } from '../../../services/send-email/notify-client.js'
import { config } from '../../../config.js'
import {
  COMMITMENT_CERTIFICATE_LINK_EMAIL_TYPE,
  commitmentCertificateEmailCommittedQuoteRow,
  commitmentCertificateEmailQuoteRow,
  expectedCommitmentCertificateEmail,
  validCommitmentCertificateEmailInput
} from '../../../test-utils/fixtures/emails.js'
import { commitmentLevy } from '../../../test-utils/fixtures/quotePayloads.js'
import {
  mockNotifyClient,
  sentNotificationId
} from '../../../test-utils/mock-notify-client.js'
import { findLoggedEvent } from '../../../test-utils/logged-event.js'
import { mapQuoteRows } from '../../../services/db/quotes/quote-row-mapper.js'
import {
  CANNOT_SEND,
  committedLevy,
  resendCommitmentCertificateEmail,
  sendCommitmentCertificateEmail
} from './send-commitment-certificate-email.js'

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

// Each reason the email cannot be sent logs under this action; the reason and
// the message say which
const NOT_SENT = 'commitment-certificate-email-not-sent'

// The quote as the retry worker reads it back: a committed row through the
// real mapper
const storedQuote = mapQuoteRows([commitmentCertificateEmailCommittedQuoteRow])

// The two ways a send fails. The first send and a re-send meet them alike.
const FAILED_SENDS = [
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
]

describe('sendCommitmentCertificateEmail', () => {
  let db
  let notifySendEmail

  // One query reads the saved quote back; the other records the notification
  /**
   * @param {import('../../../services/db/quotes/quote-row-mapper.js').QuoteRow} row - the saved quote as its read-back returns it
   * @returns {{ query: Function }}
   */
  const readingBack = (row) => ({
    query: vi.fn((sql) =>
      Promise.resolve(
        sql.includes(INSERT_NOTIFICATION) ? { rows: [] } : { rows: [row] }
      )
    )
  })

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
    db = readingBack(commitmentCertificateEmailQuoteRow)
  })

  const send = () =>
    sendCommitmentCertificateEmail({
      db,
      reference: commitmentCertificateEmailQuoteRow.reference,
      levy: commitmentLevy
    })

  it("emails the Defra ID user's email address through the commitment certificate template", async () => {
    await send()

    expect(notifySendEmail).toHaveBeenCalledTimes(1)
    const [templateId, recipient, options] = notifySendEmail.mock.calls[0]
    expect(templateId).toBe(
      config.get('notify.templateIds.commitmentCertificate')
    )
    expect(recipient).toBe(commitmentCertificateEmailQuoteRow.user_email)
    expect(recipient).not.toBe(commitmentCertificateEmailQuoteRow.email_address)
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

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining(INSERT_NOTIFICATION),
      [
        commitmentCertificateEmailQuoteRow.id,
        await sentNotificationId(notifySendEmail),
        COMMITMENT_CERTIFICATE_LINK_EMAIL_TYPE
      ]
    )
  })

  it('records a failed send and logs the real reason when the quote has no request to use user', async () => {
    // A quote committed before request to use details were recorded
    db = readingBack({ ...commitmentCertificateEmailQuoteRow, user_id: null })

    await send()

    expect(notifySendEmail).not.toHaveBeenCalled()
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining(INSERT_NOTIFICATION),
      [
        commitmentCertificateEmailQuoteRow.id,
        null,
        COMMITMENT_CERTIFICATE_LINK_EMAIL_TYPE
      ]
    )
    const { id, reference } = commitmentCertificateEmailQuoteRow
    expect(findLoggedEvent({ log: mockLogger.warn, action: NOT_SENT })).toEqual(
      [
        { event: { action: NOT_SENT, reason: 'no-request-to-use-user' } },
        `Quote ${reference} (id ${id}) has no request to use user; its commitment certificate email cannot be sent`
      ]
    )
  })

  it.each(FAILED_SENDS)(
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

describe('committedLevy', () => {
  it('reads the levy the request to use committed to, with the stored amounts as numbers', () => {
    expect(committedLevy(storedQuote)).toEqual({
      units: commitmentLevy.units,
      provisionalAmount: commitmentLevy.provisionalAmount,
      inflationAdjustedAmount: commitmentLevy.inflationAdjustedAmount
    })
  })

  it('keeps the provisional and the inflation-adjusted amount apart', () => {
    const quote = {
      edps: [
        {
          levyGbp: {
            units: 12,
            amountExcludingVat: '1234.50',
            amountInflationAdjusted: '9876.75'
          }
        }
      ]
    }

    expect(committedLevy(quote)).toEqual({
      units: 12,
      provisionalAmount: 1234.5,
      inflationAdjustedAmount: 9876.75
    })
  })

  it('is undefined when the quote has no calculation to show', () => {
    expect(committedLevy({ edps: [] })).toBeUndefined()
  })
})

describe('resendCommitmentCertificateEmail', () => {
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
  })

  it('sends the same email again, with a Notify reference that names the retry', async () => {
    await resendCommitmentCertificateEmail({ quote: storedQuote, retryNo: 1 })

    expect(notifySendEmail).toHaveBeenCalledTimes(1)
    const [templateId, recipient, options] = notifySendEmail.mock.calls[0]
    expect(templateId).toBe(
      config.get('notify.templateIds.commitmentCertificate')
    )
    // The re-send goes to the same address as the first email: the Defra ID
    // account's, not the quote journey's
    expect(recipient).toBe(commitmentCertificateEmailQuoteRow.user_email)
    expect(recipient).not.toBe(commitmentCertificateEmailQuoteRow.email_address)
    expect(options.reference).toBe(
      `${commitmentCertificateEmailQuoteRow.reference}-retry-1`
    )
    // Rebuilt from the stored quote, so it is the email the developer first
    // received, not a quote email
    expect(options.personalisation).toEqual(expectedCommitmentCertificateEmail)
  })

  it.each(FAILED_SENDS)(
    'returns null and logs when %s',
    async (_description, arrange) => {
      arrange(notifySendEmail)

      await expect(
        resendCommitmentCertificateEmail({ quote: storedQuote, retryNo: 1 })
      ).resolves.toBeNull()

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.any(Error),
        expect.any(String)
      )
    }
  )

  it.each([
    [
      'no calculation to show',
      { edps: [] },
      'no-levy-calculation',
      'has no levy calculation'
    ],
    [
      'no request to use user',
      { user: null },
      'no-request-to-use-user',
      'has no request to use user'
    ]
  ])(
    'tells the retry worker it cannot be sent and sends nothing when the quote has %s',
    async (_missing, without, reason, cause) => {
      await expect(
        resendCommitmentCertificateEmail({
          quote: { ...storedQuote, ...without },
          retryNo: 1
        })
      ).resolves.toBe(CANNOT_SEND)

      expect(notifySendEmail).not.toHaveBeenCalled()
      const { id, reference } = commitmentCertificateEmailQuoteRow
      expect(
        findLoggedEvent({ log: mockLogger.warn, action: NOT_SENT })
      ).toEqual([
        { event: { action: NOT_SENT, reason } },
        `Quote ${reference} (id ${id}) ${cause}; its commitment certificate email cannot be sent`
      ])
    }
  )
})
