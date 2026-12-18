import { config } from '../../config.js'
import {
  CANNOT_SEND,
  resendCommitmentCertificateEmail
} from '../../api/quote/helpers/send-commitment-certificate-email.js'
import { sendRetrieveQuoteEmailWithFreshToken } from '../../api/quote/helpers/send-retrieve-quote-email-with-fresh-token.js'
import { dbGetPendingEmailNotifications } from '../db/quote-email-notifications/get-pending-email-notifications.js'
import { dbGetRetryableEmailFailures } from '../db/quote-email-notifications/get-retryable-email-failures.js'
import { dbUpdateEmailNotificationForRetry } from '../db/quote-email-notifications/update-email-notification-for-retry.js'
import { dbUpdateEmailNotificationStatus } from '../db/quote-email-notifications/update-email-notification-status.js'
import { dbGetQuote } from '../db/quotes/get-quote.js'
import { dbGetQuoteById } from '../db/quotes/get-quote-by-id.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { PERMANENT_FAILURE_NOTIFY_STATUS } from '../../test-utils/fixtures/notify-statuses.js'
import { validEdpsPayload } from '../../test-utils/fixtures/quotePayloads.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import {
  buildCommitmentCertificatePayload,
  createQuote,
  getEmailNotificationRowsForReference,
  getQuoteId,
  insertEmailNotification,
  redeemToken,
  sendCommitmentCertificateRequest,
  sendEmailQuoteLinkRequest,
  sendPatchRequest,
  tokenFromLastEmail,
  uniqueCommitmentUser
} from '../../test-utils/quote-request-helpers.js'
import {
  EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK,
  EMAIL_TYPE_RETRIEVE_QUOTE_LINK
} from '../../common/constants/email-type.js'
import { RETRYABLE_DELIVERY_STATUSES } from '../../common/constants/notify-status.js'
import { levyEndpointHandler } from '../../test-utils/levy-endpoint.js'
import { setupMswServer } from '../../test-utils/setup-msw-server.js'

vi.mock('./notify-client.js')
vi.mock('../sns/publish-event.js')

const OWNER_EMAIL = 'developer@housebuilder.com'

