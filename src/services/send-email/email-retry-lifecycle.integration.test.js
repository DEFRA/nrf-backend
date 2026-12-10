import { randomUUID } from 'node:crypto'

import { createNotifyClient } from './notify-client.js'
import { config } from '../../config.js'
import { sendRetrieveQuoteEmailWithFreshToken } from '../../api/quote/helpers/send-retrieve-quote-email-with-fresh-token.js'
import { dbGetPendingEmailNotifications } from '../db/quote-email-notifications/get-pending-email-notifications.js'
import { dbGetRetryableEmailFailures } from '../db/quote-email-notifications/get-retryable-email-failures.js'
import { dbUpdateEmailNotificationForRetry } from '../db/quote-email-notifications/update-email-notification-for-retry.js'
import { dbUpdateEmailNotificationStatus } from '../db/quote-email-notifications/update-email-notification-status.js'
import { dbGetQuote } from '../db/quotes/get-quote.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import {
  createQuote,
  getQuoteId,
  insertEmailNotification,
  redeemToken,
  sendEmailQuoteLinkRequest,
  tokenFromLastEmail
} from '../../test-utils/quote-request-helpers.js'
import {
  EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK,
  EMAIL_TYPE_RETRIEVE_QUOTE_LINK
} from '../../common/constants/email-type.js'
import { RETRYABLE_DELIVERY_STATUSES } from '../../common/constants/notify-status.js'

vi.mock('./notify-client.js')
vi.mock('../sns/publish-event.js')

const OWNER_EMAIL = 'developer@housebuilder.com'

const getServer = setupTestServer()

// Integration files run in parallel against one database. Retryable-failure
// rows are shared global state (the worker selects them across all quotes), so
// every suite that stages or sweeps them takes this lock: this file while it
// holds a staged failure, get-retryable-email-failures.test.js around its
// opening sweep. The worker itself is covered by unit tests; this file drives
// the same per-row calls the worker makes, on one locked client.
const FIXTURE_LOCK =
  "pg_advisory_xact_lock(hashtext('nrf-retryable-email-fixture'))"

describe('retrieve quote link retry lifecycle with a real database', () => {
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = vi
      .fn()
      .mockImplementation(async () => ({ data: { id: randomUUID() } }))
    vi.mocked(createNotifyClient).mockReturnValue({
      sendEmail: notifySendEmail
    })
  })

  it('retries a failed retrieve quote link with a fresh usable token', async () => {
    const server = getServer()
    const { reference } = JSON.parse((await createQuote(server)).payload)
    await sendEmailQuoteLinkRequest({ server, reference, email: OWNER_EMAIL })

    const client = await server.pg.connect()
    let initial
    let notificationId
    try {
      await client.query('BEGIN')
      await client.query(`SELECT ${FIXTURE_LOCK}`)

      // the poller reports a retryable failure for the initial send
      const rows = (
        await client.query(
          `SELECT n.* FROM quote_email_notifications n
             JOIN quotes q ON q.id = n.quote_id
            WHERE q.reference = $1 AND n.email_type = $2`,
          [reference, EMAIL_TYPE_RETRIEVE_QUOTE_LINK]
        )
      ).rows
      initial = rows[0]
      await dbUpdateEmailNotificationStatus({
        db: client,
        id: initial.id,
        status: 'temporary-failure'
      })

      // the retry worker's two per-row calls, on the same locked client
      const { batchSize, maxRetryAttempts, maxAgeDays } = config.get(
        'notify.retrySendingEmails'
      )
      const failed = await dbGetRetryableEmailFailures({
        db: client,
        limit: batchSize,
        maxRetryAttempts,
        maxAgeDays
      })
      const mine = failed.find((r) => r.id === initial.id)
      expect(mine).toMatchObject({
        quote_id: initial.quote_id,
        email_type: EMAIL_TYPE_RETRIEVE_QUOTE_LINK
      })

      const quote = await dbGetQuote({ db: client, reference })
      const emailResult = await sendRetrieveQuoteEmailWithFreshToken({
        db: client,
        quote
      })
      notificationId = emailResult.notificationId
      await dbUpdateEmailNotificationForRetry({
        db: client,
        id: initial.id,
        notificationId
      })
      // the poller then reports the retry as delivered
      await dbUpdateEmailNotificationStatus({
        db: client,
        id: initial.id,
        status: 'delivered'
      })

      await client.query('COMMIT')
    } finally {
      client.release()
    }

    // the retry send went out on the retrieve template with a fresh token
    expect(notifySendEmail).toHaveBeenCalledTimes(2)
    const retryOptions = notifySendEmail.mock.calls.at(-1)[2]
    const retryToken = tokenFromLastEmail(notifySendEmail)
    expect(retryOptions.personalisation.content).toContain(
      `NRL reference: ${reference}`
    )
    expect(
      (await redeemToken({ server, reference, token: retryToken })).accessStatus
    ).toBe('valid')

    const quote = await dbGetQuote({ db: server.pg, reference })
    const notification = quote.emailNotifications.find(
      (n) => n.emailType === EMAIL_TYPE_RETRIEVE_QUOTE_LINK
    )
    expect(notification.sendRetryCount).toBe(1)
    expect(notification.notificationId).toBe(notificationId)
    expect(notification.notifySendStatus).toBe('delivered')
  })
})

