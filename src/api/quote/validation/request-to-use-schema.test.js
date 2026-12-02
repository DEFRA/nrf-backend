import {
  amendmentSchema,
  developerFullNameSchema,
  quoteAnswersSchema
} from './request-to-use-schema.js'
import {
  commitmentOriginalNrlAmendment,
  commitmentRequestToUse
} from '../../../test-utils/fixtures/quotePayloads.js'

const { quote } = commitmentRequestToUse
const { originalNrlReference } = commitmentOriginalNrlAmendment

describe('developerFullNameSchema', () => {
  it.each([
    ['empty', ''],
    ['only angle brackets', '<>'],
    ['longer than 255 characters', 'a'.repeat(256)]
  ])('rejects a name that is %s', (_name, name) => {
    expect(developerFullNameSchema.validate(name).error).toBeDefined()
  })

  it('accepts a name of 255 characters', () => {
    expect(
      developerFullNameSchema.validate('a'.repeat(255)).error
    ).toBeUndefined()
  })

  it('strips angle brackets', () => {
    expect(developerFullNameSchema.validate('<b>Sam</b>').value).toBe('bSam/b')
  })
})

describe('amendmentSchema', () => {
  it.each([
    ['not an amendment', { isAmendment: false }],
    [
      'an amendment to a permission that did not use the levy',
      { isAmendment: true, isOriginalNrl: false }
    ],
    [
      'an amendment to a permission that used the levy',
      commitmentOriginalNrlAmendment
    ]
  ])('accepts %s', (_name, amendment) => {
    expect(amendmentSchema.validate(amendment).error).toBeUndefined()
  })

  it.each([
    ['no amendment answer', {}, 'isAmendment', 'any.required'],
    [
      'an amendment with no original permission answer',
      { isAmendment: true },
      'isOriginalNrl',
      'any.required'
    ],
    [
      'an original permission answer on a non-amendment',
      { isAmendment: false, isOriginalNrl: false },
      'isOriginalNrl',
      'any.unknown'
    ],
    [
      'an original reference when the permission did not use the levy',
      { isAmendment: true, isOriginalNrl: false, originalNrlReference },
      'originalNrlReference',
      'any.unknown'
    ],
    [
      'no original reference when the permission used the levy',
      { isAmendment: true, isOriginalNrl: true },
      'originalNrlReference',
      'any.required'
    ],
    [
      'a malformed original reference',
      { isAmendment: true, isOriginalNrl: true, originalNrlReference: 'NRL-1' },
      'originalNrlReference',
      'string.pattern.base'
    ]
  ])('rejects %s', (_name, amendment, field, type) => {
    const { error } = amendmentSchema.validate(amendment)

    expect(error.details).toEqual([
      expect.objectContaining({ path: [field], type })
    ])
  })
})

describe('quoteAnswersSchema', () => {
  it.each([
    ['planning type is unknown', { planningType: 'permitted-development' }],
    ['planning type is missing', { planningType: undefined }],
    ['housing units are sent', { housingUnits: 10 }]
  ])('rejects the quote answers when the %s', (_name, overrides) => {
    const { error } = quoteAnswersSchema.validate({ ...quote, ...overrides })

    expect(error).toBeDefined()
  })

  it('accepts a planning type', () => {
    expect(quoteAnswersSchema.validate(quote).error).toBeUndefined()
  })
})
