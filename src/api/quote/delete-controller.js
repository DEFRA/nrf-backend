import Boom from '@hapi/boom'
import { audit } from '@defra/cdp-auditing'
import { dbGetQuote } from '../../services/db/quotes/get-quote.js'
import { dbDeleteQuote } from '../../services/db/quotes/delete-quote.js'
import { auditEvents } from '../../common/constants/audit-events.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { isCommittedQuoteDeletionBlocked } from '../../common/helpers/is-committed-quote-deletion-blocked.js'
import { hasApprovedEmail } from '../../common/helpers/has-approved-email.js'
import { config } from '../../config.js'
import { referenceParamSchema } from './validation/reference-param-schema.js'

/**
 * The error for a delete that removed no row: a quote still there was given a
 * commitment certificate after it was read, so it was kept; one gone was
 * deleted by another request.
 *
 * @param {object} params
 * @param {import('../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @returns {Promise<import('@hapi/boom').Boom>} the error to throw
 */
const notDeletedError = async ({ db, reference }) => {
  const kept = await dbGetQuote({ db, reference })

  return kept
    ? Boom.conflict(`Quote ${reference} has a commitment certificate`)
    : Boom.notFound(`No quote found with reference ${reference}`)
}

/**
 * @openapi
 * /quotes/{reference}:
 *   delete:
 *     tags:
 *       - Quote
 *     summary: Delete a quote by reference
 *     description: >
 *       Deletes the quote and its joined records (EDP results, access tokens,
 *       email notification records) via cascade. An audit event records the
 *       deletion with the quote reference only, flagged internal when the
 *       quote was created with analytics and audit turned off.
 *
 *       A quote that has a commitment certificate is kept, and nothing is
 *       deleted, where committed quotes are protected: that is on in
 *       production and can be switched on in another environment with
 *       QUOTE_DELETE_BLOCK_COMMITTED_QUOTES. Such a quote answers 409 and an
 *       unknown one 404. A committed quote is not kept when either its original
 *       or its certificate email is on QUOTE_DELETE_ELIGIBLE_EMAIL_PATTERNS,
 *       so internal test quotes can be cleared. The 409 and 404 are distinct
 *       because the callers are the frontend and admin services, which send a
 *       reference they already hold, so no end user can probe which references
 *       exist.
 *     parameters:
 *       - in: path
 *         name: reference
 *         required: true
 *         schema:
 *           type: string
 *           pattern: ^NRL-\d{6}$
 *         example: NRL-000001
 *     responses:
 *       204:
 *         description: Quote deleted
 *       400:
 *         description: Reference format is invalid
 *       404:
 *         description: Quote not found
 *       409:
 *         description: The quote has a commitment certificate and no approved email, and committed quotes are protected
 */
export const deleteController = {
  options: {
    validate: {
      params: referenceParamSchema
    }
  },
  async handler(request, h) {
    const { reference } = request.params
    const quote = await dbGetQuote({ db: request.pg, reference })

    if (!quote) {
      throw Boom.notFound(`No quote found with reference ${reference}`)
    }

    // The certificate is checked in the delete itself, so a quote given one
    // after it was read is kept as well, unless its original email is approved
    const deleted = await dbDeleteQuote({
      db: request.pg,
      id: quote.id,
      refuseCommitted:
        isCommittedQuoteDeletionBlocked() &&
        !hasApprovedEmail({
          quote,
          patterns: config.get('quoteDelete.eligibleEmailPatterns')
        })
    })

    if (!deleted) {
      throw await notDeletedError({ db: request.pg, reference })
    }

    // The deleted quote's personal data must not survive in the audit trail,
    // so the event carries the reference only — never the full quote record
    audit({
      event: {
        category: auditEvents.quote.category,
        action: auditEvents.quote.deleteQuote,
        actor: { type: 'user', id: quote.userId ?? quote.quoteCreatorUserId }
      },
      context: { internal: quote.disableAnalyticsAudit, quote: { reference } }
    })

    return h.response().code(statusCodes.noContent)
  }
}
