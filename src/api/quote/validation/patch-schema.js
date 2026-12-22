import joi from 'joi'
import { maxEdpNameLength, positiveIntegerSchema } from '@defra/nrf-library'

const bandSchema = joi.number().integer().min(1).max(4).required()

const catchmentSchema = joi.object({
  label: joi.string().max(maxEdpNameLength).required(),
  catchmentId: joi.string().required().allow(null),
  catchmentOverlapPercentage: joi.number().min(0).max(100).required()
})

const impactMeasurementSchema = joi.object({
  amount: joi.number().precision(2).required(),
  unit: joi.string().valid('mg/I TP').required(),
  band: joi.object({
    min: bandSchema,
    max: bandSchema
  })
})

export const patchSchema = joi.object({
  edps: joi
    .array()
    .items(
      joi.object({
        edpId: positiveIntegerSchema.required(),
        edpName: joi.string().max(maxEdpNameLength).required(),
        impact: joi
          .object({
            nitrogenTotal: impactMeasurementSchema.required(),
            phosphorusTotal: impactMeasurementSchema.required()
          })
          .required(),
        catchments: joi.array().items(catchmentSchema).required(),
        fullOutput: joi.object().unknown().required()
      })
    )
    // Every quote's boundary is in one EDP, so an empty list would only
    // delete its impact
    .min(1)
    .required(),
  // Echoed from the SNS message, so a callback a later request has overtaken
  // is ignored
  impactRequestedAt: joi.date().iso().required()
})
