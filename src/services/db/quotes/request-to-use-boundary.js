import { getBoundaryCrs } from './boundary-crs.js'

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
 * use, in its original CRS. The old boundary's LPA names are cleared, so they
 * are looked up again for the new one before the Natural England operations
 * email.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.quoteId
 * @param {RequestToUseBoundary} params.boundary
 * @returns {Promise<void>}
 */
export const dbSaveRequestToUseBoundary = async ({ db, quoteId, boundary }) => {
  const { boundaryGeometryOriginal } = boundary.boundaryGeojson
  await db.query(
    `UPDATE quotes
        SET boundary_entry_type = $2,
            boundary_geodata = ST_SetSRID(ST_GeomFromGeoJSON($3), $4),
            boundary_filename = $5,
            lpas = NULL
      WHERE id = $1`,
    [
      quoteId,
      boundary.boundaryEntryType,
      JSON.stringify(boundaryGeometryOriginal),
      getBoundaryCrs(boundaryGeometryOriginal),
      boundary.boundaryFilename ?? null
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
