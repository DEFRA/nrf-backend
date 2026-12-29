import { createLogger } from '../../../common/helpers/logging/logger.js'
import { dbSaveQuoteLpas } from '../../../services/db/quotes/save-quote-lpas.js'
import { findSavedBoundaryLpaNames } from './find-quote-lpa-names.js'
import { auditQuoteLpaNames } from './audit-quote-lpa-names.js'

const logger = createLogger()

/**
 * @typedef {import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote} MappedQuote
 */

/**
 * Saves the names found and audits them. The save leaves any that something
 * else has saved in the meantime.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {MappedQuote} params.quote
 * @param {string[]} params.lpaNames - not empty
 */
const saveLpaNames = async ({ db, quote, lpaNames }) => {
  try {
    if (await dbSaveQuoteLpas({ db, quoteId: quote.id, lpaNames })) {
      auditQuoteLpaNames({
        reference: quote.reference,
        lpaNames,
        internal: quote.disableAnalyticsAudit
      })
    }
  } catch (error) {
    logger.error(
      error,
      `Could not save the LPAs found for ${quote.reference}; they are emailed but not saved`
    )
  }
}

/**
 * The LPA names for a retried Natural England operations email. A quote whose
 * lookup failed when its certificate was created has none, so they are looked
 * up again from its saved boundary and saved.
 *
 * Never throws: a failure is logged and gives no names.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {MappedQuote} params.quote
 * @returns {Promise<string[]>} the names, empty when they are still not known
 */
export const recoverQuoteLpaNames = async ({ db, quote }) => {
  if (quote.lpaNames.length) {
    return quote.lpaNames
  }
  const lpaNames = await findSavedBoundaryLpaNames({
    db,
    reference: quote.reference
  })
  if (!lpaNames) {
    return []
  }
  await saveLpaNames({ db, quote, lpaNames })
  return lpaNames
}
