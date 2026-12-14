import joi from 'joi'
import { emailSchema, sanitizedText } from '@defra/nrf-library'
import { INTERNAL_STAFF_ACCESS_TYPES } from '../../../common/constants/internal-staff-access.js'

const MAX_ID = 2147483647
const MAX_NAME_LENGTH = 255

const accessType = joi
  .string()
  .valid(...INTERNAL_STAFF_ACCESS_TYPES)
  .required()

export const listQuerySchema = joi.object({ accessType })

export const addPayloadSchema = joi.object({
  accessType,
  email: emailSchema,
  createdByEmail: emailSchema,
  createdByName: sanitizedText(MAX_NAME_LENGTH).min(1).required()
})

export const idParamSchema = joi.object({
  id: joi.number().integer().min(1).max(MAX_ID).required()
})