setupMswServer(levyEndpointHandler())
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
    notifySendEmail = mockNotifyClient()
  })

  it('retries a failed retrieve quote link with a fresh usable token', async () => {
    const server = getServer()
    const { reference } = JSON.parse((await createQuote(server)).payload)
    // Creating the quote sends the quote results email
    notifySendEmail.mockClear()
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

  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
  })

  /**
   * Creates a quote, lets `prepare` give that quote what the test needs, then
   * calls `run` with a client inside a transaction that holds the fixture
   * lock. Nothing `run` stages is committed, so its rows are never visible to
   * the suites that sweep retryable failures.
   *
   * @param {object} params
   * @param {(args: { db: import('../../common/helpers/postgres.js').Db, quoteId: number, reference: string }) => Promise<void>} params.run - the staging and the assertions
   * @param {(reference: string) => Promise<void>} [params.prepare] - runs on the created quote, before the transaction opens
   */
  const inLockedTransaction = async ({ run, prepare }) => {
    const server = getServer()
    const { reference } = JSON.parse((await createQuote(server)).payload)
    await prepare?.(reference)
    const quoteId = await getQuoteId({ server, reference })
    const client = await server.pg.connect()
    try {
      await client.query('BEGIN')
      await client.query(`SELECT ${FIXTURE_LOCK}`)
      await run({ db: client, quoteId, reference })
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

  /**
   * A quote with results whose request to use has been submitted, which is
   * what records the certificate email's row.
   * @param {import('@hapi/hapi').Server} server
   * @param {string} reference
   * @returns {Promise<void>}
   */
  const prepareCommittedQuote = async (server, reference) => {
    await sendPatchRequest({ server, reference, payload: validEdpsPayload })
    const response = await sendCommitmentCertificateRequest({
      server,
      reference,
      payload: buildCommitmentCertificatePayload({
        user: uniqueCommitmentUser()
      })
    })
    expect(response.statusCode).toBe(200)
  }

  /**
   * The row the request to use recorded for the certificate email it sent,
   * read back through the API.
   * @param {object} params
   * @param {import('@hapi/hapi').Server} params.server
   * @param {string} params.reference
   * @returns {Promise<{ id: number }>} that row, as the API lists a quote's emails
   */
  const certificateEmailRow = async ({ server, reference }) => {
    const rows = await getEmailNotificationRowsForReference({
      server,
      reference
    })
    return rows.find(
      (row) => row.email_type === EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
    )
  }

  /**
   * The retry queue for one client, narrowed to one row: empty once that row
   * has left it.
   * @param {import('../../common/helpers/postgres.js').Db} db
   * @param {number} rowId - quote_email_notifications.id of the row
   * @returns {Promise<Array<{ retry_count: number }>>} the row's entry, or none
   */
  const selectedForRetry = async (db, rowId) => {
    const { maxRetryAttempts, maxAgeDays } = config.get(
      'notify.retrySendingEmails'
    )
    const selected = await dbGetRetryableEmailFailures({
      db,
      limit: EVERY_ROW,
      maxRetryAttempts,
      maxAgeDays
    })
    return selected.filter((row) => row.id === rowId)
  }

  it.each(RETRYABLE_DELIVERY_STATUSES)(
    'are picked up for retry once Notify reports the email as %s, but not when it rejected the send',
    async (status) => {
      const { maxRetryAttempts, maxAgeDays } = config.get(
        'notify.retrySendingEmails'
      )

      await inLockedTransaction({
        run: async ({ db, quoteId }) => {
          const certificateEmail = {
            db,
            quoteId,
            emailType: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
          }
          const rejectedByNotify = await insertEmailNotification({
            ...certificateEmail,
            notificationId: null
          })
          // A retryable status is what makes a row retryable: without one a
          // send Notify rejected has no status for the worker to act on
          const failedDelivery = await insertEmailNotification({
            ...certificateEmail,
            status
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
          const selectedIds = selectedForRetry
            .filter((row) => staged.includes(row.id))
            .map((row) => row.id)
          // Rows staged in one transaction share a created_at, so their order is not fixed
          expect(selectedIds).toHaveLength(2)
          expect(selectedIds).toEqual(
            expect.arrayContaining([failedDelivery, retrieveLink])
          )
        }
      })
    }
  )

  it.each(RETRYABLE_DELIVERY_STATUSES)(
    'are re-sent from the stored quote after Notify reports the email as %s, and left alone once one is delivered',
    async (status) => {
      const server = getServer()

      await inLockedTransaction({
        run: async ({ db, quoteId, reference }) => {
          // The row the request to use recorded for the email it sent
          const certificateEmail = await certificateEmailRow({
            server,
            reference
          })

          // the poller reports a retryable failure for the email the request to use sent
          await dbUpdateEmailNotificationStatus({
            db,
            id: certificateEmail.id,
            status
          })
          const failed = await selectedForRetry(db, certificateEmail.id)
          expect(failed).toHaveLength(1)

          // the retry worker's per-row calls, on the same locked client
          const quote = await dbGetQuoteById({ db, id: quoteId })
          const emailResult = await resendCommitmentCertificateEmail({
            quote,
            retryNo: failed[0].retry_count + 1
          })
          await dbUpdateEmailNotificationForRetry({
            db,
            id: certificateEmail.id,
            notificationId: emailResult.notificationId
          })
          // the poller then reports the re-send as delivered
          await dbUpdateEmailNotificationStatus({
            db,
            id: certificateEmail.id,
            status: 'delivered'
          })

          expect(await selectedForRetry(db, certificateEmail.id)).toEqual([])
          const stored = await dbGetQuoteById({ db, id: quoteId })
          expect(
            stored.emailNotifications.find(
              (n) => n.emailType === EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
            )
          ).toMatchObject({
            sendRetryCount: 1,
            notificationId: emailResult.notificationId,
            notifySendStatus: 'delivered'
          })

          // The last send is the re-send. It is the email the request to use
          // sent all over again: to the same address, the Defra ID account's,
          // with the same content, so built from the levy that request
          // committed to and not from the quote journey's earlier figures, and
          // not a quote email
          const [templateId, recipient, resent] =
            notifySendEmail.mock.calls.at(-1)
          const [, , firstSend] = notifySendEmail.mock.calls.find(
            ([sentTemplateId, , options]) =>
              sentTemplateId ===
                config.get('notify.templateIds.commitmentCertificate') &&
              options.reference === quote.reference
          )
          expect(templateId).toBe(
            config.get('notify.templateIds.commitmentCertificate')
          )
          expect(recipient).toBe(quote.user.email)
          expect(recipient).not.toBe(quote.email.address)
          expect(resent.reference).toBe(`${quote.reference}-retry-1`)
          expect(resent.personalisation).toEqual(firstSend.personalisation)
        },
        prepare: (reference) => prepareCommittedQuote(server, reference)
      })
    }
  )

  it('leave the retry queue for good when the quote has no calculation to show', async () => {
    const server = getServer()

    await inLockedTransaction({
      run: async ({ db, quoteId, reference }) => {
        // The row the request to use recorded for the email it sent
        const certificateEmail = await certificateEmailRow({
          server,
          reference
        })

        // the poller reports a retryable failure for the email the request to use sent
        await dbUpdateEmailNotificationStatus({
          db,
          id: certificateEmail.id,
          status: RETRYABLE_DELIVERY_STATUSES[0]
        })
        expect(await selectedForRetry(db, certificateEmail.id)).toHaveLength(1)

        // the retry worker's per-row calls, on the same locked client, for a
        // quote whose calculation has gone: nothing is sent and no budget is
        // spent
        const sendsBefore = notifySendEmail.mock.calls.length
        const storedQuote = await dbGetQuoteById({ db, id: quoteId })
        const emailResult = await resendCommitmentCertificateEmail({
          quote: { ...storedQuote, edps: [] },
          retryNo: 1
        })
        expect(emailResult).toBe(CANNOT_SEND)
        expect(notifySendEmail).toHaveBeenCalledTimes(sendsBefore)
        await dbUpdateEmailNotificationStatus({
          db,
          id: certificateEmail.id,
          status: PERMANENT_FAILURE_NOTIFY_STATUS
        })

        expect(await selectedForRetry(db, certificateEmail.id)).toEqual([])
        const stored = await dbGetQuoteById({ db, id: quoteId })
        expect(
          stored.emailNotifications.find(
            (n) => n.emailType === EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK
          )
        ).toMatchObject({
          sendRetryCount: 0,
          notifySendStatus: PERMANENT_FAILURE_NOTIFY_STATUS
        })
      },
      prepare: (reference) => prepareCommittedQuote(server, reference)
    })
  })

  it.each([
    ['Notify reports a permanent failure', PERMANENT_FAILURE_NOTIFY_STATUS, 0],
    [
      'the retry budget is spent',
      'temporary-failure',
      config.get('notify.retrySendingEmails.maxRetryAttempts')
    ]
  ])('are left alone when %s', async (_case, status, retryCount) => {
    const { maxRetryAttempts, maxAgeDays } = config.get(
      'notify.retrySendingEmails'
    )

    await inLockedTransaction({
      run: async ({ db, quoteId }) => {
        const leftAlone = await insertEmailNotification({
          db,
          quoteId,
          emailType: EMAIL_TYPE_COMMITMENT_CERTIFICATE_LINK,
          status,
          retryCount
        })

        const selectedForRetry = await dbGetRetryableEmailFailures({
          db,
          limit: EVERY_ROW,
          maxRetryAttempts,
          maxAgeDays
        })

        expect(selectedForRetry.map((row) => row.id)).not.toContain(leftAlone)
      }
    })
  })

  it('are tracked by the status poller once sent, and skipped when Notify rejected the send', async () => {
    const { maxAgeDays } = config.get('notify.retrySendingEmails')

    await inLockedTransaction({
      run: async ({ db, quoteId }) => {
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
      }
    })
  })
})
