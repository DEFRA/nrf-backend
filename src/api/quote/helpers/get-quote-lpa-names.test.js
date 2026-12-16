import { PLACEHOLDER_LPA_NAMES } from '../../../test-utils/fixtures/emails.js'
import { getQuoteLpaNames } from './get-quote-lpa-names.js'

describe('getQuoteLpaNames', () => {
  it('gives every quote the two placeholder LPAs', () => {
    expect(getQuoteLpaNames({})).toEqual(PLACEHOLDER_LPA_NAMES)
  })

  it('returns a new list each time, so a caller cannot change the next', () => {
    getQuoteLpaNames({}).push('Changed')

    expect(getQuoteLpaNames({})).toEqual(PLACEHOLDER_LPA_NAMES)
  })
})
