import { getCurrentISODateTime } from '../../../common/helpers/date-time.js'
import { getBoundaryCrs } from './boundary-crs.js'
import { toLpasColumn } from './lpas-column.js'

/**
 * A POST /quotes payload, with the LPAs its boundary overlaps.
 * @typedef {object} NewQuote
 * @property {string} planningType
 * @property {string} boundaryEntryType
 * @property {import('../../impact-assessor/impact-assessor.js').BoundaryCheck & { boundaryFilename?: string | null }} boundaryGeojson
 * @property {string | null} [boundaryFilename]
 * @property {number} housingUnits
 * @property {string} email
 * @property {boolean} [disableAnalyticsAudit]
 * @property {string[] | null} lpaNames the LPAs the boundary overlaps; null when they are not known, saved as SQL NULL
 */

/**
 * The new quote, and the user found or created for its email.
 * @typedef {object} CreatedQuote
 * @property {number} id
 * @property {string} reference
 * @property {string} userId
 * @property {boolean} userCreated
 * @property {string[]} lpaNames
 */

/**
 * Creates the quote for the email entered in the quote journey, finding or
 * creating that email's user. The user is recorded as the quote's creator;
 * quotes.user_id is left null until request to use is completed.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {NewQuote} params.quoteData
 * @returns {Promise<CreatedQuote>}
 *   id – quote row PK; reference – human-readable quote ref;
 *   userId – the creator's user row PK; userCreated – true if this call inserted a new user row;
 *   lpaNames – as saved, empty when not known
 */
export const dbCreateQuote = async ({ db, quoteData }) => {
  const {
    planningType,
    boundaryEntryType,
    boundaryGeojson,
    boundaryFilename,
    housingUnits,
    email,
    disableAnalyticsAudit,
    lpaNames
  } = quoteData

  const { rows: userRows } = await db.query(
    `INSERT INTO users (email) VALUES ($1)
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
     RETURNING id, (xmax = 0) AS created`,
    [email]
  )
  const { id: userId, created: userCreated } = userRows[0]

  const createdAt = getCurrentISODateTime()
  const { boundaryGeometryOriginal } = boundaryGeojson
  const crs = getBoundaryCrs(boundaryGeometryOriginal)
  const { rows } = await db.query(
    `INSERT INTO quotes (quote_creator_user_id, planning_type, boundary_entry_type, boundary_geodata, boundary_filename, residential_building_count, disable_analytics_audit, created_at, lpas)
     VALUES ($1, $2, $3, ST_SetSRID(ST_GeomFromGeoJSON($4), $5), $6, $7, $8, $9, $10)
     RETURNING id, reference`,
    [
      userId,
      planningType,
      boundaryEntryType,
      JSON.stringify(boundaryGeometryOriginal),
      crs,
      boundaryFilename ?? null,
      housingUnits,
      disableAnalyticsAudit ?? false,
      createdAt,
      toLpasColumn(lpaNames)
    ]
  )
  return { ...rows[0], userId, userCreated, lpaNames: lpaNames ?? [] }
}
