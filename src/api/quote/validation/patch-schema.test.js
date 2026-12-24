import { patchSchema } from './patch-schema.js'
import {
  legacyEdpsPayload,
  validImpactCallback as validPayload
} from '../../../test-utils/fixtures/quotePayloads.js'
import { IMPACT_REQUESTED_AT } from '../../../test-utils/fixtures/impact-requests.js'

const [validEdp] = validPayload.edps
const validImpactMeasurement = validEdp.impact.nitrogenTotal
const [validCatchment] = validEdp.catchments

const validate = (payload) =>
  patchSchema.validate(payload, { abortEarly: false })

const validateEdp = (fields) =>
  validate({ ...validPayload, edps: [{ ...validEdp, ...fields }] })

describe('patchSchema', () => {
  it('accepts a valid payload', () => {
    const { error } = validate(validPayload)
    expect(error).toBeUndefined()
  })

  it.each(['edpId', 'edpName', 'impact', 'catchments', 'fullOutput'])(
    'requires each EDP to have %s',
    (field) => {
      const { [field]: _, ...rest } = validEdp
      expect(validate({ ...validPayload, edps: [rest] }).error).toBeDefined()
    }
  )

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
    it("accepts a complete result shaped like the impact assessor's ImpactAssessmentResult", () => {
      const fullOutput = {
        rlb_id: 1,
        development: {
          id: 'dev-1',
          name: 'Example development',
          dwelling_category: 'House',
          source: 'quote',
          dwellings: 10,
          area_ha: 1.25
        },
        spatial: {
          wwtw_id: 42,
          wwtw_name: 'Example WwTW',
          wwtw_subcatchment: 'Upper Wensum',
          lpa_name: 'Broadland',
          dev_subcatchment: 'Upper Wensum',
          area_in_nn_catchment_ha: 1.25
        },
        land_use: {
          nitrogen_kg_yr: 12.5,
          phosphorus_kg_yr: 0.8,
          nitrogen_post_suds_kg_yr: 10.1,
          phosphorus_post_suds_kg_yr: 0.6
        },
        wastewater: {
          occupancy_rate: 2.4,
          water_usage_L_per_person_day: 110,
          daily_water_usage_L: 2640,
          nitrogen_conc_2025_2030_mg_L: 9,
          phosphorus_conc_2025_2030_mg_L: 0.5,
          nitrogen_conc_2030_onwards_mg_L: 9,
          phosphorus_conc_2030_onwards_mg_L: 0.25,
          nitrogen_temp_kg_yr: 8.7,
          phosphorus_temp_kg_yr: 0.48,
          nitrogen_perm_kg_yr: 8.7,
          phosphorus_perm_kg_yr: 0.24
        },
        total: { nitrogen_total_kg_yr: 18.8, phosphorus_total_kg_yr: 0.84 },
        catchment_impacts: [
          {
            catchment_id: '1001',
            catchment_name: 'River Wensum',
            nitrogen_total_kg_yr: 18.8,
            phosphorus_total_kg_yr: 0.84
          }
        ],
        provenance: {
          tables: {
            nn_catchments: {
              data_version: '2025-01',
              data_sync_run_id: '3f1c2b9e-6d4a-4c1e-9b7a-2e5f8d0c1a3b'
            }
          }
        }
      }

      expect(validateEdp({ fullOutput }).error).toBeUndefined()
    })

    it("accepts the impact assessor's result, including keys it doesn't type", () => {
      const { error } = validateEdp({
        fullOutput: { rlb_id: 1, anything: { nested: [1] } }
      })
      expect(error).toBeUndefined()
    })

    it('accepts a null wastewater and provenance', () => {
      const { error } = validateEdp({
        fullOutput: { wastewater: null, provenance: null }
      })
      expect(error).toBeUndefined()
    })

    it.each([
      ['an rlb_id that is not a number', { rlb_id: 'x' }],
      ['an rlb_id below 1', { rlb_id: 0 }],
      [
        'a total that is not a number',
        { total: { nitrogen_total_kg_yr: 'x' } }
      ],
      ['a wastewater that is not an object', { wastewater: 'x' }],
      ['catchment impacts that are not objects', { catchment_impacts: ['x'] }]
    ])('rejects %s', (_, fullOutput) => {
      expect(validateEdp({ fullOutput }).error).toBeDefined()
    })

    it('rejects a value that is not an object', () => {
      expect(validateEdp({ fullOutput: 'x' }).error).toBeDefined()
    })
  })

  describe('edps', () => {
    it('is required', () => {
      const { error } = validate({ impactRequestedAt: IMPACT_REQUESTED_AT })
      expect(error?.details.map(({ path }) => path)).toEqual([['edps']])
    })

    it('rejects an empty list', () => {
      const { error } = validate({
        edps: [],
        impactRequestedAt: IMPACT_REQUESTED_AT
      })
      expect(error?.details.map(({ path }) => path)).toEqual([['edps']])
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
    it('must be an integer', () => {
      const { error } = validateEdp({ edpId: 1.5 })
      expect(error).toBeDefined()
    })
  })

  describe('impact', () => {
    it('requires nitrogenTotal', () => {
      const { error } = validateEdp({
        impact: { phosphorusTotal: validImpactMeasurement }
      })
      expect(error).toBeDefined()
    })

    it('requires phosphorusTotal', () => {
      const { error } = validateEdp({
        impact: { nitrogenTotal: validImpactMeasurement }
      })
      expect(error).toBeDefined()
    })

    describe('impact measurement', () => {
      it('requires amount', () => {
        const { amount: _, ...rest } = validImpactMeasurement
        const { error } = validateEdp({
          impact: {
            nitrogenTotal: rest,
            phosphorusTotal: validImpactMeasurement
          }
        })
        expect(error).toBeDefined()
      })

      it('only accepts mg/I TP as unit', () => {
        const { error } = validateEdp({
          impact: {
            nitrogenTotal: { ...validImpactMeasurement, unit: 'kg/ha' },
            phosphorusTotal: validImpactMeasurement
          }
        })
        expect(error).toBeDefined()
      })

      it.each([
        ['outside the 1-4 range', { min: 1, max: 5 }],
        ['of 0', { min: 0, max: 1 }],
        ['that is not an integer', { min: 1.5, max: 2 }]
      ])('rejects a band %s', (_, band) => {
        const { error } = validateEdp({
          impact: {
            nitrogenTotal: { ...validImpactMeasurement, band },
            phosphorusTotal: validImpactMeasurement
          }
        })
        expect(error).toBeDefined()
      })
    })
  })

  describe('catchments', () => {
    it('accepts a list of catchments', () => {
      const { error } = validateEdp({ catchments: [validCatchment] })
      expect(error).toBeUndefined()
    })

    it('accepts an empty list', () => {
      const { error } = validateEdp({ catchments: [] })
      expect(error).toBeUndefined()
    })

    it.each(['label', 'catchmentId', 'catchmentOverlapPercentage'])(
      'requires %s',
      (field) => {
        const { [field]: _, ...rest } = validCatchment
        const { error } = validateEdp({ catchments: [rest] })
        expect(error).toBeDefined()
      }
    )

    it('accepts a null catchmentId', () => {
      const { error } = validateEdp({
        catchments: [{ ...validCatchment, catchmentId: null }]
      })
      expect(error).toBeUndefined()
    })

    it('rejects an overlap percentage above 100', () => {
      const { error } = validateEdp({
        catchments: [{ ...validCatchment, catchmentOverlapPercentage: 101 }]
      })
      expect(error).toBeDefined()
    })

    it('rejects a negative overlap percentage', () => {
      const { error } = validateEdp({
        catchments: [{ ...validCatchment, catchmentOverlapPercentage: -1 }]
      })
      expect(error).toBeDefined()
    })
  })

  describe('edp field limits', () => {
    it('rejects an edpName over 255 characters', () => {
      expect(validateEdp({ edpName: 'a'.repeat(256) }).error).toBeDefined()
      expect(validateEdp({ edpName: 'a'.repeat(255) }).error).toBeUndefined()
    })

    it('rejects a catchment id over 255 characters', () => {
      const catchment = (catchmentId) => ({ ...validCatchment, catchmentId })
      expect(
        validateEdp({ catchments: [catchment('1'.repeat(256))] }).error
      ).toBeDefined()
      expect(
        validateEdp({ catchments: [catchment('1'.repeat(255))] }).error
      ).toBeUndefined()
    })

    it('rejects a catchment label over 255 characters', () => {
      const catchment = (label) => ({ ...validCatchment, label })
      expect(
        validateEdp({ catchments: [catchment('a'.repeat(256))] }).error
      ).toBeDefined()
      expect(
        validateEdp({ catchments: [catchment('a'.repeat(255))] }).error
      ).toBeUndefined()
    })
  })
})
