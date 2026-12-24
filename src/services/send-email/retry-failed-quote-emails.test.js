import { retryFailedQuoteEmails } from './retry-failed-quote-emails.js'
import { dbGetRetryableEmailFailures } from '../db/quote-email-notifications/get-retryable-email-failures.js'
import { dbUpdateEmailNotificationForRetry } from '../db/quote-email-notifications/update-email-notification-for-retry.js'
import { dbUpdateEmailNotificationStatus } from '../db/quote-email-notifications/update-email-notification-status.js'
import { dbGetQuoteById } from '../db/quotes/get-quote-by-id.js'
import { QUOTE_LPA_NAMES } from '../../test-utils/fixtures/lpas.js'
import { sendQuoteEmail } from '../../api/quote/helpers/send-quote-email.js'
import { sendRetrieveQuoteEmailWithFreshToken } from '../../api/quote/helpers/send-retrieve-quote-email-with-fresh-token.js'
import {
  EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK,
  EMAIL_TYPE_NE_OPERATIONS_CERTIFICATE,
  EMAIL_TYPE_QUOTE_RESULTS,
  EMAIL_TYPE_RETRIEVE_QUOTE_LINK,
  RETRYABLE_EMAIL_TYPES
} from '../../common/constants/email-type.js'
import { config } from '../../config.js'
import {
  NOTIFY_NOTIFICATION_ID,
  PERMANENT_FAILURE_NOTIFY_STATUS
} from '../../test-utils/fixtures/notify-statuses.js'
import {
  certificateLevy,
  certificateLevyStoredAmounts,
  commitmentUser,
  testEdp
} from '../../test-utils/fixtures/quotePayloads.js'
import {
  mockNotifyClient,
  sentNotificationId
} from '../../test-utils/mock-notify-client.js'
import {
  committedInflationAdjustedAmountText,
  committedLevyAmountText,
  committedUnitsText,
  lpasEmailLine,
  NE_OPERATIONS_TEST_EMAIL_ADDRESS
} from '../../test-utils/fixtures/emails.js'
import { dbConnectionError } from '../../test-utils/fixtures/db-errors.js'
import { mockLogger } from '../../test-utils/mock-logger.js'

vi.mock('./notify-client.js')
vi.mock('../db/quote-email-notifications/get-retryable-email-failures.js')
vi.mock(
  '../db/quote-email-notifications/update-email-notification-for-retry.js'
)
vi.mock('../db/quote-email-notifications/update-email-notification-status.js')
vi.mock('../db/quotes/get-quote-by-id.js')
vi.mock('../../api/quote/helpers/send-quote-email.js')
vi.mock('../../api/quote/helpers/send-retrieve-quote-email-with-fresh-token.js')

vi.mock('../../common/helpers/logging/logger.js', async () =>
  (await import('../../test-utils/mock-logger.js')).mockLoggerModule()
)

// A pooled client whose every `query` resolves with the given lock outcome.
// The worker only inspects the first query's result; the unlock query result is
// unused. `pool.connect` resolves to this client so the session-level advisory
// lock spans the run.
const makePool = (locked = true) => {
  const client = {
    query: vi.fn().mockResolvedValue({ rows: [{ locked }] }),
    release: vi.fn()
  }
  return { pool: { connect: vi.fn().mockResolvedValue(client) }, client }
}

// The quote's current calculation, which is a later one than its certificate
const currentEdps = [
  {
    edpName: testEdp.edpName,
    levyGbp: {
      amountExcludingVat: 1100,
      amountInflationAdjusted: 1122,
      baseAmount: 1000,
      modelVersion: 1,
      units: 5
    }
  }
]

// The calculation the quote's commitment certificate committed to: other figures
const committedEdps = [
  {
    edpId: testEdp.edpId,
    edpName: testEdp.edpName,
    levyGbp: {
      amountExcludingVat: certificateLevyStoredAmounts.amountExcludingVat,
      amountInflationAdjusted:
        certificateLevyStoredAmounts.amountInflationAdjusted,
      baseAmount: certificateLevyStoredAmounts.amountExcludingVat,
      units: certificateLevy.units
    }
  }
]

const makeQuote = (id) => ({
  id,
  reference: `NRF-00000${id}`,
  planningType: 'full-planning-permission',
  housingUnits: 5,
  lpaNames: QUOTE_LPA_NAMES,
  email: { address: 'adeola@example.com' },
  // The account that completed request to use, whose email address differs
  // from the quote's: the certificate email goes to this one
  user: commitmentUser,
  edps: currentEdps,
  commitmentCertificate: null
})

