import joi from 'joi'
import { maxEdpNameLength, positiveIntegerSchema } from '@defra/nrf-library'

const bandSchema = joi.number().integer().min(1).max(4).required()

// A catchment id is an OID from the impact assessor's reference data, kept
// well within this limit
const maxCatchmentIdLength = 255

const catchmentSchema = joi.object({
  label: joi.string().max(maxEdpNameLength).required(),
  catchmentId: joi.string().max(maxCatchmentIdLength).required().allow(null),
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

// The impact assessor's full result for an EDP, stored as given. Its keys are
// typed when present, and others are allowed, so an additive change to the
// impact assessor's output doesn't reject the patch.
const resultSection = joi.object({}).unknown(true)
const fullOutputSchema = joi
  .object({
    rlb_id: joi.number().integer().min(1),
    development: resultSection,
    spatial: resultSection,
    land_use: resultSection,
    wastewater: resultSection.allow(null),
    total: joi
      .object({
        nitrogen_total_kg_yr: joi.number(),
        phosphorus_total_kg_yr: joi.number()
      })
      .unknown(true),
    catchment_impacts: joi.array().items(resultSection),
    provenance: resultSection.allow(null)
  })
  .unknown(true)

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
        fullOutput: fullOutputSchema.required()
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
