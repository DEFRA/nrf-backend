import joi from 'joi'
import {
  positiveIntegerSchema,
  referencePattern,
  requiredGeometryObject
} from '@defra/nrf-library'

export const compareBoundariesPayloadSchema = joi.object({
  originalReference: joi
    .string()
    .pattern(new RegExp(`^${referencePattern.source}$`))
    .required(),
  currentBoundaryGeoJson: requiredGeometryObject,
  // Optional so that a caller released before it sent the units still works
  currentHousingUnits: positiveIntegerSchema.optional()
})
