import { dbSaveRequestToUseUserOnQuote } from './save-request-to-use-user-on-quote.js'
import {
  commitmentOrganisation,
  savedUserId
} from '../../../test-utils/fixtures/quotePayloads.js'

const save = async (overrides = {}) => {
  const db = { query: vi.fn().mockResolvedValue({}) }
  await dbSaveRequestToUseUserOnQuote({
    db,
    quoteId: 7,
    userId: savedUserId,
    organisationDefraId: commitmentOrganisation.defraId,
    ...overrides
  })
  return db.query.mock.calls[0]
}

describe('dbSaveRequestToUseUserOnQuote', () => {
  it('sets the user and organisation on the quote', async () => {
    const [sql, params] = await save()

    expect(sql).toContain('UPDATE quotes')
    expect(params).toEqual([7, savedUserId, commitmentOrganisation.defraId])
  })

  it('stores null for the organisation of an individual', async () => {
    const [, params] = await save({ organisationDefraId: undefined })

    expect(params).toEqual([7, savedUserId, null])
  })
})
