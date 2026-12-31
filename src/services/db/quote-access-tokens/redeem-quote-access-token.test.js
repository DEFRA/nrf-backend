import { dbRedeemQuoteAccessToken } from './redeem-quote-access-token.js'

describe('dbRedeemQuoteAccessToken', () => {
  const tokenHash = 'abc123hash'
  const quoteId = 42

  it('atomically marks a live, unredeemed token as redeemed scoped to token and quote', async () => {
    const db = {
      query: vi.fn().mockResolvedValue({ rows: [{ quote_id: quoteId }] })
    }

    await dbRedeemQuoteAccessToken({ db, tokenHash, quoteId })

    const [sql, params] = db.query.mock.calls[0]
    const normalised = sql.replace(/\s+/g, ' ')
    expect(normalised).toContain('UPDATE quote_access_tokens')
    expect(normalised).toContain('SET redeemed_at = now()')
    expect(normalised).toContain('AND redeemed_at IS NULL')
    expect(normalised).toContain('AND expires_at > now()')
    expect(params).toEqual([tokenHash, quoteId])
  })

  it('returns redeemed when the update affects a row', async () => {
    const db = {
      query: vi.fn().mockResolvedValue({ rows: [{ quote_id: quoteId }] })
    }

    const result = await dbRedeemQuoteAccessToken({ db, tokenHash, quoteId })

    expect(result).toEqual({ redeemed: true, spent: null })
    expect(db.query).toHaveBeenCalledTimes(1)
  })

  it('returns why the token is spent when redemption fails but a row exists for the quote', async () => {
    const spent = { expired: true, used: false, replaced: true }
    const db = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [spent] })
    }

    const result = await dbRedeemQuoteAccessToken({ db, tokenHash, quoteId })

    expect(result).toEqual({ redeemed: false, spent })
    expect(db.query.mock.calls[1][0]).toContain('FROM quote_access_tokens')
    expect(db.query.mock.calls[1][1]).toEqual([tokenHash, quoteId])
  })

  it('returns no spent token when no matching row exists', async () => {
    const db = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] })
    }

    const result = await dbRedeemQuoteAccessToken({ db, tokenHash, quoteId })

    expect(result).toEqual({ redeemed: false, spent: null })
  })
})
