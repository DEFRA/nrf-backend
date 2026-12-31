import Boom from '@hapi/boom'
import { CAPACITY_OUTCOMES } from '@defra/nrf-library'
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
import { dbGetDevelopmentReference } from './get-development-reference.js'
import { dbSaveRequestToUseAnswers } from './save-request-to-use-answers.js'
import { dbSaveRequestToUseUserOnQuote } from './save-request-to-use-user-on-quote.js'
import { dbRecordImpactRequest } from './impact-assessment.js'
import { dbSaveRequestToUseBoundary } from './request-to-use-boundary.js'
import { toLpasColumn } from './lpas-column.js'

export const COMMITMENT_CERTIFICATE_CREATED = 'created'
export const COMMITMENT_CERTIFICATE_UNAVAILABLE = 'unavailable'

/**
 * @typedef {import('../users/save-request-to-use-user.js').RequestToUseUser} RequestToUseUser
 * @typedef {import('../organisations/save-organisation.js').RequestToUseOrganisation} RequestToUseOrganisation
 * @typedef {{ boundary?: import('./request-to-use-boundary.js').RequestToUseBoundary }} ReassessImpact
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
 * @param {import('../../../common/helpers/postgres.js').Db} params.db a client inside the caller's transaction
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
 * Checks the EDP has room for every certificate in it, once the request's own
 * has been saved.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db a client inside the caller's transaction, holding the EDP's capacity lock
 * @param {number} params.edpId
 * @param {number} params.edpCapacity
 * @returns {Promise<void>}
 * @throws {import('@hapi/boom').Boom} 422 with the outcome not_enough_capacity when there is not enough room
 */
const requireCapacity = async ({ db, edpId, edpCapacity }) => {
  if ((await dbGetCapacityHeld({ db, edpId })) > edpCapacity) {
    const refusal = Boom.badData()
    refusal.output.payload.outcome = CAPACITY_OUTCOMES.notEnoughCapacity
    throw refusal
  }
}

/**
 * The amendment answers to save. An amendment that names another amendment is
 * saved as one of the same original.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {import('./quote-row-mapper.js').RequestToUseAmendment} params.amendment
 * @param {number} params.edpId
 * @returns {Promise<import('./quote-row-mapper.js').RequestToUseAmendment>}
 */
const withOriginalReference = async ({ db, amendment, edpId }) => {
  const { originalNrlReference } = amendment
  return originalNrlReference
    ? {
        ...amendment,
        originalNrlReference: await dbGetDevelopmentReference({
          db,
          originalNrlReference,
          edpId
        })
      }
    : amendment
}

/**
 * Sets commitment_certificate_created_at, unless the quote is unknown or
 * already has a certificate. The template version is written in the same
 * statement, because the database refuses a stamp without one. The LPA names
 * always replace those saved with the quote, and are cleared when not known,
 * since the old ones may be out of date.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @param {number} params.templateVersion the number of the certificate's wording the frontend rendered
 * @param {string|null} params.organisationName the organisation's name as the request gives it; null for an individual
 * @param {string[] | null} params.lpaNames null when not known
 * @returns {Promise<ClaimedCertificate | undefined>} undefined when unavailable
 */
const claimCertificate = async ({
  db,
  reference,
  templateVersion,
  organisationName,
  lpaNames
}) => {
  const { rows } = await db.query(
    `UPDATE quotes
     SET commitment_certificate_created_at = now(),
         commitment_certificate_template_version = $2,
         developer_organisation_name = $3,
         lpas = $4
     WHERE reference = $1
       AND commitment_certificate_created_at IS NULL
     RETURNING id, commitment_certificate_created_at, disable_analytics_audit`,
    [reference, templateVersion, organisationName, toLpasColumn(lpaNames)]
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
 * Whether the certificate was created, and what was.
 * @typedef {object} CreateCertificateResult
 * @property {'created' | 'unavailable'} outcome
 * @property {CreatedCommitmentCertificate} [certificate]
 * @property {Date} [impactRequestedAt]
 */

/**
 * Atomically records that the commitment certificate has been created, with
 * the template version and the organisation's name, the levy calculation the
 * user committed to as a new row in the quote's levy history, the request to
 * use answers and the levy's housing units on the quote, the user, organisation
 * and relationship request to use was completed under, and, when the user
 * changed the boundary or housing units, the new boundary and the request for a
 * new impact assessment. The LPAs are saved as they are now. The
 * commitment_certificate_created_at IS NULL guard means only the first of any
 * concurrent calls succeeds, and the original timestamp is never overwritten.
 * Everything is written together or not at all.
 *
 * The certificate is what holds the units in the EDP, so once it is saved the
 * capacity held is compared with the EDP's in the same transaction, one request
 * for the EDP at a time. Everything is rolled back when it is over.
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
 * @param {string[] | null} params.lpaNames the LPAs the quote's boundary overlaps now, new boundary included; null when not known
 * @param {number} params.templateVersion the number of the certificate's wording the frontend rendered
 * @returns {Promise<CreateCertificateResult>} `unavailable`, with no certificate, when the quote is unknown or already has a certificate; impactRequestedAt when a re-assessment was requested
 * @throws {import('@hapi/boom').Boom} 422 with the outcome not_enough_capacity when the EDP has no room for the units
 */
export const dbCreateCommitmentCertificate = ({
  db,
  reference,
  levy,
  edpCapacity,
  user,
  organisation,
  answers,
  reassessImpact,
  lpaNames,
  templateVersion
}) =>
  withTransaction({
    db,
    work: async (client) => {
      await dbLockRequestToUseUser({ db: client, defraId: user.defraId })
      await lockEdpCapacity({ db: client, edpId: levy.edpId })
      const claimed = await claimCertificate({
        db: client,
        reference,
        templateVersion,
        organisationName: organisation?.name ?? null,
        lpaNames
      })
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
        answers: {
          ...answers,
          amendment: await withOriginalReference({
            db: client,
            amendment: answers.amendment,
            edpId: levy.edpId
          })
        },
        housingUnits: levy.units
      })
      await requireCapacity({ db: client, edpId: levy.edpId, edpCapacity })
      const impactRequestedAt = reassessImpact
        ? await requestReassessment({
            db: client,
            quoteId,
            reassessImpact
          })
        : undefined
      return {
        outcome: COMMITMENT_CERTIFICATE_CREATED,
        certificate: { userId, createdAt, disableAnalyticsAudit },
        impactRequestedAt
      }
    }
  })
