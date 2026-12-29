import {
  dbGetBoundaryToAssess,
  dbSaveRequestToUseBoundary
} from './request-to-use-boundary.js'
import {
  boundaryFilename,
  boundaryGeojson,
  boundaryGeometryWgs84,
  drawnRequestToUseBoundary
} from '../../../test-utils/fixtures/boundaryGeojson.js'
import {
  testQuoteId,
  testReference
} from '../../../test-utils/fixtures/quotePayloads.js'
import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'

describe('dbSaveRequestToUseBoundary', () => {
  it.each([
    {
      case: "the new boundary's LPAs",
      lpaNames: QUOTE_LPA_NAMES,
      saved: JSON.stringify(QUOTE_LPA_NAMES)
    },
    { case: 'no LPAs when they are not known', lpaNames: null, saved: null }
  ])(
    'should replace the boundary in its original CRS, with its entry type, file name and $case',
    async ({ lpaNames, saved }) => {
      const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

      await dbSaveRequestToUseBoundary({
        db,
        quoteId: testQuoteId,
        boundary: {
          boundaryEntryType: 'upload',
          boundaryFilename,
          boundaryGeojson
        },
        lpaNames
      })

      const [sql, params] = db.query.mock.calls[0]
      expect(sql).toContain('lpas = $6')
      expect(params).toEqual([
        testQuoteId,
        'upload',
        JSON.stringify(boundaryGeojson.boundaryGeometryOriginal),
        27700,
        boundaryFilename,
        saved
      ])
    }
  )

  it('should clear the file name for a drawn boundary', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

    await dbSaveRequestToUseBoundary({
      db,
      quoteId: testQuoteId,
      boundary: drawnRequestToUseBoundary
    })

    expect(db.query.mock.calls[0][1][4]).toBeNull()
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
