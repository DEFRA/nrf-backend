import { audit } from '@defra/cdp-auditing'
import { auditEvents } from '../../../common/constants/audit-events.js'
import { createLogger } from '../../../common/helpers/logging/logger.js'

const logger = createLogger()

/**
 * @typedef {object} CommitmentCertificateParties
 * @property {import('../../../services/db/quote_levy_history/queries.js').LevyCalculation} levy the levy calculation the user accepted
 * @property {import('../../../services/db/users/save-request-to-use-user.js').RequestToUseUser} user
 * @property {import('../../../services/db/organisations/save-organisation.js').RequestToUseOrganisation} [organisation] absent for an individual
 */

/**
 * The request to use answers the certificate was created from, as the
 * commitment certificate endpoint received them.
 * @typedef {import('../../../services/db/quotes/save-request-to-use-answers.js').RequestToUseAnswers & CommitmentCertificateParties} CommitmentCertificatePayload
 */

/**
 * The accepted levy's terms, without the EDP the quote event already names.
 * @param {import('../../../services/db/quote_levy_history/queries.js').LevyCalculation} levy
 */
const auditedLevy = ({
  calculationDate,
  provisionalAmount,
  inflationAdjustedAmount,
  baseChargePerUnit,
  originalBaseAmount,
  originalBaseChargePerUnit,
  units,
  calculatorVersion
}) => ({
  calculationDate,
  provisionalAmount,
  inflationAdjustedAmount,
  baseChargePerUnit,
  originalBaseAmount,
  originalBaseChargePerUnit,
  units,
  calculatorVersion
})

/**
 * @param {object} params
 * @param {string} params.reference
 * @param {CommitmentCertificatePayload} params.payload
 * @param {string[] | null} params.lpaNames
 */
const auditedQuote = ({ reference, payload, lpaNames }) => {
  const { levy, developerFullName, address, amendment, quote } = payload
  const { isAmendment, isOriginalNrl, originalNrlReference } = amendment
  return {
    reference,
    planningType: quote.planningType,
    housingUnits: levy.units,
    developerFullName,
    address,
    amendment: { isAmendment, isOriginalNrl, originalNrlReference },
    edps: [{ edpId: levy.edpId, edpName: levy.edpName }],
    lpaNames: lpaNames ?? []
  }
}

/**
 * The user who completed request to use, and the organisation they completed
 * it for, if any. The event is legal proof, so it keeps their personal details.
 * @param {CommitmentCertificateParties} parties
 */
const auditedParties = ({ user, organisation }) => ({
  user: {
    defraId: user.defraId,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName
  },
  ...(organisation && {
    organisation: {
      defraId: organisation.defraId,
      name: organisation.name,
      relationshipType: organisation.relationshipType
    }
  })
})

/**
 * Records the commitment certificate in the audit trail: who committed to the
 * levy, for which development, on what terms and when. The certificate is
 * saved and cannot be repeated, so a failure to audit is logged, without the
 * event, rather than failing the request.
 *
 * @param {object} params
 * @param {string} params.reference
 * @param {CommitmentCertificatePayload} params.payload
 * @param {import('../../../services/db/quotes/create-commitment-certificate.js').CreatedCommitmentCertificate} params.certificate
 * @param {string[] | null} params.lpaNames the LPAs saved with the certificate; null, recorded as none, when not known
 * @returns {void}
 */
export const auditCommitmentCertificate = ({
  reference,
  payload,
  certificate,
  lpaNames
}) => {
  try {
    audit({
      event: {
        category: auditEvents.commitment.category,
        action: auditEvents.commitment.createCommitmentCertificate,
        actor: { type: 'user', id: certificate.userId }
      },
      context: {
        internal: certificate.disableAnalyticsAudit,
        ...auditedParties(payload),
        commitmentCertificate: { createdAt: certificate.createdAt },
        quote: auditedQuote({ reference, payload, lpaNames }),
        levy: auditedLevy(payload.levy)
      }
    })
  } catch (error) {
    logger.error(
      error,
      `Could not audit the commitment certificate of ${reference}; it is saved`
    )
  }
}
