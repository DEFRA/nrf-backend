import joi from 'joi'
import { commitmentCertificateSchema as sharedCommitmentCertificateSchema } from '@defra/nrf-library'

import { safeBoundaryFilename } from './safe-boundary-filename.js'

const BOUNDARY = 'reassessImpact.boundary'

const CRS_NAME_PATTERN = /^urn:ogc:def:crs:EPSG::\d{4,5}$/

/**
 * A boundary geometry PostGIS can read: a polygon or multipolygon with
 * coordinates, and, when it names a CRS, an EPSG one. Anything else would
 * fail the insert.
 * @type {import('joi').ObjectSchema}
 */
const boundaryGeometrySchema = joi
  .object({
    type: joi.string().valid('Polygon', 'MultiPolygon').required(),
    coordinates: joi.array().min(1).required(),
    crs: joi
      .object({
        type: joi.string().valid('name').required(),
        properties: joi
          .object({ name: joi.string().pattern(CRS_NAME_PATTERN).required() })
          .required()
      })
      .optional()
  })
  .required()

/**
 * The shared commitment certificate payload, with a new boundary's file name
 * also held to the safe file name rule and its geometry to the shape PostGIS
 * can save.
 * @type {import('joi').ObjectSchema}
 */
export const commitmentCertificateSchema = sharedCommitmentCertificateSchema
  .fork(`${BOUNDARY}.boundaryFilename`, (filename) =>
    filename.custom(safeBoundaryFilename, 'safe boundary filename')
  )
  .fork(
    `${BOUNDARY}.boundaryGeojson.boundaryGeometryOriginal`,
    () => boundaryGeometrySchema
  )
