import { randomInt } from 'node:crypto'
import { http, HttpResponse } from 'msw'
import { dbGetCapacityHeld } from '../services/db/quotes/get-capacity-held.js'
import { dbGetAmendedDevelopmentUnits } from '../services/db/quotes/get-amended-development-units.js'
import {
  amendedUnits,
  edpResponse,
  levyAmendment,
  originalUnits,
  testEdpCapacity,
  testEdpId
} from './fixtures/capacity.js'
import { edpUrl } from './impact-assessor-handlers.js'

/**
 * An EDP no other test has used, so certificates that other test files and
 * earlier runs committed cannot change its remaining capacity.
 * @returns {number}
 */
export const uniqueEdpId = () => randomInt(1_000_000, 2_000_000_000)

/**
 * @typedef {object} QuoteRowAnswers
 * @property {number | null} units
 * @property {boolean} [committed]
 * @property {boolean} [isAmendment]
 * @property {boolean} [isOriginalNrl]
 * @property {string} [originalNrlReference]
 * @property {number} [edpId] the EDP the quote's levy is for, testEdpId when not given
 */

/**
 * Runs the callback in a repeatable read transaction that is rolled back, so
 * quotes committed by tests running in parallel are not seen and the rows the
 * callback inserts are not kept.
 *
 * @template T
 * @param {object} params
 * @param {import('pg').Pool} params.pool
 * @param {(client: import('../common/helpers/postgres.js').Db) => Promise<T>} params.callback
 * @returns {Promise<T>} what the callback returns
 */
export const inRolledBackSnapshot = async ({ pool, callback }) => {
  const client = await pool.connect()
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ')
    return await callback(client)
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
}

/**
 * @param {object} params
 * @param {import('../common/helpers/postgres.js').Db} params.db
 * @param {QuoteRowAnswers} params.answers
 * @returns {Promise<string>} the new quote's reference
 */
export const insertQuoteRow = async ({
  db,
  answers: {
    units,
    committed = true,
    isAmendment = false,
    isOriginalNrl,
    originalNrlReference,
    edpId = testEdpId
  }
}) => {
  const { rows } = await db.query(
    `WITH quote AS (
       INSERT INTO quotes (boundary_entry_type, boundary_geodata, residential_building_count,
                           commitment_certificate_created_at, commitment_certificate_template_version,
                           is_amendment, is_original_nrl, original_nrl_reference, created_at)
       VALUES ('draw', ST_GeomFromText('POINT(0 0)'), $1, CASE WHEN $2 THEN now() END, CASE WHEN $2 THEN 1 END, $3, $4, $5, now())
       RETURNING id, reference
     ), levy AS (
       INSERT INTO quote_levy_history (quote_id, edp_id, edp_name,
                                       levy_provisional_amount, levy_inflation_adjusted, levy_original_base_amount,
                                       levy_base_charge_per_unit, levy_original_base_charge_per_unit, levy_units,
                                       levy_model_version, levy_calculated_at)
       SELECT id, $6, 'Test EDP', 0, 0, 0, 1, 1, 1, 1, now() FROM quote
     )
     SELECT reference FROM quote`,
    [
      units,
      committed,
      isAmendment,
      isOriginalNrl ?? null,
      originalNrlReference ?? null,
      edpId
    ]
  )
  return rows[0].reference
}

/**
 * Inserts an original for originalUnits and its amendment for amendedUnits,
 * both with commitment certificates.
 *
 * @param {import('../common/helpers/postgres.js').Db} db
 * @returns {Promise<{ original: string, amendment: string }>} their references
 */
export const insertAmendedDevelopment = async (db) => {
  const original = await insertQuoteRow({
    db,
    answers: { units: originalUnits }
  })
  const amendment = await insertQuoteRow({
    db,
    answers: {
      units: amendedUnits,
      originalNrlReference: original,
      ...levyAmendment
    }
  })
  return { original, amendment }
}

