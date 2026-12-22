// Test-side literals: the code reads its own constants, and an expected value
// must not come from them.

/**
 * The status Notify gives a message it will never deliver. The retry worker
 * also writes it for an email it cannot send at all.
 */
export const PERMANENT_FAILURE_NOTIFY_STATUS = 'permanent-failure'

/**
 * The id a mocked Notify client gives an email it accepts.
 */
export const NOTIFY_NOTIFICATION_ID = 'notify-id'
