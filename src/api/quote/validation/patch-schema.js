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
      joi
        .object({
          edpId: positiveIntegerSchema.required(),
          edpName: joi.string().max(maxEdpNameLength).required(),
          impact: joi
            .object({
              nitrogenTotal: impactMeasurementSchema.required(),
              phosphorusTotal: impactMeasurementSchema.required()
            })
            .required(),
          // Optional while the impact assessor rolls out catchments; make it
          // required once every callback sends them.
          catchments: joi.array().items(catchmentSchema),
          // Optional until the impact assessor sends it with every callback
          fullOutput: joi.object().unknown()
        })
        // An impact assessor that predates the levy endpoint still sends the
        // levy and the EDP start date; both are accepted and ignored.
        .unknown()
    )
    // Every quote's boundary is in one EDP, so an empty list would only
    // delete its impact
    .min(1)
    .required(),
  // Echoed from the SNS message, so a callback a later request has overtaken
  // is ignored. Optional until every impact assessor echoes it.
  impactRequestedAt: joi.date().iso()
})
