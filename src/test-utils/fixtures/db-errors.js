/**
 * A database failure, as node-postgres reports a dropped connection. Call it
 * for a fresh error each time.
 * @returns {Error}
 */
export const dbConnectionError = () => new Error('Connection terminated')
