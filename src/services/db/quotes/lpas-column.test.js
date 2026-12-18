import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'
import { toLpasColumn } from './lpas-column.js'

describe('toLpasColumn', () => {
  it('gives the names as a JSON array', () => {
    expect(toLpasColumn(QUOTE_LPA_NAMES)).toBe(JSON.stringify(QUOTE_LPA_NAMES))
  })

  it.each([
    { case: 'an empty list', lpaNames: [] },
    { case: 'null', lpaNames: null },
    { case: 'undefined', lpaNames: undefined }
  ])('gives SQL NULL, not JSON, for $case', ({ lpaNames }) => {
    expect(toLpasColumn(lpaNames)).toBeNull()
  })
})
