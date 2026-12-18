import { commitmentCertificateEmailQuoteRow } from '../../../test-utils/fixtures/emails.js'
import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'
import { dbSaveQuoteLpas } from './save-quote-lpas.js'

const { id: quoteId } = commitmentCertificateEmailQuoteRow

describe('dbSaveQuoteLpas', () => {
  it('saves the names as JSON on a quote that has none, and reports them saved', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) }

    const saved = await dbSaveQuoteLpas({
      db,
      quoteId,
      lpaNames: QUOTE_LPA_NAMES
    })

    const [sql, params] = db.query.mock.calls[0]
    expect(sql).toBe(
      'UPDATE quotes SET lpas = $2 WHERE id = $1 AND lpas IS NULL'
    )
    expect(params).toEqual([quoteId, JSON.stringify(QUOTE_LPA_NAMES)])
    expect(saved).toBe(true)
  })

  it('reports nothing saved when the quote already has LPAs or does not exist', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rowCount: 0 }) }

    const saved = await dbSaveQuoteLpas({
      db,
      quoteId,
      lpaNames: QUOTE_LPA_NAMES
    })

    expect(saved).toBe(false)
  })
})
