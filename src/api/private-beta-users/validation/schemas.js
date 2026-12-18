import joi from 'joi'
import {
  developerFullNameSchema,
  emailSchema,
  jiraTicketSchema
} from '@defra/nrf-library'

export const addPayloadSchema = joi.object({
  email: emailSchema,
  requestor: developerFullNameSchema,
  jiraTicket: jiraTicketSchema,
  createdByEmail: emailSchema,
  createdByName: developerFullNameSchema
})

export const checkPayloadSchema = joi.object({
  email: emailSchema
})
