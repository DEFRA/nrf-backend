/**
 * The value for quotes.lpas. node-postgres would send a plain array as a
 * Postgres array, and JSON.stringify(null) as JSON null, which the column's
 * CHECK rejects, so names not known go in as SQL NULL.
 *
 * @param {string[] | null | undefined} lpaNames
 * @returns {string | null}
 */
export const toLpasColumn = (lpaNames) =>
  lpaNames?.length ? JSON.stringify(lpaNames) : null
