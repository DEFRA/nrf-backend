import joi from 'joi'
import {
  planningTypeSchema,
  postcodeSchema,
  referenceParam,
  sanitizedText
} from '@defra/nrf-library'

const MAX_TEXT_LENGTH = 255

export const developerFullNameSchema = sanitizedText(MAX_TEXT_LENGTH).min(1)

export const addressSchema = joi.object({
  addressLine1: sanitizedText(MAX_TEXT_LENGTH).min(1).required(),
  addressLine2: sanitizedText(MAX_TEXT_LENGTH).allow('').optional(),
  townOrCity: sanitizedText(MAX_TEXT_LENGTH).min(1).required(),
  county: sanitizedText(MAX_TEXT_LENGTH).allow('').optional(),
  postcode: postcodeSchema
})

// isOriginalNrl only applies to an amendment, and the original reference only
// when the original permission was committed to the levy.
export const amendmentSchema = joi.object({
  isAmendment: joi.boolean().required(),
  isOriginalNrl: joi.boolean().when('isAmendment', {
    is: true,
    then: joi.required(),
    otherwise: joi.forbidden()
  }),
  originalNrlReference: referenceParam.when('isOriginalNrl', {
    is: true,
    then: joi.required(),
    otherwise: joi.forbidden()
  })
})

// The quote answers as they stand in the user's session, which they may have
// changed since the quote was created.
export const quoteAnswersSchema = joi.object({
  planningType: planningTypeSchema
})