describe('commitment certificate email rows with a real database', () => {
  // Both selections are oldest first with a limit, and the shared database
  // holds rows from other suites, so ask for all of them before looking for ours
  const EVERY_ROW = 1_000_000

  /**
   * Creates a quote, then calls `run` with a client inside a transaction that
   * holds the fixture lock. Nothing is committed, so rows the callback stages
   * are never visible to the suites that sweep retryable failures.
   *
   * @param {(args: { db: import('../../common/helpers/postgres.js').Db, quoteId: number }) => Promise<void>} run - the staging and the assertions
   */
  const inLockedTransaction = async (run) => {
    const server = getServer()
    const { reference } = JSON.parse((await createQuote(server)).payload)
    const quoteId = await getQuoteId({ server, reference })
    const client = await server.pg.connect()
    try {
      await client.query('BEGIN')
      await client.query(`SELECT ${FIXTURE_LOCK}`)
      await run({ db: client, quoteId })
    } finally {
      // Also runs when an assertion failed, so no transaction or lock is left open
      let rollbackError
      try {
        await client.query('ROLLBACK')
      } catch (error) {
        rollbackError = error
      }
      client.release(rollbackError)
    }
  }

  it('are never picked up for retry, whether Notify rejected the send or failed to deliver it', async () => {
    const { maxRetryAttempts, maxAgeDays } = config.get(
      'notify.retrySendingEmails'
    )

    await inLockedTransaction(async ({ db, quoteId }) => {
      const certificateEmail = {
        db,
        quoteId,
        emailType: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
      }
      const rejectedByNotify = await insertEmailNotification({
        ...certificateEmail,
        notificationId: null
      })
      // The row the email type list keeps out: a retryable status alone is
      // not enough, which is what stops it going out again as a quote email
      const failedDelivery = await insertEmailNotification({
        ...certificateEmail,
        status: RETRYABLE_DELIVERY_STATUSES[0]
      })
      const retrieveLink = await insertEmailNotification({
        db,
        quoteId,
        emailType: EMAIL_TYPE_RETRIEVE_QUOTE_LINK,
        status: RETRYABLE_DELIVERY_STATUSES[0]
      })

      const selectedForRetry = await dbGetRetryableEmailFailures({
        db,
        limit: EVERY_ROW,
        maxRetryAttempts,
        maxAgeDays
      })

      const staged = [rejectedByNotify, failedDelivery, retrieveLink]
      expect(
        selectedForRetry
          .filter((row) => staged.includes(row.id))
          .map((row) => row.id)
      ).toEqual([retrieveLink])
    })
  })

  it('are tracked by the status poller once sent, and skipped when Notify rejected the send', async () => {
    const { maxAgeDays } = config.get('notify.retrySendingEmails')

    await inLockedTransaction(async ({ db, quoteId }) => {
      const rejectedByNotify = await insertEmailNotification({
        db,
        quoteId,
        emailType: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK,
        notificationId: null
      })
      const sent = await insertEmailNotification({
        db,
        quoteId,
        emailType: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
      })

      const pending = await dbGetPendingEmailNotifications({
        db,
        limit: EVERY_ROW,
        maxAgeDays
      })

      const pendingIds = pending.map((row) => row.id)
      expect(pendingIds).toContain(sent)
      expect(pendingIds).not.toContain(rejectedByNotify)
    })
  })
})
