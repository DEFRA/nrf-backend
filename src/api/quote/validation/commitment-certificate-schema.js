import joi from 'joi'
import {
  commitmentCertificateSchema as sharedCommitmentCertificateSchema,
  positiveIntegerSchema
} from '@defra/nrf-library'

const BOUNDARY = 'reassessImpact.boundary'

const CRS_NAME_PATTERN = /^urn:ogc:def:crs:EPSG::\d{4,5}$/

/**
 * A boundary geometry PostGIS can read: a polygon or multipolygon with
 * coordinates, and, when it names a CRS, an EPSG one. Anything else would
 * fail the insert.
 * @type {import('joi').ObjectSchema}
 */
export const boundaryGeometrySchema = joi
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
 * The shared commitment certificate payload, with the number of the
 * certificate's wording the frontend rendered (1 unless it sends one), and
 * with a new boundary's geometry held to the shape PostGIS can save, and to
 * one EDP, as POST /quotes is: the impact assessor assesses a boundary in one
 * EDP only.
 * @type {import('joi').ObjectSchema}
 */
export const commitmentCertificateSchema = sharedCommitmentCertificateSchema
  .keys({ templateVersion: positiveIntegerSchema.default(1) })
  .fork(
    `${BOUNDARY}.boundaryGeojson.boundaryGeometryOriginal`,
    () => boundaryGeometrySchema
  )
  .fork(`${BOUNDARY}.boundaryGeojson.intersectingEdps`, (edps) =>
    edps.length(1)
  )
