import joi from 'joi'
import {
  developerFullNameSchema,
  emailSchema,
  INTERNAL_STAFF_ACCESS_TYPES,
  maxInteger
} from '@defra/nrf-library'

const accessType = joi
  .string()
  .valid(...Object.values(INTERNAL_STAFF_ACCESS_TYPES))
  .required()

export const listQuerySchema = joi.object({ accessType })

export const addPayloadSchema = joi.object({
  accessType,
  email: emailSchema,
  createdByEmail: emailSchema,
  createdByName: developerFullNameSchema
})

export const checkPayloadSchema = joi.object({
  accessType,
  email: emailSchema
})

export const idParamSchema = joi.object({
  id: joi.number().integer().min(1).max(maxInteger).required()
})
