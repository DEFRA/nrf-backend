import { audit } from '@defra/cdp-auditing'
import { auditEvents } from '../../../common/constants/audit-events.js'
import { createLogger } from '../../../common/helpers/logging/logger.js'
import { dbGetQuote } from '../../../services/db/quotes/get-quote.js'
import { sendCommitmentCertificateEmail } from './send-commitment-certificate-email.js'
import { sendNeOperationsCertificateEmail } from './send-ne-operations-certificate-email.js'
import { recoverQuoteLpaNames } from './recover-quote-lpa-names.js'

const logger = createLogger()

/**
 * Records the commitment certificate's creation in the audit trail, with the
 * whole saved quote, unless the quote opted out of audit. A failure is logged:
 * the request to use is saved and cannot be repeated.
 *
 * @param {import('../../../services/db/quotes/quote-row-mapper.js').MappedQuote} quote
 */
const auditCertificateCreated = (quote) => {
  if (quote.disableAnalyticsAudit) {
    return
  }
  try {
    audit({
      event: {
        category: auditEvents.quote.category,
        action: auditEvents.quote.createCommitmentCertificate,
        actor: { type: 'user', id: quote.userId }
      },
      context: { quote }
    })
  } catch (error) {
    logger.error(
      error,
      `Could not audit the commitment certificate of ${quote.reference}; the request to use is saved`
    )
  }
}

/**
 * Does what is due once a commitment certificate is created, from one read of
 * the saved quote: records it in the audit trail, then sends the request to
 * use confirmation to the developer and the email telling the Natural England
 * operations team.
 * A quote with no LPAs has them looked up again before the operations email,
 * after the developer's email so the lookup cannot hold that up; a retry of
 * the operations email looks again if they are still missing.
 *
 * The request to use is already saved and cannot be repeated, so nothing here
 * may fail the request: a quote that cannot be read back is logged, and each
 * sender guards its own send and record.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @param {import('./send-commitment-certificate-email.js').AcceptedLevy} params.levy - the levy calculation the user accepted
 * @returns {Promise<void>}
 */
export const onCertificateCreated = async ({ db, reference, levy }) => {
  let quote
  try {
    quote = await dbGetQuote({ db, reference })
  } catch (error) {
    logger.error(
      error,
      `Could not read ${reference} back to audit and email its commitment certificate; the request to use is saved`
    )
    return
  }
  if (!quote) {
    return
  }

  auditCertificateCreated(quote)
  await sendCommitmentCertificateEmail({ db, quote, levy })
  const lpaNames = await recoverQuoteLpaNames({ db, quote })
  await sendNeOperationsCertificateEmail({ db, quote: { ...quote, lpaNames } })
}
