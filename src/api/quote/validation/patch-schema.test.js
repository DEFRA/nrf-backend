import { patchSchema } from './patch-schema.js'
import { legacyEdpsPayload } from '../../../test-utils/fixtures/quotePayloads.js'
import { IMPACT_REQUESTED_AT } from '../../../test-utils/fixtures/impact-requests.js'

const validImpactMeasurement = {
  amount: 1.5,
  unit: 'mg/I TP',
  band: { min: 1, max: 2 }
}

const validEdp = {
  edpId: 1,
  edpName: 'Norfolk Fens east',
  impact: {
    nitrogenTotal: validImpactMeasurement,
    phosphorusTotal: validImpactMeasurement
  },
  catchments: [],
  fullOutput: {}
}

const validPayload = { edps: [validEdp], impactRequestedAt: IMPACT_REQUESTED_AT }

const validate = (payload) =>
  patchSchema.validate(payload, { abortEarly: false })

const validateEdp = (fields) =>
  validate({ ...validPayload, edps: [{ ...validEdp, ...fields }] })

describe('patchSchema', () => {
  it('accepts a valid payload', () => {
    const { error } = validate(validPayload)
    expect(error).toBeUndefined()
  })

  it.each(['levyGbp', 'edpStartDate'])(
    'rejects a callback that still sends the %s',
    (field) => {
      const { error } = validate({
        ...legacyEdpsPayload,
        impactRequestedAt: IMPACT_REQUESTED_AT
      })
      expect(error?.details.map(({ path }) => path.at(-1))).toContain(field)
    }
  )

  describe('impactRequestedAt', () => {
    it('accepts an ISO date-time and converts it to a Date', () => {
      const { error, value } = validate(validPayload)
      expect(error).toBeUndefined()
      expect(value.impactRequestedAt).toEqual(new Date(IMPACT_REQUESTED_AT))
    })

    it('is required', () => {
      const { impactRequestedAt: _, ...rest } = validPayload
      expect(validate(rest).error).toBeDefined()
    })

    it('rejects a value that is not a date', () => {
      expect(
        validate({ ...validPayload, impactRequestedAt: 'yesterday' }).error
      ).toBeDefined()
    })
  })

  describe('fullOutput', () => {
    it('accepts any object', () => {
      const { error } = validateEdp({
        fullOutput: { anything: { nested: [1] } }
      })
      expect(error).toBeUndefined()
    })

    it('is required', () => {
      const { fullOutput: _, ...rest } = validEdp
      expect(validate({ ...validPayload, edps: [rest] }).error).toBeDefined()
    })

    it('rejects a value that is not an object', () => {
      expect(validateEdp({ fullOutput: 'x' }).error).toBeDefined()
    })
  })

  describe('edps', () => {
    it('is required', () => {
      const { error } = validate({})
      expect(error).toBeDefined()
    })

    it('rejects an empty list', () => {
      const { error } = validate({ edps: [] })
      expect(error).toBeDefined()
    })

    it('accepts multiple EDPs', () => {
      const { error } = validate({
        ...validPayload,
        edps: [validEdp, validEdp]
      })
      expect(error).toBeUndefined()
    })
  })

  describe('edpId', () => {
    it('is required', () => {
      const { edpId: _, ...rest } = validEdp
      const { error } = validate({ ...validPayload, edps: [rest] })
      expect(error).toBeDefined()
    })

    it('must be an integer', () => {
      const { error } = validate({
        ...validPayload,
        edps: [{ ...validEdp, edpId: 1.5 }]
      })
      expect(error).toBeDefined()
    })
  })

  describe('edpName', () => {
    it('is required', () => {
      const { edpName: _, ...rest } = validEdp
      const { error } = validate({ ...validPayload, edps: [rest] })
      expect(error).toBeDefined()
    })
  })

  describe('impact', () => {
    it('is required', () => {
      const { impact: _, ...rest } = validEdp
      const { error } = validate({ ...validPayload, edps: [rest] })
      expect(error).toBeDefined()
    })

    it('requires nitrogenTotal', () => {
      const { error } = validate({
        ...validPayload,
        edps: [
          {
            ...validEdp,
            impact: { phosphorusTotal: validImpactMeasurement }
          }
        ]
      })
      expect(error).toBeDefined()
    })

    it('requires phosphorusTotal', () => {
      const { error } = validate({
        ...validPayload,
        edps: [
          {
            ...validEdp,
            impact: { nitrogenTotal: validImpactMeasurement }
          }
        ]
      })
      expect(error).toBeDefined()
    })

    describe('impact measurement', () => {
      it('requires amount', () => {
        const { amount: _, ...rest } = validImpactMeasurement
        const { error } = validate({
          ...validPayload,
          edps: [
            {
              ...validEdp,
              impact: {
                nitrogenTotal: rest,
                phosphorusTotal: validImpactMeasurement
              }
            }
          ]
        })
        expect(error).toBeDefined()
      })

      it('only accepts mg/I TP as unit', () => {
        const { error } = validate({
          ...validPayload,
          edps: [
            {
              ...validEdp,
              impact: {
                nitrogenTotal: { ...validImpactMeasurement, unit: 'kg/ha' },
                phosphorusTotal: validImpactMeasurement
              }
            }
          ]
        })
        expect(error).toBeDefined()
      })

      it.each([
        ['outside the 1-4 range', { min: 1, max: 5 }],
        ['of 0', { min: 0, max: 1 }],
        ['that is not an integer', { min: 1.5, max: 2 }]
      ])('rejects a band %s', (_, band) => {
        const { error } = validate({
          ...validPayload,
          edps: [
            {
              ...validEdp,
              impact: {
                nitrogenTotal: { ...validImpactMeasurement, band },
                phosphorusTotal: validImpactMeasurement
              }
            }
          ]
        })
        expect(error).toBeDefined()
      })
    })
  })

  describe('catchments', () => {
    const validCatchment = {
      label: 'Broads SAC',
      catchmentId: '27',
      catchmentOverlapPercentage: 67.4
    }

    it('accepts a list of catchments', () => {
      const { error } = validate({
        ...validPayload,
        edps: [{ ...validEdp, catchments: [validCatchment] }]
      })
      expect(error).toBeUndefined()
    })

    it('is required', () => {
      const { catchments: _, ...rest } = validEdp
      expect(validate({ ...validPayload, edps: [rest] }).error).toBeDefined()
    })

    it('accepts an empty list', () => {
      const { error } = validate({
        ...validPayload,
        edps: [{ ...validEdp, catchments: [] }]
      })
      expect(error).toBeUndefined()
    })

    it.each(['label', 'catchmentId', 'catchmentOverlapPercentage'])(
      'requires %s',
      (field) => {
        const { [field]: _, ...rest } = validCatchment
        const { error } = validate({
          ...validPayload,
          edps: [{ ...validEdp, catchments: [rest] }]
        })
        expect(error).toBeDefined()
      }
    )

    it('accepts a null catchmentId', () => {
      const { error } = validate({
        ...validPayload,
        edps: [
          {
            ...validEdp,
            catchments: [{ ...validCatchment, catchmentId: null }]
          }
        ]
      })
      expect(error).toBeUndefined()
    })

    it('rejects an overlap percentage above 100', () => {
      const { error } = validate({
        ...validPayload,
        edps: [
          {
            ...validEdp,
            catchments: [{ ...validCatchment, catchmentOverlapPercentage: 101 }]
          }
        ]
      })
      expect(error).toBeDefined()
    })

    it('rejects a negative overlap percentage', () => {
      const { error } = validate({
        ...validPayload,
        edps: [
          {
            ...validEdp,
            catchments: [{ ...validCatchment, catchmentOverlapPercentage: -1 }]
          }
        ]
      })
      expect(error).toBeDefined()
    })
  })

  describe('edp field limits', () => {
    it('rejects an edpName over 255 characters', () => {
      expect(validateEdp({ edpName: 'a'.repeat(256) }).error).toBeDefined()
      expect(validateEdp({ edpName: 'a'.repeat(255) }).error).toBeUndefined()
    })

    it('rejects a catchment label over 255 characters', () => {
      const catchment = (label) => ({
        label,
        catchmentId: '27',
        catchmentOverlapPercentage: 50
      })
      expect(
        validateEdp({ catchments: [catchment('a'.repeat(256))] }).error
      ).toBeDefined()
      expect(
        validateEdp({ catchments: [catchment('a'.repeat(255))] }).error
      ).toBeUndefined()
    })
  })
})
