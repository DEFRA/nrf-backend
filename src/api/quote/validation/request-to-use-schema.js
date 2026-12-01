import joi from 'joi'
import {
  planningTypeSchema,
  referenceParam,
  sanitizedText
} from '@defra/nrf-library'

const MAX_FULL_NAME_LENGTH = 255

export const developerFullNameSchema =
  sanitizedText(MAX_FULL_NAME_LENGTH).min(1)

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
