import joi from 'joi'
import { positiveIntegerSchema, referencePattern } from '@defra/nrf-library'

export const compareBoundariesPayloadSchema = joi.object({
  originalReference: joi
    .string()
    .pattern(new RegExp(`^${referencePattern.source}$`))
    .required(),
  currentBoundaryGeoJson: joi
    .object({ type: joi.string().required() })
    .unknown(true)
    .required(),
  // Optional so that a caller released before it sent the units still works
  currentHousingUnits: positiveIntegerSchema.optional()
})