/**
 * Appends a levy row for another EDP to a quote inserted by insertQuoteRow, as
 * request to use does when the user moves the quote to a boundary in another
 * EDP. The new row is the quote's current levy.
 *
 * @param {object} params
 * @param {import('../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @param {number} params.edpId
 * @returns {Promise<void>}
 */
export const moveQuoteToEdp = async ({ db, reference, edpId }) => {
  await db.query(
    `INSERT INTO quote_levy_history (quote_id, edp_id, edp_name,
                                     levy_provisional_amount, levy_inflation_adjusted, levy_original_base_amount,
                                     levy_base_charge_per_unit, levy_original_base_charge_per_unit, levy_units,
                                     levy_model_version, levy_calculated_at, journey)
     SELECT id, $2, 'Test EDP', 0, 0, 0, 1, 1, 1, 1, now(), 'request_to_use'
       FROM quotes WHERE reference = $1`,
    [reference, edpId]
  )
}

/**
 * The capacity held in the EDP that the rows inserted by insertRows add, read
 * in a rolled back snapshot.
 *
 * @param {object} params
 * @param {import('pg').Pool} params.pool
 * @param {number} params.edpId
 * @param {(db: import('../common/helpers/postgres.js').Db) => Promise<unknown>} params.insertRows
 * @returns {Promise<number>}
 */
export const capacityAddedBy = ({ pool, edpId, insertRows }) =>
  inRolledBackSnapshot({
    pool,
    callback: async (db) => {
      const before = await dbGetCapacityHeld({ db, edpId })
      await insertRows(db)
      return (await dbGetCapacityHeld({ db, edpId })) - before
    }
  })

/**
 * The development units read for the reference insertRows returns, in a rolled
 * back snapshot.
 *
 * @param {object} params
 * @param {import('pg').Pool} params.pool
 * @param {number} params.edpId
 * @param {(db: import('../common/helpers/postgres.js').Db) => Promise<string>} params.insertRows
 * @returns {Promise<import('../services/db/quotes/get-amended-development-units.js').AmendedDevelopmentUnits>}
 */
export const amendedDevelopmentUnitsOf = ({ pool, edpId, insertRows }) =>
  inRolledBackSnapshot({
    pool,
    callback: async (db) =>
      dbGetAmendedDevelopmentUnits({
        db,
        originalNrlReference: await insertRows(db),
        edpId
      })
  })

/**
 * Stubs the impact assessor's EDP lookup.
 *
 * @param {object} params
 * @param {import('msw/node').SetupServer} params.mswServer
 * @param {number} [params.capacity]
 * @param {number} [params.status] the lookup's status; any but 200 returns an error body
 * @returns {string[]} the EDP ids looked up, filled in as requests arrive
 */
export const mockEdpLookup = ({
  mswServer,
  capacity = testEdpCapacity,
  status = 200
}) => {
  const edpIdsLookedUp = []
  mswServer.use(
    http.get(edpUrl(), ({ params }) => {
      edpIdsLookedUp.push(String(params.edpId))
      return status === 200
        ? HttpResponse.json(edpResponse({ edpId: params.edpId, capacity }))
        : HttpResponse.json({ detail: 'error' }, { status })
    })
  )
  return edpIdsLookedUp
}

/**
 * Stubs the EDP lookup with a capacity that leaves the given units remaining
 * over what is held now. Other test files commit certificates in parallel, so
 * the capacity is set relative to what is held rather than as a fixed number.
 *
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @param {import('msw/node').SetupServer} params.mswServer
 * @param {number} params.edpId
 * @param {number} params.remaining
 * @returns {Promise<string[]>} the EDP ids looked up, filled in as requests arrive
 */
export const leaveRemainingCapacity = async ({
  server,
  mswServer,
  edpId,
  remaining
}) => {
  const held = await dbGetCapacityHeld({ db: server.pg, edpId })
  return mockEdpLookup({ mswServer, capacity: held + remaining })
}
