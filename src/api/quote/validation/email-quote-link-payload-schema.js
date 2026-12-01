import joi from 'joi'
import { emailSchema, referencePattern } from '@defra/nrf-library'

export const emailQuoteLinkPayloadSchema = joi.object({
  reference: joi
    .string()
    .pattern(new RegExp(`^${referencePattern.source}$`))
    .required(),
  email: emailSchema
})
