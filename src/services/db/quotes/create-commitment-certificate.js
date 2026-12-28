import { CAPACITY_OUTCOMES } from '@defra/nrf-library'
import { assessCapacity } from '../../../api/capacity/assess-capacity.js'
import { dbSaveLevyCalculation } from '../quote_levy_history/queries.js'
import { withTransaction } from '../with-transaction.js'
import { JOURNEY_REQUEST_TO_USE } from '../../../common/constants/journey.js'
import {
  dbSaveOrganisation,
  dbSaveUserOrganisation
} from '../organisations/save-organisation.js'
import {
  dbLockRequestToUseUser,
  dbSaveRequestToUseUser
} from '../users/save-request-to-use-user.js'
import { dbGetCapacityHeld } from './get-capacity-held.js'
import { dbGetDevelopmentUnits } from './get-development-units.js'
import { dbSaveRequestToUseAnswers } from './save-request-to-use-answers.js'
import { dbSaveRequestToUseUserOnQuote } from './save-request-to-use-user-on-quote.js'
import { dbRecordImpactRequest } from './impact-assessment.js'
import { dbSaveRequestToUseBoundary } from './request-to-use-boundary.js'

export const COMMITMENT_CERTIFICATE_CREATED = 'created'
export const COMMITMENT_CERTIFICATE_UNAVAILABLE = 'unavailable'
export const COMMITMENT_CERTIFICATE_NOT_ENOUGH_CAPACITY =
  CAPACITY_OUTCOMES.notEnoughCapacity

/**
 * @typedef {import('../users/save-request-to-use-user.js').RequestToUseUser} RequestToUseUser
 * @typedef {import('../organisations/save-organisation.js').RequestToUseOrganisation} RequestToUseOrganisation
 * @typedef {{ boundary?: import('./request-to-use-boundary.js').RequestToUseBoundary }} ReassessImpact
 */

/**
 * Why no certificate was created.
 * @typedef {'unavailable' | 'not_enough_capacity'} CertificateRefusal
 */

/**
 * The quote's certificate, as written by the transaction.
 * @typedef {object} CreatedCommitmentCertificate
 * @property {string} userId the users.id of the user who completed request to use
 * @property {Date} createdAt the stored commitment_certificate_created_at
 * @property {boolean} disableAnalyticsAudit whether the quote was created with analytics and audit turned off
 */

/**
 * @typedef {Omit<CreatedCommitmentCertificate, 'userId'> & { quoteId: number }} ClaimedCertificate
 */

/**
 * Saves the user, and the organisation and relationship if any, that request
 * to use was completed under, and records them on the quote.
 *
 * @param {object} params
 * @param {{ query: Function }} params.db a client inside the caller's transaction
 * @param {number} params.quoteId
 * @param {RequestToUseUser} params.user
 * @param {RequestToUseOrganisation} [params.organisation] absent for an individual
 * @returns {Promise<string>} the user's id
 */
const saveRequestToUseUser = async ({ db, quoteId, user, organisation }) => {
  const userId = await dbSaveRequestToUseUser({ db, user })
  if (organisation) {
    await dbSaveOrganisation({ db, organisation })
    await dbSaveUserOrganisation({ db, userId, organisation })
  }
  await dbSaveRequestToUseUserOnQuote({
    db,
    quoteId,
    userId,
    organisationDefraId: organisation?.defraId
  })
  return userId
}

/**
 * Saves a boundary the user saved in request to use and records that the
 * quote's impact must be assessed again.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db a client inside the caller's transaction
 * @param {number} params.quoteId
 * @param {ReassessImpact} params.reassessImpact
 * @returns {Promise<Date>} the new impact_requested_at
 */
const requestReassessment = async ({ db, quoteId, reassessImpact }) => {
  if (reassessImpact.boundary) {
    await dbSaveRequestToUseBoundary({
      db,
      quoteId,
      boundary: reassessImpact.boundary
    })
  }
  return dbRecordImpactRequest({ db, quoteId })
}

/**
 * Makes request to use transactions for the same EDP run one after another, so
 * two requests cannot both be given the EDP's last units.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db a client inside the caller's transaction
 * @param {number} params.edpId
 * @returns {Promise<void>}
 */
const lockEdpCapacity = async ({ db, edpId }) => {
  await db.query("SELECT pg_advisory_xact_lock(hashtext('edp-capacity'), $1)", [
    edpId
  ])
}

/**
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @returns {Promise<boolean>} false when the quote is unknown or already has a certificate
 */
const canClaimCertificate = async ({ db, reference }) => {
  const { rows } = await db.query(
    `SELECT id FROM quotes
     WHERE reference = $1
       AND commitment_certificate_created_at IS NULL`,
    [reference]
  )
  return rows.length > 0
}

/**
 * Whether the EDP has room for the units the request adds. A request whose
 * original certificate covers all its units adds none, so it has room.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db a client inside the caller's transaction, holding the EDP's capacity lock
 * @param {import('../quote_levy_history/queries.js').LevyCalculation} params.levy
 * @param {import('./quote-row-mapper.js').RequestToUseAmendment} params.amendment
 * @param {number} params.edpCapacity
 * @returns {Promise<boolean>}
 */
