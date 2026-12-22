import { dbCreatePricedQuote } from './create-priced-quote.js'
import { fakePool, statements } from '../../../test-utils/fake-pool.js'
import {
  quoteLevy,
  savedUserId,
  testQuoteId,
  testReference,
  validQuotePayload
} from '../../../test-utils/fixtures/quotePayloads.js'
import { IMPACT_REQUESTED_AT } from '../../../test-utils/fixtures/impact-requests.js'
import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'

const INSERT_LEVY = 'INSERT INTO quote_levy_history'

describe('dbCreatePricedQuote', () => {
  const impactRequestedAt = new Date(IMPACT_REQUESTED_AT)
  const quoteData = { ...validQuotePayload, lpaNames: QUOTE_LPA_NAMES }

  /**
   * Answers each statement creating a priced quote as the database would.
   * @param {string} sql
   * @returns {Promise<{ rows: Array<Record<string, unknown>> }>}
   */
  const answerBySql = async (sql) => {
    if (sql.includes('INSERT INTO users')) {
      return { rows: [{ id: savedUserId, created: true }] }
    }
    if (sql.includes('INSERT INTO quotes')) {
      return { rows: [{ id: testQuoteId, reference: testReference }] }
    }
    if (sql.includes('SET impact_requested_at')) {
      return { rows: [{ impact_requested_at: impactRequestedAt }] }
    }
    return { rows: [] }
  }

  it('should create the quote, save its levy as a quote journey row and record the impact request in one transaction', async () => {
    const { client, db } = fakePool(answerBySql)

    const result = await dbCreatePricedQuote({ db, quoteData, levy: quoteLevy })

    expect(result).toEqual({
      id: testQuoteId,
      reference: testReference,
      userId: savedUserId,
      userCreated: true,
      lpaNames: QUOTE_LPA_NAMES,
      impactRequestedAt
    })
    expect(statements(client)).toEqual([
      'BEGIN',
      expect.stringContaining('INSERT INTO users'),
      expect.stringContaining('INSERT INTO quotes'),
      expect.stringContaining(INSERT_LEVY),
      expect.stringContaining('SET impact_requested_at'),
      'COMMIT'
    ])
    const [, levyParams] = client.query.mock.calls.find(([sql]) =>
      sql.includes(INSERT_LEVY)
    )
    expect(levyParams.slice(0, 4)).toEqual([
      testQuoteId,
      'quote',
      quoteLevy.edpId,
      quoteLevy.edpName
    ])
  })

  it('should roll back the quote when the levy cannot be saved', async () => {
    const { client, db } = fakePool(async (sql) => {
      if (sql.includes(INSERT_LEVY)) {
        throw new Error('insert failed')
      }
      return answerBySql(sql)
    })

    await expect(
      dbCreatePricedQuote({ db, quoteData, levy: quoteLevy })
    ).rejects.toThrow('insert failed')

    expect(statements(client).at(-1)).toBe('ROLLBACK')
    expect(statements(client)).not.toContain('COMMIT')
    expect(client.release).toHaveBeenCalled()
  })
})
