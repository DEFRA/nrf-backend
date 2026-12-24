import { commitmentCertificateSchema } from './commitment-certificate-schema.js'
import { boundaryGeojson } from '../../../test-utils/fixtures/boundaryGeojson.js'
import { HOSTILE_FILENAMES } from '../../../test-utils/fixtures/invalid-inputs.js'
import {
  anotherEdp,
  templateVersionSent
} from '../../../test-utils/fixtures/quotePayloads.js'
import { buildCommitmentCertificatePayload } from '../../../test-utils/quote-request-helpers.js'

const { boundaryGeometryOriginal } = boundaryGeojson

/**
 * @param {Record<string, unknown>} geometryOverrides
 * @returns {import('joi').ValidationError | undefined}
 */
const validateGeometry = (geometryOverrides) =>
  commitmentCertificateSchema.validate(
    buildCommitmentCertificatePayload({
      reassessImpact: {
        boundary: {
          boundaryEntryType: 'draw',
          boundaryGeojson: {
            ...boundaryGeojson,
            boundaryGeometryOriginal: {
              ...boundaryGeometryOriginal,
              ...geometryOverrides
            }
          }
        }
      }
    })
  ).error

describe('commitmentCertificateSchema', () => {
  it('accepts a payload with no re-assessment', () => {
    expect(
      commitmentCertificateSchema.validate(buildCommitmentCertificatePayload())
        .error
    ).toBeUndefined()
  })

  it('accepts a units-only re-assessment', () => {
    expect(
      commitmentCertificateSchema.validate(
        buildCommitmentCertificatePayload({ reassessImpact: {} })
      ).error
    ).toBeUndefined()
  })

  it('accepts a new polygon boundary in an EPSG CRS', () => {
    expect(validateGeometry({})).toBeUndefined()
  })

  it('accepts a boundary with no crs', () => {
    expect(validateGeometry({ crs: undefined })).toBeUndefined()
  })

  it.each([
    ['a geometry type PostGIS boundaries are not', { type: 'Point' }],
    ['no coordinates', { coordinates: undefined }],
    ['empty coordinates', { coordinates: [] }],
    [
      'a CRS that is not an EPSG code',
      { crs: { type: 'name', properties: { name: 'EPSG:not-a-code' } } }
    ]
  ])('rejects a new boundary with %s', (_name, overrides) => {
    expect(validateGeometry(overrides)).toBeDefined()
  })

  it('rejects an uploaded boundary file name with unsafe characters', () => {
    const { error } = commitmentCertificateSchema.validate(
      buildCommitmentCertificatePayload({
        reassessImpact: {
          boundary: {
            boundaryEntryType: 'upload',
            boundaryFilename: HOSTILE_FILENAMES[0],
            boundaryGeojson
          }
        }
      })
    )
    expect(error).toBeDefined()
  })

  it.each([
    ['no EDP', []],
    [
      'two EDPs',
      [
        boundaryGeojson.intersectingEdps[0],
        { ...boundaryGeojson.intersectingEdps[0], edpId: anotherEdp.edpId }
      ]
    ]
  ])('rejects a new boundary in %s', (_name, intersectingEdps) => {
    const { error } = commitmentCertificateSchema.validate(
      buildCommitmentCertificatePayload({
        reassessImpact: {
          boundary: {
            boundaryEntryType: 'draw',
            boundaryGeojson: { ...boundaryGeojson, intersectingEdps }
          }
        }
      })
    )
    expect(error).toBeDefined()
  })

  describe('template version', () => {
    it('is 1 when the request sends none', () => {
      const { value } = commitmentCertificateSchema.validate(
        buildCommitmentCertificatePayload()
      )

      expect(value.templateVersion).toBe(1)
    })

    it('is the version the request sends', () => {
      const { value } = commitmentCertificateSchema.validate(
        buildCommitmentCertificatePayload({
          templateVersion: templateVersionSent
        })
      )

      expect(value.templateVersion).toBe(templateVersionSent)
    })

    it('rejects 0, naming the field', () => {
      const { error } = commitmentCertificateSchema.validate(
        buildCommitmentCertificatePayload({ templateVersion: 0 })
      )

      expect(error?.details).toEqual([
        expect.objectContaining({ path: ['templateVersion'] })
      ])
    })
  })
})
