import { boundaryFilename } from '../../../test-utils/fixtures/boundaryGeojson.js'
import { INVALID_EMAIL } from '../../../test-utils/fixtures/emails.js'
import {
  HOSTILE_FILENAMES,
  UNEXPECTED_FIELD
} from '../../../test-utils/fixtures/invalid-inputs.js'
import {
  anotherEdp,
  validQuotePayload
} from '../../../test-utils/fixtures/quotePayloads.js'
import { quoteSchema } from './post-schema.js'

const validPayload = validQuotePayload

const validate = (payload) =>
  quoteSchema.validate(payload, { abortEarly: false })

describe('quoteSchema', () => {
  describe('boundaryEntryType', () => {
    it('accepts draw', () => {
      const { error } = validate(validPayload)
      expect(error).toBeUndefined()
    })

    it('accepts upload', () => {
      const { error } = validate({
        ...validPayload,
        boundaryEntryType: 'upload',
        boundaryFilename
      })
      expect(error).toBeUndefined()
    })

    it('rejects an invalid value', () => {
      const { error } = validate({
        ...validPayload,
        boundaryEntryType: 'sketch'
      })
      expect(error).toBeDefined()
    })

    it('is required', () => {
      const { boundaryEntryType: _, ...rest } = validPayload
      const { error } = validate(rest)
      expect(error).toBeDefined()
    })
  })

  describe('boundaryGeojson', () => {
    it('is required', () => {
      const { boundaryGeojson: _, ...rest } = validPayload
      const { error } = validate(rest)
      expect(error).toBeDefined()
    })

    it('must be an object', () => {
      const { error } = validate({
        ...validPayload,
        boundaryGeojson: 'not-an-object'
      })
      expect(error).toBeDefined()
    })

    it('accepts a valid object', () => {
      const { error } = validate(validPayload)
      expect(error).toBeUndefined()
    })

    it('rejects a boundary geometry PostGIS cannot save', () => {
      const { error } = validate({
        ...validPayload,
        boundaryGeojson: {
          ...validPayload.boundaryGeojson,
          boundaryGeometryOriginal: {}
        }
      })
      expect(error).toBeDefined()
    })

    it('accepts an uploaded boundary that also carries its file name', () => {
      const { error } = validate({
        ...validPayload,
        boundaryEntryType: 'upload',
        boundaryFilename,
        boundaryGeojson: {
          ...validPayload.boundaryGeojson,
          boundaryFilename
        }
      })
      expect(error).toBeUndefined()
    })

    it.each([
      ['a hostile file name', { boundaryFilename: HOSTILE_FILENAMES[0] }],
      ['any other extra key', UNEXPECTED_FIELD]
    ])('rejects a boundary with %s', (_name, extra) => {
      const { error } = validate({
        ...validPayload,
        boundaryGeojson: { ...validPayload.boundaryGeojson, ...extra }
      })
      expect(error).toBeDefined()
    })

    it.each([
      ['no EDP', []],
      [
        'two EDPs',
        [
          validPayload.boundaryGeojson.intersectingEdps[0],
          {
            ...validPayload.boundaryGeojson.intersectingEdps[0],
            edpId: anotherEdp.edpId
          }
        ]
      ],
      [
        'an EDP without its id',
        [{ label: validPayload.boundaryGeojson.intersectingEdps[0].label }]
      ]
    ])('rejects a boundary in %s', (_name, intersectingEdps) => {
      const { error } = validate({
        ...validPayload,
        boundaryGeojson: { ...validPayload.boundaryGeojson, intersectingEdps }
      })
      expect(error).toBeDefined()
    })
  })

  describe('boundaryFilename', () => {
    it('is optional for draw entries', () => {
      const { error } = validate(validPayload)
      expect(error).toBeUndefined()
    })

    it('accepts a .shp filename', () => {
      const { error } = validate({
        ...validPayload,
        boundaryEntryType: 'upload',
        boundaryFilename
      })
      expect(error).toBeUndefined()
    })

    it('is required when boundaryEntryType is upload', () => {
      const { error } = validate({
        ...validPayload,
        boundaryEntryType: 'upload'
      })
      expect(error).toBeDefined()
    })

    it('rejects null when boundaryEntryType is upload', () => {
      const { error } = validate({
        ...validPayload,
        boundaryEntryType: 'upload',
        boundaryFilename: null
      })
      expect(error).toBeDefined()
    })

    it('accepts null for draw entries', () => {
      const { error } = validate({
        ...validPayload,
        boundaryFilename: null
      })
      expect(error).toBeUndefined()
    })

    it('rejects a filename longer than 255 characters', () => {
      const { error } = validate({
        ...validPayload,
        boundaryFilename: `${'a'.repeat(252)}.shp`
      })
      expect(error).toBeDefined()
    })

    it.each([
      ...HOSTILE_FILENAMES,
      'boundary\nINFO fake log.shp',
      '../../etc/passwd.shp'
    ])('rejects hostile filename %j', (hostile) => {
      const { error } = validate({
        ...validPayload,
        boundaryEntryType: 'upload',
        boundaryFilename: hostile
      })
      expect(error).toBeDefined()
    })
  })

  describe('housingUnits', () => {
    it('is required', () => {
      const { housingUnits: _, ...rest } = validPayload
      const { error } = validate(rest)
      expect(error).toBeDefined()
    })

    it('must be at least 1', () => {
      const { error } = validate({
        ...validPayload,
        housingUnits: 0
      })
      expect(error).toBeDefined()
    })

    it('must not exceed 999999', () => {
      const { error } = validate({
        ...validPayload,
        housingUnits: 1000000
      })
      expect(error).toBeDefined()
    })

    it('must be an integer', () => {
      const { error } = validate({
        ...validPayload,
        housingUnits: 1.5
      })
      expect(error).toBeDefined()
    })
  })

  describe('email', () => {
    it('is required', () => {
      const { email: _, ...rest } = validPayload
      const { error } = validate(rest)
      expect(error).toBeDefined()
    })

    it('rejects an invalid email', () => {
      const { error } = validate({ ...validPayload, email: INVALID_EMAIL })
      expect(error).toBeDefined()
    })

    it('rejects an email with whitespace', () => {
      const { error } = validate({
        ...validPayload,
        email: 'user @example.com'
      })
      expect(error).toBeDefined()
    })

    it('rejects an email exceeding 254 characters', () => {
      const local = 'a'.repeat(10)
      const domain = `${'b'.repeat(63)}.${'b'.repeat(63)}.${'b'.repeat(63)}.${'b'.repeat(49)}.co`
      const email = `${local}@${domain}`
      expect(email.length).toBe(255)
      const { error } = validate({ ...validPayload, email })
      expect(error).toBeDefined()
    })

    it('accepts an email at the 254 character boundary', () => {
      const local = 'a'.repeat(10)
      const domain = `${'b'.repeat(63)}.${'b'.repeat(63)}.${'b'.repeat(63)}.${'b'.repeat(48)}.co`
      const email = `${local}@${domain}`
      expect(email.length).toBe(254)
      const { error } = validate({ ...validPayload, email })
      expect(error).toBeUndefined()
    })
  })
})
