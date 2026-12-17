import joi from 'joi'
import { maxInteger } from '@defra/nrf-library'

/** The id of a record in a route's path */
export const idParamSchema = joi.object({
  id: joi.number().integer().min(1).max(maxInteger).required()
})
