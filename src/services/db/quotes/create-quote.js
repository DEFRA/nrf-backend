import { getCurrentISODateTime } from '../../../common/helpers/date-time.js'
import { toLpasColumn } from './lpas-column.js'

/**
 * Creates the quote for the email entered in the quote journey, finding or
 * creating that email's user. The user is recorded as the quote's creator;
 * quotes.user_id is left null until request to use is completed.
 *
 * @param {{ db: import('pg').Pool, quoteData: { planningType: string, boundaryEntryType: string, boundaryGeojson: { boundaryGeometryOriginal: import('../../impact-assessor/impact-assessor.js').GeoJson }, boundaryFilename?: string | null, housingUnits: number, email: string, disableAnalyticsAudit?: boolean, lpaNames: string[] | null } }} params
 *   lpaNames – the LPAs the boundary overlaps; null when they are not known, saved as SQL NULL
 * @returns {Promise<{ id: number, reference: string, userId: string, userCreated: boolean, lpaNames: string[] }>}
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
  const crsWgs84 = 4326
  const { boundaryGeometryOriginal } = boundaryGeojson
  const crsFromGeometry =
    boundaryGeometryOriginal.crs?.properties?.name.split('::')?.[1]
  const crs = crsFromGeometry ? Number.parseInt(crsFromGeometry, 10) : crsWgs84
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
