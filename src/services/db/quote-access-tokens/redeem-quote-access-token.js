/**
 * Why a quote access token could not be redeemed. More than one can be true.
 *
 * @typedef {object} SpentToken
 * @property {boolean} expired issued at least 24 hours ago
 * @property {boolean} used already redeemed
 * @property {boolean} replaced a newer token has been issued for the quote
 */

/**
 * The age is taken from created_at because issuing a newer token overwrites
 * expires_at. Its 24 hours must match the expires_at column default.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.tokenHash
 * @param {number} params.quoteId
 * @returns {Promise<SpentToken | null>} null when the quote has no token with this hash
 */
const findSpentToken = async ({ db, tokenHash, quoteId }) => {
  const { rows } = await db.query(
    `SELECT t.created_at <= now() - interval '24 hours' AS expired,
            t.redeemed_at IS NOT NULL AS used,
            EXISTS (
              SELECT 1
              FROM quote_access_tokens n
              WHERE n.quote_id = t.quote_id
                AND n.created_at > t.created_at
            ) AS replaced
     FROM quote_access_tokens t
     WHERE t.token_hash = $1
       AND t.quote_id   = $2`,
    [tokenHash, quoteId]
  )

  return rows[0] ?? null
}

/**
 * Atomically redeems a quote access token. A token is single-use: redeeming it
 * stamps redeemed_at, so a second attempt (or one after the 24 hour life) fails.
 * The redeemed_at IS NULL guard, rather than a clock comparison, keeps two
 * concurrent redemptions from both succeeding.
 *
 * When redemption fails, a follow-up query finds why a token this quote holds
 * is spent. No row means the token is unknown or belongs to another quote.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.tokenHash
 * @param {number} params.quoteId
 * @returns {Promise<{ redeemed: boolean, spent: SpentToken | null }>} spent is null when redeemed or when the token is unknown
 */
export const dbRedeemQuoteAccessToken = async ({ db, tokenHash, quoteId }) => {
  const { rows } = await db.query(
    `UPDATE quote_access_tokens
     SET redeemed_at = now()
     WHERE token_hash = $1
       AND quote_id   = $2
       AND redeemed_at IS NULL
       AND expires_at > now()
     RETURNING quote_id`,
    [tokenHash, quoteId]
  )

  if (rows.length) {
    return { redeemed: true, spent: null }
  }

  return {
    redeemed: false,
    spent: await findSpentToken({ db, tokenHash, quoteId })
  }
}
