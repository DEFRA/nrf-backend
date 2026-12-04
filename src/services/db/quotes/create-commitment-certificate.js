import { dbSaveLevyCalculation } from '../quote_edp_results/queries.js'
import { JOURNEY_REQUEST_TO_USE } from '../../../common/constants/journey.js'
import {
  dbSaveOrganisation,
  dbSaveUserOrganisation
} from '../organisations/save-organisation.js'
import {
  dbLockRequestToUseUser,
  dbSaveRequestToUseUser
} from '../users/save-request-to-use-user.js'
import { dbSaveRequestToUseAnswers } from './save-request-to-use-answers.js'
import { dbSaveRequestToUseUserOnQuote } from './save-request-to-use-user-on-quote.js'

export const COMMITMENT_CERTIFICATE_CREATED = 'created'
export const COMMITMENT_CERTIFICATE_UNAVAILABLE = 'unavailable'
export const COMMITMENT_CERTIFICATE_NO_RESULTS = 'no_results'

/**
 * @typedef {import('../users/save-request-to-use-user.js').RequestToUseUser} RequestToUseUser
 * @typedef {import('../organisations/save-organisation.js').RequestToUseOrganisation} RequestToUseOrganisation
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
 * @returns {Promise<void>}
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
}

/**
 * Atomically records that the commitment certificate has been created, the
 * levy calculation the user committed to as a new row in the quote's history,
 * the request to use answers and the levy's housing units on the quote, and
 * the user, organisation and relationship request to use was completed under.
 * The commitment_certificate_created_at IS NULL guard means only the first of
 * any concurrent calls succeeds, and the original timestamp is never
 * overwritten. Everything is written together or not at all.
 *
 * @param {object} params
 * @param {{ connect: Function }} params.db the connection pool
 * @param {string} params.reference
 * @param {Parameters<typeof dbSaveLevyCalculation>[0]['levy']} params.levy the levy calculation the user accepted
 * @param {RequestToUseUser} params.user
 * @param {RequestToUseOrganisation} [params.organisation] absent for an individual
 * @param {import('./save-request-to-use-answers.js').RequestToUseAnswers} params.answers
 * @returns {Promise<'created' | 'unavailable' | 'no_results'>} `unavailable` when the quote is unknown or already has a certificate; `no_results` when the quote has no levy results to snapshot
 */
export const dbCreateCommitmentCertificate = async ({
  db,
  reference,
  levy,
  user,
  organisation,
  answers
}) => {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    await dbLockRequestToUseUser({ db: client, defraId: user.defraId })
    const { rows } = await client.query(
      `UPDATE quotes
       SET commitment_certificate_created_at = now()
       WHERE reference = $1
         AND commitment_certificate_created_at IS NULL
       RETURNING id`,
      [reference]
    )
    if (rows.length === 0) {
      await client.query('ROLLBACK')
      return COMMITMENT_CERTIFICATE_UNAVAILABLE
    }

    const inserted = await dbSaveLevyCalculation({
      db: client,
      quoteId: rows[0].id,
      journey: JOURNEY_REQUEST_TO_USE,
      levy
    })
    if (inserted === 0) {
      await client.query('ROLLBACK')
      return COMMITMENT_CERTIFICATE_NO_RESULTS
    }

    // The user is locked before the quote row is updated again: a second
    // update re-runs the quote's foreign key checks, which share-lock the
    // creator's users row, and two requests for that user would deadlock.
    await saveRequestToUseUser({
      db: client,
      quoteId: rows[0].id,
      user,
      organisation
    })
    await dbSaveRequestToUseAnswers({
      db: client,
      quoteId: rows[0].id,
      answers,
      housingUnits: levy.units
    })

    await client.query('COMMIT')
    return COMMITMENT_CERTIFICATE_CREATED
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
