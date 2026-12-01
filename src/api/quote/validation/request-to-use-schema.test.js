import {
  addressSchema,
  amendmentSchema,
  quoteAnswersSchema
} from './request-to-use-schema.js'
import { commitmentRequestToUse } from '../../../test-utils/fixtures/quotePayloads.js'

const { address, quote } = commitmentRequestToUse

describe('addressSchema', () => {
  it.each([
    ['postcode is too long', { postcode: 'SW1A 1AAA1' }],
    ['postcode has no digits', { postcode: 'ABCDE' }],
    ['first line is empty', { addressLine1: '' }],
    ['first line is only angle brackets', { addressLine1: '<>' }],
    ['town is missing', { townOrCity: undefined }],
    ['second line is too long', { addressLine2: 'a'.repeat(256) }]
  ])('rejects an address when the %s', (_name, overrides) => {
    const { error } = addressSchema.validate({ ...address, ...overrides })

    expect(error).toBeDefined()
  })

  it('normalises the postcode', () => {
    const { value } = addressSchema.validate({
      ...address,
      postcode: ' sw1a-1aa '
    })

    expect(value.postcode).toBe('SW1A1AA')
  })

  it('accepts empty optional lines', () => {
    const { error } = addressSchema.validate({
      ...address,
      addressLine2: '',
      county: ''
    })

    expect(error).toBeUndefined()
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
      {
        isAmendment: true,
        isOriginalNrl: true,
        originalNrlReference: 'NRL-000042'
      }
    ]
  ])('accepts %s', (_name, amendment) => {
    expect(amendmentSchema.validate(amendment).error).toBeUndefined()
  })

  it.each([
    ['an amendment with no original permission answer', { isAmendment: true }],
    [
      'an original permission answer on a non-amendment',
      { isAmendment: false, isOriginalNrl: true }
    ],
    [
      'an original reference when the permission did not use the levy',
      {
        isAmendment: true,
        isOriginalNrl: false,
        originalNrlReference: 'NRL-000042'
      }
    ],
    [
      'no original reference when the permission used the levy',
      { isAmendment: true, isOriginalNrl: true }
    ],
    [
      'a malformed original reference',
      { isAmendment: true, isOriginalNrl: true, originalNrlReference: 'NRL-1' }
    ]
  ])('rejects %s', (_name, amendment) => {
    expect(amendmentSchema.validate(amendment).error).toBeDefined()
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
