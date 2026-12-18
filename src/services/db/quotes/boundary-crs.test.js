import { getBoundaryCrs } from './boundary-crs.js'
import { boundaryGeojson } from '../../../test-utils/fixtures/boundaryGeojson.js'

describe('getBoundaryCrs', () => {
  it('reads the SRID from the crs member', () => {
    expect(
      getBoundaryCrs({ crs: boundaryGeojson.boundaryGeometryOriginal.crs })
    ).toBe(27700)
  })

  it('defaults to WGS84 when the geometry has no crs', () => {
    expect(getBoundaryCrs({})).toBe(4326)
  })
})
