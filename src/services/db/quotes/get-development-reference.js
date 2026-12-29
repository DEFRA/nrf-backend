import { COMMITTED_DEVELOPMENTS_SQL } from './committed-developments-sql.js'

/**
 * The reference to save as the original of a request that amends the named
 * certificate. When that certificate is itself an amendment, this is its
 * original's reference, so every amendment of a development names the same
 * original and the development is counted once towards the capacity held.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.originalNrlReference the certificate the user named
 * @param {number} params.edpId
 * @returns {Promise<string>} the named reference itself when it is an original, or has no certificate in the EDP
 */
export const dbGetDevelopmentReference = async ({
  db,
  originalNrlReference,
  edpId
}) => {
  const { rows } = await db.query(
    `${COMMITTED_DEVELOPMENTS_SQL}
     SELECT development_reference FROM certificate WHERE reference = $2`,
    [edpId, originalNrlReference]
  )
  return rows[0]?.development_reference ?? originalNrlReference
}
