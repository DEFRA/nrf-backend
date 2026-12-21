import {
  dbGetBoundaryToAssess,
  dbSaveRequestToUseBoundary
} from './request-to-use-boundary.js'
import {
  boundaryFilename,
  boundaryGeojson,
  boundaryGeometryWgs84
} from '../../../test-utils/fixtures/boundaryGeojson.js'
import {
  testQuoteId,
  testReference
} from '../../../test-utils/fixtures/quotePayloads.js'

describe('dbSaveRequestToUseBoundary', () => {
  it('should replace the boundary in its original CRS, with its entry type and file name, and clear its LPAs', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

    await dbSaveRequestToUseBoundary({
      db,
      quoteId: testQuoteId,
      boundary: {
        boundaryEntryType: 'upload',
        boundaryFilename,
        boundaryGeojson
      }
    })

    const [sql, params] = db.query.mock.calls[0]
    expect(sql).toContain('UPDATE quotes')
    expect(sql).toContain('lpas = NULL')
    expect(params).toEqual([
      testQuoteId,
      'upload',
      JSON.stringify(boundaryGeojson.boundaryGeometryOriginal),
      27700,
      boundaryFilename
    ])
  })

  it('should clear the file name for a drawn boundary', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

    await dbSaveRequestToUseBoundary({
      db,
      quoteId: testQuoteId,
      boundary: { boundaryEntryType: 'draw', boundaryGeojson }
    })

    expect(db.query.mock.calls[0][1].at(-1)).toBeNull()
  })
})

describe('dbGetBoundaryToAssess', () => {
  it('should return the saved boundary in British National Grid, naming its CRS', async () => {
    const db = {
      query: vi
        .fn()
        .mockResolvedValue({ rows: [{ geometry: boundaryGeometryWgs84 }] })
    }

    const boundary = await dbGetBoundaryToAssess({
      db,
      reference: testReference
    })

    expect(db.query.mock.calls[0][1]).toEqual([testReference, 27700])
    expect(boundary).toEqual({
      ...boundaryGeometryWgs84,
      crs: boundaryGeojson.boundaryGeometryOriginal.crs
    })
  })
})
