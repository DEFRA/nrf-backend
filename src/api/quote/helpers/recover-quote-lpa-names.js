import { audit } from '@defra/cdp-auditing'

import { auditEvents } from '../../../common/constants/audit-events.js'
import { createLogger } from '../../../common/helpers/logging/logger.js'
import { dbGetQuoteBoundary } from '../../../services/db/quotes/get-quote-boundary.js'
import { dbSaveQuoteLpas } from '../../../services/db/quotes/save-quote-lpas.js'
import { findQuoteLpaNames } from './find-quote-lpa-names.js'

const logger = createLogger()

/**
 * @typedef {import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote} MappedQuote
 */

/**
 * Records recovered LPA names in the audit trail. The quote's other events
 * were sent before the names were known. Only the reference and the names are
 * sent: by now the quote also holds the developer's name, address and Defra
 * ID, which no earlier quote event carries. It is flagged internal when the
 * quote turns analytics and audit off.
 *
 * @param {object} params
 * @param {MappedQuote} params.quote
 * @param {string[]} params.lpaNames
 */
const auditRecoveredLpaNames = ({ quote, lpaNames }) => {
  try {
    audit({
      event: {
        category: auditEvents.quote.category,
        action: auditEvents.quote.updateQuote
      },
      context: {
        internal: quote.disableAnalyticsAudit,
        quote: { reference: quote.reference, lpaNames }
      }
    })
  } catch (error) {
    logger.error(
      error,
      `Could not audit the recovered LPAs of ${quote.reference}; they are saved`
    )
  }
}

/**
 * Saves the names found and audits them. Completing request to use happens
 * once per quote, so nothing else saves its LPAs meanwhile; the save still
 * leaves any it finds.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {MappedQuote} params.quote
 * @param {string[]} params.lpaNames - not empty
 */
const saveLpaNames = async ({ db, quote, lpaNames }) => {
  try {
    if (await dbSaveQuoteLpas({ db, quoteId: quote.id, lpaNames })) {
      auditRecoveredLpaNames({ quote, lpaNames })
    }
  } catch (error) {
    logger.error(
      error,
      `Could not save the LPAs found for ${quote.reference}; they are emailed but not saved`
    )
  }
}

/**
 * The LPA names to tell Natural England about for a committed quote. A quote
 * saved before LPAs were recorded, or whose lookup failed when it was saved,
 * has none, so they are looked up again from its saved boundary and saved.
 *
 * Called once the request to use is saved, so it never throws: a failure is
 * logged and gives no names.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {MappedQuote} params.quote - as read back once the request to use is saved
 * @returns {Promise<string[]>} the names, empty when they are still not known
 */
export const recoverQuoteLpaNames = async ({ db, quote }) => {
  if (quote.lpaNames.length) {
    return quote.lpaNames
  }
  const { id, reference } = quote
  try {
    const boundary = await dbGetQuoteBoundary({ db, quoteId: id })
    const lpaNames =
      boundary && (await findQuoteLpaNames({ boundary, reference }))
    if (!lpaNames) {
      return []
    }
    await saveLpaNames({ db, quote, lpaNames })
    return lpaNames
  } catch (error) {
    logger.error(error, `Could not look up the LPAs of ${reference} again`)
    return []
  }
}
