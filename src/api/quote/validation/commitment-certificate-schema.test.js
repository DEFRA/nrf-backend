import { commitmentCertificateSchema } from './commitment-certificate-schema.js'
import { boundaryGeojson } from '../../../test-utils/fixtures/boundaryGeojson.js'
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
            boundaryFilename: 'site<script>.geojson',
            boundaryGeojson
          }
        }
      })
    )
    expect(error).toBeDefined()
  })
})
