import { dbCreatePricedQuote } from './create-priced-quote.js'
import { dbCreateQuote } from './create-quote.js'
import { dbSaveLevyCalculation } from '../quote_levy_history/queries.js'
import { dbRecordImpactRequest } from './impact-assessment.js'
import {
  quoteLevy,
  testReference,
  validQuotePayload
} from '../../../test-utils/fixtures/quotePayloads.js'
import { IMPACT_REQUESTED_AT } from '../../../test-utils/fixtures/impact-requests.js'

vi.mock('./create-quote.js')
vi.mock('../quote_levy_history/queries.js')
vi.mock('./impact-assessment.js')

describe('dbCreatePricedQuote', () => {
  const quote = { id: 7, reference: testReference }
  const impactRequestedAt = new Date(IMPACT_REQUESTED_AT)

  const setup = () => {
    const client = { query: vi.fn().mockResolvedValue({}), release: vi.fn() }
    return { client, db: { connect: vi.fn().mockResolvedValue(client) } }
  }

  const statements = (client) => client.query.mock.calls.map(([sql]) => sql)

  beforeEach(() => {
    vi.mocked(dbCreateQuote).mockResolvedValue(quote)
    vi.mocked(dbRecordImpactRequest).mockResolvedValue(impactRequestedAt)
  })

  it('should create the quote, save its levy as a quote journey row and record the impact request in one transaction', async () => {
    const { client, db } = setup()

    const result = await dbCreatePricedQuote({
      db,
      quoteData: validQuotePayload,
      levy: quoteLevy
    })

    expect(result).toEqual({ ...quote, impactRequestedAt })
    expect(dbCreateQuote).toHaveBeenCalledWith({
      db: client,
      quoteData: validQuotePayload
    })
    expect(dbSaveLevyCalculation).toHaveBeenCalledWith({
      db: client,
      quoteId: 7,
      journey: 'quote',
      levy: quoteLevy
    })
    expect(dbRecordImpactRequest).toHaveBeenCalledWith({
      db: client,
      quoteId: 7
    })
    expect(statements(client)).toEqual(['BEGIN', 'COMMIT'])
  })

  it('should roll back the quote when the levy cannot be saved', async () => {
    const { client, db } = setup()
    vi.mocked(dbSaveLevyCalculation).mockRejectedValue(
      new Error('insert failed')
    )

    await expect(
      dbCreatePricedQuote({ db, quoteData: validQuotePayload, levy: quoteLevy })
    ).rejects.toThrow('insert failed')

    expect(statements(client)).toEqual(['BEGIN', 'ROLLBACK'])
    expect(client.release).toHaveBeenCalled()
  })
})
