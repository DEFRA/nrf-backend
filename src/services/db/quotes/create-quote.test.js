import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'
import { validQuotePayload } from '../../../test-utils/fixtures/quotePayloads.js'
import { dbCreateQuote } from './create-quote.js'
import { boundaryFilename } from '../../../test-utils/fixtures/boundaryGeojson.js'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-03-23T00:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('dbCreateQuote', () => {
  const mockUserId = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'
  const mockQuoteRow = { id: 1, reference: 'NRL-000001' }

  const mockBoundaryGeojson = {
    boundaryGeometryOriginal: {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0]
        ]
      ],
      crs: { properties: { name: 'urn:ogc:def:crs:EPSG::27700' } }
    },
    intersectingEdps: ['EDP-001']
  }

  const mockDb = () => ({
    query: vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ id: mockUserId, created: true }] })
      .mockResolvedValueOnce({ rows: [mockQuoteRow] })
  })

  it('should create a new user and insert quote with all fields', async () => {
    const db = mockDb()

    const result = await dbCreateQuote({
      db,
      quoteData: {
        planningType: 'full-planning-permission',
        email: 'developer@housebuilder.com',
        boundaryEntryType: 'upload',
        boundaryGeojson: mockBoundaryGeojson,
        boundaryFilename,
        housingUnits: 10,
        lpaNames: QUOTE_LPA_NAMES
      }
    })

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO users'),
      ['developer@housebuilder.com']
    )
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO quotes (quote_creator_user_id,'),
      [
        mockUserId,
        'full-planning-permission',
        'upload',
        JSON.stringify(mockBoundaryGeojson.boundaryGeometryOriginal),
        27700,
        boundaryFilename,
        10,
        false,
        '2026-03-23T00:00:00.000Z',
        JSON.stringify(QUOTE_LPA_NAMES)
      ]
    )
    expect(result).toEqual({
      ...mockQuoteRow,
      userId: mockUserId,
      userCreated: true,
      lpaNames: QUOTE_LPA_NAMES
    })
  })

  it('should pass null for boundaryFilename when not provided', async () => {
    const db = mockDb()

    await dbCreateQuote({
      db,
      quoteData: {
        planningType: 'full-planning-permission',
        email: 'developer@housebuilder.com',
        boundaryEntryType: 'draw',
        boundaryGeojson: mockBoundaryGeojson,
        housingUnits: 10
      }
    })

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO quotes'),
      [
        mockUserId,
        'full-planning-permission',
        'draw',
        JSON.stringify(mockBoundaryGeojson.boundaryGeometryOriginal),
        27700,
        null,
        10,
        false,
        '2026-03-23T00:00:00.000Z',
        null
      ]
    )
  })

  it.each([
    { case: 'not known', lpaNames: null },
    { case: 'none found', lpaNames: [] }
  ])(
    'should save LPAs that are $case as SQL NULL and return none',
    async ({ lpaNames }) => {
      const db = mockDb()

      const result = await dbCreateQuote({
        db,
        quoteData: { ...validQuotePayload, lpaNames }
      })

      expect(db.query.mock.calls[1][1].at(-1)).toBeNull()
      expect(result.lpaNames).toEqual([])
    }
  )

  it('should default CRS to 4326 when not present in geometry', async () => {
    const db = mockDb()
    const geojsonNoCrs = {
      boundaryGeometryOriginal: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0]
          ]
        ]
      },
      intersectingEdps: []
    }

    await dbCreateQuote({
      db,
      quoteData: {
        email: 'developer@housebuilder.com',
        boundaryEntryType: 'draw',
        boundaryGeojson: geojsonNoCrs,
        housingUnits: 10
      }
    })

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO quotes'),
      expect.arrayContaining([4326])
    )
  })
})
