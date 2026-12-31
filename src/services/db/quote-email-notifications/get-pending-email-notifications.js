import { TERMINAL_STATUSES } from '../../../common/constants/notify-status.js'

// TERMINAL_STATUSES are hardcoded constants in our own code (not user input),
// so inlining them as SQL literals is safe and keeps the parameter list clean.
// NOTE: the partial index `idx_qen_pending` in changelog/db.changelog-2.7.xml
// duplicates this same list in its WHERE predicate (Postgres rewrote the
// predicate to `notify_send_status` when the column was renamed in 3.2). If you
// add a status here, add a matching changeset that rebuilds that index —
// otherwise Postgres can no longer prove the index predicate implies this
// query's predicate and the poller falls back to a full scan every tick.
const terminalLiterals = TERMINAL_STATUSES.map((status) => `'${status}'`).join(
  ', '
)

/**
 * Return the notification rows the poller still needs to fetch a status for:
 * a notification_id has been recorded (Notify-rejected retries leave it null
 * and are skipped), and status is unknown or not yet terminal, within the
 * lookback window. Ordered oldest-first and capped at `limit` so each run
 * does bounded work.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.limit - maximum rows to return
 * @param {number} params.maxAgeDays - ignore notifications older than this
 * @returns {Promise<Array<{ id: number, notification_id: string }>>}
 */
export const dbGetPendingEmailNotifications = async ({
  db,
  limit,
  maxAgeDays
}) => {
  const { rows } = await db.query(
    `SELECT id, notification_id
       FROM quote_email_notifications
      WHERE notification_id IS NOT NULL
        AND (notify_send_status IS NULL OR notify_send_status NOT IN (${terminalLiterals}))
        AND created_at > now() - ($2 * interval '1 day')
      ORDER BY created_at ASC
      LIMIT $1`,
    [limit, maxAgeDays]
  )
  return rows
}
