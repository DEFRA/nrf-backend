import { getBoundaryCrs } from './boundary-crs.js'
import { toLpasColumn } from './lpas-column.js'

// The impact assessor assesses boundaries in British National Grid
const CRS_BRITISH_NATIONAL_GRID = 27700

/**
 * A boundary the user drew or uploaded in request to use.
 * @typedef {object} RequestToUseBoundary
 * @property {'draw' | 'upload'} boundaryEntryType
 * @property {import('../../impact-assessor/impact-assessor.js').BoundaryToAssess} boundaryGeojson the boundary check result
 * @property {string} [boundaryFilename] only for an upload
 */

/**
 * Replaces the quote's boundary with the one the user saved in request to
 * use, in its original CRS, and the old boundary's LPA names with the new
 * one's. Without those they are cleared, so they are looked up again before
 * the Natural England operations email.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.quoteId
 * @param {RequestToUseBoundary} params.boundary
 * @param {string[] | null} [params.lpaNames] the LPAs the new boundary overlaps, when known
 * @returns {Promise<void>}
 */
export const dbSaveRequestToUseBoundary = async ({
  db,
  quoteId,
  boundary,
  lpaNames
}) => {
  const { boundaryGeometryOriginal } = boundary.boundaryGeojson
  await db.query(
    `UPDATE quotes
        SET boundary_entry_type = $2,
            boundary_geodata = ST_SetSRID(ST_GeomFromGeoJSON($3), $4),
            boundary_filename = $5,
            lpas = $6
      WHERE id = $1`,
    [
      quoteId,
      boundary.boundaryEntryType,
      JSON.stringify(boundaryGeometryOriginal),
      getBoundaryCrs(boundaryGeometryOriginal),
      boundary.boundaryFilename ?? null,
      toLpasColumn(lpaNames)
    ]
  )
}

/**
 * The quote's saved boundary as the impact assessor assesses it: GeoJSON in
 * British National Grid, naming that CRS.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {string} params.reference
 * @returns {Promise<import('../../impact-assessor/impact-assessor.js').GeoJson>}
 */
export const dbGetBoundaryToAssess = async ({ db, reference }) => {
  const { rows } = await db.query(
    `SELECT ST_AsGeoJSON(ST_Transform(boundary_geodata, $2::int))::json AS geometry
       FROM quotes
      WHERE reference = $1`,
    [reference, CRS_BRITISH_NATIONAL_GRID]
  )
  return {
    ...rows[0].geometry,
    crs: {
      type: 'name',
      properties: { name: `urn:ogc:def:crs:EPSG::${CRS_BRITISH_NATIONAL_GRID}` }
    }
  }
}