const hasEnoughCapacity = async ({ db, levy, amendment, edpCapacity }) => {
  const { edpId, units: housingUnits } = levy
  const developmentUnits = await dbGetDevelopmentUnits({
    db,
    originalNrlReference: amendment.originalNrlReference,
    edpId
  })
  const capacityHeld = await dbGetCapacityHeld({ db, edpId })
  const outcome = assessCapacity({
    housingUnits,
    ...developmentUnits,
    capacityHeld,
    edpCapacity
  })
  return outcome !== CAPACITY_OUTCOMES.notEnoughCapacity
}

/**
 * Why the quote cannot have a commitment certificate, if it cannot. The quote
 * is checked before the capacity, so a repeat of the request that took the
 * last units is not told there is no capacity.
 *
 * @param {Parameters<typeof hasEnoughCapacity>[0] & { reference: string }} params
 * @returns {Promise<CertificateRefusal | undefined>}
 */
const findRefusal = async ({ db, reference, ...capacityParams }) => {
  if (!(await canClaimCertificate({ db, reference }))) {
    return COMMITMENT_CERTIFICATE_UNAVAILABLE
  }
  return (await hasEnoughCapacity({ db, ...capacityParams }))
    ? undefined
    : COMMITMENT_CERTIFICATE_NOT_ENOUGH_CAPACITY
}

/**
 * Sets commitment_certificate_created_at, unless the quote is unknown or
 * already has a certificate.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @returns {Promise<ClaimedCertificate | undefined>} undefined when unavailable
 */
const claimCertificate = async ({ db, reference }) => {
  const { rows } = await db.query(
    `UPDATE quotes
     SET commitment_certificate_created_at = now()
     WHERE reference = $1
       AND commitment_certificate_created_at IS NULL
     RETURNING id, commitment_certificate_created_at, disable_analytics_audit`,
    [reference]
  )
  const [row] = rows
  return (
    row && {
      quoteId: row.id,
      createdAt: row.commitment_certificate_created_at,
      disableAnalyticsAudit: row.disable_analytics_audit ?? false
    }
  )
}

/**
 * Atomically records that the commitment certificate has been created, the
 * levy calculation the user committed to as a new row in the quote's levy
 * history, the request to use answers and the levy's housing units on the
 * quote, the user, organisation and relationship request to use was completed
 * under, and, when the user changed the boundary or housing units, the new
 * boundary and the request for a new impact assessment. The
 * commitment_certificate_created_at IS NULL guard means only the first of any
 * concurrent calls succeeds, and the original timestamp is never overwritten.
 * Everything is written together or not at all.
 *
 * The certificate is what holds the units in the EDP, so remaining capacity is
 * checked in the same transaction, one request for the EDP at a time. Nothing
 * is written when it is not enough.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Pool} params.db the connection pool
 * @param {string} params.reference
 * @param {import('../quote_levy_history/queries.js').LevyCalculation} params.levy the levy calculation the user accepted
 * @param {number} params.edpCapacity the units the levy's EDP can commit to in total
 * @param {RequestToUseUser} params.user
 * @param {RequestToUseOrganisation} [params.organisation] absent for an individual
 * @param {import('./save-request-to-use-answers.js').RequestToUseAnswers} params.answers
 * @param {ReassessImpact} [params.reassessImpact] present when the impact must be assessed again
 * @returns {Promise<{ outcome: 'created' | CertificateRefusal, certificate?: CreatedCommitmentCertificate, impactRequestedAt?: Date }>} `unavailable`, with no certificate, when the quote is unknown or already has a certificate; `not_enough_capacity`, with no certificate, when the EDP has no room for the units; impactRequestedAt when a re-assessment was requested
 */
export const dbCreateCommitmentCertificate = ({
  db,
  reference,
  levy,
  edpCapacity,
  user,
  organisation,
  answers,
  reassessImpact
}) =>
  withTransaction({
    db,
    work: async (client) => {
      await dbLockRequestToUseUser({ db: client, defraId: user.defraId })
      await lockEdpCapacity({ db: client, edpId: levy.edpId })
      const refusal = await findRefusal({
        db: client,
        reference,
        levy,
        amendment: answers.amendment,
        edpCapacity
      })
      if (refusal) {
        return { outcome: refusal }
      }

      const claimed = await claimCertificate({ db: client, reference })
      if (!claimed) {
        return { outcome: COMMITMENT_CERTIFICATE_UNAVAILABLE }
      }
      const { quoteId, createdAt, disableAnalyticsAudit } = claimed

      await dbSaveLevyCalculation({
        db: client,
        quoteId,
        journey: JOURNEY_REQUEST_TO_USE,
        levy
      })
      // The user is locked before the quote row is updated again: a second
      // update re-runs the quote's foreign key checks, which share-lock the
      // creator's users row, and two requests for that user would deadlock.
      const userId = await saveRequestToUseUser({
        db: client,
        quoteId,
        user,
        organisation
      })
      await dbSaveRequestToUseAnswers({
        db: client,
        quoteId,
        answers,
        housingUnits: levy.units
      })
      const impactRequestedAt = reassessImpact
        ? await requestReassessment({ db: client, quoteId, reassessImpact })
        : undefined
      return {
        outcome: COMMITMENT_CERTIFICATE_CREATED,
        certificate: { userId, createdAt, disableAnalyticsAudit },
        impactRequestedAt
      }
    }
  })
