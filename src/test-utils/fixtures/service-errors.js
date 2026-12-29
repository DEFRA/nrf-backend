/**
 * An audit failure, as a mocked `audit` throws it. Call it for a fresh error
 * each time.
 * @returns {Error}
 */
export const auditUnavailableError = () => new Error('Audit unavailable')

/**
 * A Notify failure, as a mocked send rejects with it. Call it for a fresh
 * error each time.
 * @returns {Error}
 */
export const notifyRejectedError = () => new Error('Notify rejected the send')
