import joi from 'joi'
import {
  developerFullNameSchema,
  emailSchema,
  jiraTicketSchema,
  maxInteger
} from '@defra/nrf-library'

export const addPayloadSchema = joi.object({
  email: emailSchema,
  requestor: developerFullNameSchema,
  jiraTicket: jiraTicketSchema,
  createdByEmail: emailSchema,
  createdByName: developerFullNameSchema
})

export const idParamSchema = joi.object({
  id: joi.number().integer().min(1).max(maxInteger).required()
})
