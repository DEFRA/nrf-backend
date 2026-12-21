import { createLogger } from '../../../common/helpers/logging/logger.js'
import { dbGetQuote } from '../../../services/db/quotes/get-quote.js'
import { sendCommitmentCertificateEmail } from './send-commitment-certificate-email.js'
import { sendNeOperationsCertificateEmail } from './send-ne-operations-certificate-email.js'
import { recoverQuoteLpaNames } from './recover-quote-lpa-names.js'

const logger = createLogger()

/**
 * Sends the emails due once a commitment certificate is created: the request
 * to use confirmation to the developer, then the email telling the Natural
 * England operations team. Both are built from one read of the saved quote.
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
export const sendCertificateCreatedEmails = async ({ db, reference, levy }) => {
  let quote
  try {
    quote = await dbGetQuote({ db, reference })
  } catch (error) {
    logger.error(
      error,
      `Could not read ${reference} back to send its commitment certificate emails; the request to use is saved`
    )
    return
  }
  if (!quote) {
    return
  }

  await sendCommitmentCertificateEmail({ db, quote, levy })
  const lpaNames = await recoverQuoteLpaNames({ db, quote })
  await sendNeOperationsCertificateEmail({ db, quote: { ...quote, lpaNames } })
}