/**
 * A quote that has a commitment certificate, which committed to
 * `committedEdps`; its current calculation is a later one.
 * @param {number} id
 */
const makeCommittedQuote = (id) => ({
  ...makeQuote(id),
  commitmentCertificate: {
    templateVersion: 1,
    expiresOn: '2027-01-01',
    organisationName: null,
    edps: committedEdps
  }
})

/**
 * A quote whose commitment certificate was created before its calculation
 * was saved: it has a certificate, with no calculation committed to show.
 * @param {number} id
 */
const makeCommittedQuoteWithoutRows = (id) => ({
  ...makeQuote(id),
  commitmentCertificate: { edps: [] }
})

describe('retryFailedQuoteEmails', () => {
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
    dbGetQuoteById.mockImplementation(async ({ id }) => makeQuote(id))
    dbUpdateEmailNotificationForRetry.mockResolvedValue(undefined)
    sendQuoteEmail.mockResolvedValue({
      notificationId: NOTIFY_NOTIFICATION_ID,
      sentDateTime: '2026-08-18T00:00:00.000Z'
    })
    sendRetrieveQuoteEmailWithFreshToken.mockResolvedValue({
      notificationId: 'retrieve-notify-id',
      sentDateTime: '2026-08-18T00:00:00.000Z'
    })
  })

  it('claims the lock, re-sends each failed email with a fresh link and attempt-scoped reference, and updates the existing row with the new notification id', async () => {
    const { pool, client } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 100,
        quote_id: 42,
        retry_count: 0,
        email_type: EMAIL_TYPE_QUOTE_RESULTS
      },
      {
        id: 101,
        quote_id: 43,
        retry_count: 3,
        email_type: EMAIL_TYPE_QUOTE_RESULTS
      }
    ])
    sendQuoteEmail
      .mockResolvedValueOnce({
        notificationId: 'notify-id-1',
        sentDateTime: '2026-08-18T00:00:00.000Z'
      })
      .mockResolvedValueOnce({
        notificationId: 'notify-id-2',
        sentDateTime: '2026-08-18T00:00:00.000Z'
      })

    await retryFailedQuoteEmails({ pool })

    const { batchSize, maxRetryAttempts, maxAgeDays } = config.get(
      'notify.retrySendingEmails'
    )
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_try_advisory_lock')
    )
    expect(dbGetRetryableEmailFailures).toHaveBeenCalledWith({
      db: client,
      limit: batchSize,
      maxRetryAttempts,
      maxAgeDays
    })

    expect(sendQuoteEmail).toHaveBeenCalledTimes(2)
    expect(sendQuoteEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientEmailAddress: 'adeola@example.com',
        nrfQuoteReference: 'NRF-0000042',
        emailReference: 'NRF-0000042-retry-1',
        requestToUseLink: expect.stringMatching(
          /\/request-to-use\/enter-nrl-reference\?nrlReference=NRF-0000042$/
        )
      })
    )
    expect(sendQuoteEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        nrfQuoteReference: 'NRF-0000043',
        emailReference: 'NRF-0000043-retry-4'
      })
    )
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 100,
      notificationId: 'notify-id-1'
    })
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 101,
      notificationId: 'notify-id-2'
    })
  })

  it('releases the client and advisory lock in finally', async () => {
    const { pool, client } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([])

    await retryFailedQuoteEmails({ pool })

    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock')
    )
    expect(client.release).toHaveBeenCalled()
  })

  it('skips the tick when another instance holds the lock', async () => {
    const { pool, client } = makePool(false)

    await retryFailedQuoteEmails({ pool })

    expect(dbGetRetryableEmailFailures).not.toHaveBeenCalled()
    expect(sendQuoteEmail).not.toHaveBeenCalled()
    // still releases its own client
    expect(client.release).toHaveBeenCalled()
  })

  it('bumps retry_count without a new notification id when Notify rejects the send, and still runs the rest of the batch', async () => {
    const { pool, client } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 100,
        quote_id: 42,
        retry_count: 0,
        email_type: EMAIL_TYPE_QUOTE_RESULTS
      },
      {
        id: 101,
        quote_id: 43,
        retry_count: 0,
        email_type: EMAIL_TYPE_QUOTE_RESULTS
      }
    ])
    sendQuoteEmail.mockResolvedValueOnce(null).mockResolvedValueOnce({
      notificationId: 'notify-id-2',
      sentDateTime: '2026-08-18T00:00:00.000Z'
    })

    await retryFailedQuoteEmails({ pool })

    expect(sendQuoteEmail).toHaveBeenCalledTimes(2)
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledTimes(2)
    // Notify rejected the first retry -> null notificationId still bumps
    // retry_count via the SQL COALESCE / CASE.
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 100,
      notificationId: null
    })
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 101,
      notificationId: 'notify-id-2'
    })
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ quoteId: 42, retryNo: 1 }),
      expect.any(String)
    )
  })

  it('skips a quote that no longer exists without sending or updating', async () => {
    const { pool } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 100,
        quote_id: 42,
        retry_count: 0,
        email_type: EMAIL_TYPE_QUOTE_RESULTS
      }
    ])
    dbGetQuoteById.mockResolvedValue(null)

    await retryFailedQuoteEmails({ pool })

    expect(sendQuoteEmail).not.toHaveBeenCalled()
    expect(dbUpdateEmailNotificationForRetry).not.toHaveBeenCalled()
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ quoteId: 42 }),
      expect.any(String)
    )
  })

  it('aborts the batch when a quote load fails, so a dead connection wastes no further Notify sends', async () => {
    const { pool } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 100,
        quote_id: 42,
        retry_count: 0,
        email_type: EMAIL_TYPE_QUOTE_RESULTS
      },
      {
        id: 101,
        quote_id: 43,
        retry_count: 0,
        email_type: EMAIL_TYPE_QUOTE_RESULTS
      }
    ])
    dbGetQuoteById.mockRejectedValue(dbConnectionError())

    await retryFailedQuoteEmails({ pool })

    // Row 1's DB read failed -> the connection is presumed dead, so the loop
    // breaks and row 2 is never loaded or sent.
    expect(dbGetQuoteById).toHaveBeenCalledTimes(1)
    expect(sendQuoteEmail).not.toHaveBeenCalled()
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringContaining('quoteId: 42')
    )
  })

  it('re-sends a failed retrieve quote link with a fresh token and updates the existing row with the new notification id', async () => {
    const { pool, client } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 200,
        quote_id: 42,
        retry_count: 0,
        email_type: EMAIL_TYPE_RETRIEVE_QUOTE_LINK
      }
    ])

    await retryFailedQuoteEmails({ pool })

    expect(sendQuoteEmail).not.toHaveBeenCalled()
    expect(sendRetrieveQuoteEmailWithFreshToken).toHaveBeenCalledTimes(1)
    expect(sendRetrieveQuoteEmailWithFreshToken).toHaveBeenCalledWith({
      db: client,
      quote: makeQuote(42)
    })
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 200,
      notificationId: 'retrieve-notify-id'
    })
  })

  it('bumps retry_count without a new notification id when Notify rejects a retrieve quote link retry', async () => {
    const { pool, client } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 200,
        quote_id: 42,
        retry_count: 2,
        email_type: EMAIL_TYPE_RETRIEVE_QUOTE_LINK
      }
    ])
    sendRetrieveQuoteEmailWithFreshToken.mockResolvedValueOnce(null)

    await retryFailedQuoteEmails({ pool })

    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 200,
      notificationId: null
    })
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ quoteId: 42, retryNo: 3 }),
      expect.any(String)
    )
  })

  it('skips a retrieve quote link retry for a quote that no longer exists without issuing a token or sending', async () => {
    const { pool } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 200,
        quote_id: 42,
        retry_count: 0,
        email_type: EMAIL_TYPE_RETRIEVE_QUOTE_LINK
      }
    ])
    dbGetQuoteById.mockResolvedValue(null)

    await retryFailedQuoteEmails({ pool })

    expect(sendRetrieveQuoteEmailWithFreshToken).not.toHaveBeenCalled()
    expect(dbUpdateEmailNotificationForRetry).not.toHaveBeenCalled()
  })

  it('routes a mixed batch to the right sender for each row', async () => {
    const { pool, client } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 100,
        quote_id: 42,
        retry_count: 0,
        email_type: EMAIL_TYPE_QUOTE_RESULTS
      },
      {
        id: 200,
        quote_id: 43,
        retry_count: 0,
        email_type: EMAIL_TYPE_RETRIEVE_QUOTE_LINK
      },
      {
        id: 300,
        quote_id: 44,
        retry_count: 0,
        email_type: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
      }
    ])
    // Only a committed quote has a certificate email to re-send
    dbGetQuoteById.mockImplementation(async ({ id }) =>
      id === 44 ? makeCommittedQuote(id) : makeQuote(id)
    )

    await retryFailedQuoteEmails({ pool })

    expect(sendQuoteEmail).toHaveBeenCalledTimes(1)
    expect(sendQuoteEmail).toHaveBeenCalledWith(
      expect.objectContaining({ nrfQuoteReference: 'NRF-0000042' })
    )
    expect(sendRetrieveQuoteEmailWithFreshToken).toHaveBeenCalledTimes(1)
    expect(sendRetrieveQuoteEmailWithFreshToken).toHaveBeenCalledWith({
      db: client,
      quote: makeQuote(43)
    })
    expect(notifySendEmail).toHaveBeenCalledTimes(1)
    expect(notifySendEmail.mock.calls[0][2].reference).toBe(
      'NRF-0000044-retry-1'
    )
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledTimes(3)
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 100,
      notificationId: NOTIFY_NOTIFICATION_ID
    })
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 200,
      notificationId: 'retrieve-notify-id'
    })
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 300,
      notificationId: await sentNotificationId(notifySendEmail)
    })
  })

  it('re-sends a failed commitment certificate email from the stored quote, and updates the existing row with the new notification id', async () => {
    const { pool, client } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 300,
        quote_id: 42,
        retry_count: 0,
        email_type: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
      }
    ])
    // A committed quote whose later calculation is worth more
    dbGetQuoteById.mockImplementation(async ({ id }) => makeCommittedQuote(id))

    await retryFailedQuoteEmails({ pool })

    // It goes out as the certificate email, never as a quote email, and to the
    // Defra ID account that completed request to use, not the quote's address
    expect(sendQuoteEmail).not.toHaveBeenCalled()
    expect(sendRetrieveQuoteEmailWithFreshToken).not.toHaveBeenCalled()
    expect(notifySendEmail).toHaveBeenCalledTimes(1)
    const [templateId, recipient, options] = notifySendEmail.mock.calls[0]
    expect(templateId).toBe(
      config.get('notify.templateIds.commitmentCertificate')
    )
    expect(recipient).toBe(makeCommittedQuote(42).user.email)
    expect(recipient).not.toBe(makeCommittedQuote(42).email.address)
    expect(options.reference).toBe('NRF-0000042-retry-1')
    // Rebuilt from what the certificate committed to: its amounts and units,
    // not those of the quote's later calculation
    const { content } = options.personalisation
    expect(content).toContain(`${committedLevyAmountText} (plus VAT)`)
    expect(content).toContain(
      `${committedInflationAdjustedAmountText} (plus VAT)`
    )
    expect(content).toContain(`total of ${committedUnitsText} units.`)
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledTimes(1)
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 300,
      notificationId: await sentNotificationId(notifySendEmail)
    })
  })

  /**
   * Runs the worker over one failed quote results email of the stored quote
   * that `makeStoredQuote` builds.
   * @param {(id: number) => import('../db/quotes/quote-row-mapper.js').MappedQuote} makeStoredQuote
   */
  const retryQuoteResultsEmailOf = async (makeStoredQuote) => {
    const { pool } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 301,
        quote_id: 42,
        retry_count: 0,
        email_type: EMAIL_TYPE_QUOTE_RESULTS
      }
    ])
    dbGetQuoteById.mockImplementation(async ({ id }) => makeStoredQuote(id))

    await retryFailedQuoteEmails({ pool })

    return sendQuoteEmail.mock.calls[0][0].edps
  }

  it.each([
    ['the current calculation', 'has no certificate', makeQuote, currentEdps],
    [
      'the calculation the certificate committed to, not a later one',
      'has a certificate',
      makeCommittedQuote,
      committedEdps
    ],
    [
      'the current calculation, since the certificate has none to show',
      'has a certificate created before its calculation was saved',
      makeCommittedQuoteWithoutRows,
      currentEdps
    ]
  ])(
    're-sends a failed quote results email from %s when the stored quote %s',
    async (_shown, _case, makeStoredQuote, expectedEdps) => {
      const edps = await retryQuoteResultsEmailOf(makeStoredQuote)

      expect(edps).toEqual(expectedEdps)
    }
  )

  it('bumps retry_count without a new notification id when Notify rejects a commitment certificate email retry', async () => {
    const { pool, client } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 300,
        quote_id: 42,
        retry_count: 2,
        email_type: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
      }
    ])
    // Only a committed quote has a certificate email to re-send
    dbGetQuoteById.mockImplementation(async ({ id }) => makeCommittedQuote(id))
    notifySendEmail.mockRejectedValue(new Error('Rejected'))

    await retryFailedQuoteEmails({ pool })

    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 300,
      notificationId: null
    })
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { quoteId: 42, retryNo: 3 },
      expect.any(String)
    )
  })

  it('takes a commitment certificate email out of the retry queue for good when its quote has no calculation to show', async () => {
    const { pool, client } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 300,
        quote_id: 42,
        retry_count: 1,
        email_type: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
      }
    ])
    // A certificate created before its calculation was saved: nothing is
    // committed to show
    dbGetQuoteById.mockImplementation(async ({ id }) =>
      makeCommittedQuoteWithoutRows(id)
    )

    await retryFailedQuoteEmails({ pool })

    // Not an attempt: nothing is sent, no budget is spent and Notify is not
    // blamed
    expect(notifySendEmail).not.toHaveBeenCalled()
    expect(dbUpdateEmailNotificationForRetry).not.toHaveBeenCalled()
    expect(dbUpdateEmailNotificationStatus).toHaveBeenCalledWith({
      db: client,
      id: 300,
      status: PERMANENT_FAILURE_NOTIFY_STATUS
    })
    expect(mockLogger.warn).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('Notify rejected')
    )
  })

  it('re-sends a failed Natural England operations email to the operations address, and updates the existing row with the new notification id', async () => {
    const { pool, client } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      {
        id: 500,
        quote_id: 42,
        retry_count: 1,
        email_type: EMAIL_TYPE_NE_OPERATIONS_CERTIFICATE
      }
    ])

    await retryFailedQuoteEmails({ pool })

    expect(sendQuoteEmail).not.toHaveBeenCalled()
    expect(notifySendEmail).toHaveBeenCalledTimes(1)
    const [, recipient, options] = notifySendEmail.mock.calls[0]
    expect(recipient).toBe(NE_OPERATIONS_TEST_EMAIL_ADDRESS)
    expect(options.reference).toBe('NRF-0000042-ne-operations-retry-2')
    expect(options.personalisation.content).toContain(
      `Developer email address: ${makeQuote(42).user.email}`
    )
    expect(options.personalisation.content).toContain(
      lpasEmailLine(QUOTE_LPA_NAMES)
    )
    expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
      db: client,
      id: 500,
      notificationId: await sentNotificationId(notifySendEmail)
    })
  })

  it.each(RETRYABLE_EMAIL_TYPES)(
    're-sends a failed %s email and records the attempt, so no listed type goes untreated',
    async (emailType) => {
      const { pool, client } = makePool(true)
      dbGetRetryableEmailFailures.mockResolvedValue([
        { id: 100, quote_id: 42, retry_count: 0, email_type: emailType }
      ])
      // A committed quote can have failed emails of every type
      dbGetQuoteById.mockImplementation(async ({ id }) =>
        makeCommittedQuote(id)
      )

      await retryFailedQuoteEmails({ pool })

      expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledTimes(1)
      expect(dbUpdateEmailNotificationForRetry).toHaveBeenCalledWith({
        db: client,
        id: 100,
        notificationId: expect.any(String)
      })
    }
  )

  it('leaves a row alone whose email type has no sender, sending nothing', async () => {
    const { pool } = makePool(true)
    dbGetRetryableEmailFailures.mockResolvedValue([
      { id: 400, quote_id: 42, retry_count: 0, email_type: 'unsendable_type' }
    ])

    await retryFailedQuoteEmails({ pool })

    expect(sendQuoteEmail).not.toHaveBeenCalled()
    expect(sendRetrieveQuoteEmailWithFreshToken).not.toHaveBeenCalled()
    expect(notifySendEmail).not.toHaveBeenCalled()
    expect(dbGetQuoteById).not.toHaveBeenCalled()
    expect(dbUpdateEmailNotificationForRetry).not.toHaveBeenCalled()
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { quoteId: 42, emailType: 'unsendable_type' },
      expect.any(String)
    )
  })

  it('still releases the client when the advisory-unlock query rejects', async () => {
    const { pool, client } = makePool(true)
    client.query.mockImplementation(async (sql) => {
      if (sql.includes('pg_advisory_unlock')) {
        throw dbConnectionError()
      }
      return { rows: [{ locked: true }] }
    })
    dbGetRetryableEmailFailures.mockResolvedValue([])

    await retryFailedQuoteEmails({ pool })

    // The dead client is released with the error so pg-pool destroys it rather
    // than returning it to the pool for reuse.
    expect(client.release).toHaveBeenCalledWith(expect.any(Error))
  })
})
