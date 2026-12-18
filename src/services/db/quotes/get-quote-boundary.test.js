import { boundaryGeojson } from '../../../test-utils/fixtures/boundaryGeojson.js'
import { dbGetQuoteBoundary } from './get-quote-boundary.js'

describe('dbGetQuoteBoundary', () => {
  it('returns the saved boundary as GeoJSON naming its CRS', async () => {
    const { boundaryGeometryOriginal } = boundaryGeojson
    const db = {
      query: vi.fn().mockResolvedValue({
        rows: [{ boundary: JSON.stringify(boundaryGeometryOriginal) }]
      })
    }

    const boundary = await dbGetQuoteBoundary({ db, quoteId: 42 })

    const [sql, params] = db.query.mock.calls[0]
    // Option 2 adds a short `crs` member, so a BNG boundary keeps its CRS
    expect(sql).toContain('ST_AsGeoJSON(boundary_geodata, 9, 2)')
    expect(params).toEqual([42])
    expect(boundary).toEqual(boundaryGeometryOriginal)
  })

  it('returns null when the quote does not exist', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) }

    expect(await dbGetQuoteBoundary({ db, quoteId: 42 })).toBeNull()
  })
})
