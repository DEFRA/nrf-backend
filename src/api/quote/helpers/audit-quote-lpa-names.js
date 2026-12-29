import { audit } from '@defra/cdp-auditing'

import { auditEvents } from '../../../common/constants/audit-events.js'
import { createLogger } from '../../../common/helpers/logging/logger.js'

const logger = createLogger()

/**
 * Records in the audit trail LPA names found after the quote was created: its
 * earlier events were sent without them. Only the reference and the names are
 * sent: by now the quote also holds the developer's name, address and Defra
 * ID, which no earlier quote event carries. A failure is logged, since the
 * names are already saved.
 *
 * @param {object} params
 * @param {string} params.reference
 * @param {string[]} params.lpaNames
 * @param {boolean} params.internal - the quote turns analytics and audit off
 * @returns {void}
 */
export const auditQuoteLpaNames = ({ reference, lpaNames, internal }) => {
  try {
    audit({
      event: {
        category: auditEvents.quote.category,
        action: auditEvents.quote.updateQuote
      },
      context: { internal, quote: { reference, lpaNames } }
    })
  } catch (error) {
    logger.error(
      error,
      `Could not audit the recovered LPAs of ${reference}; they are saved`
    )
  }
}
