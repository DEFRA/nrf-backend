import { dbSaveRequestToUseAnswers } from './save-request-to-use-answers.js'
import {
  commitmentFullAddress,
  commitmentLevy,
  commitmentOriginalNrlAmendment,
  commitmentRequestToUse
} from '../../../test-utils/fixtures/quotePayloads.js'

const save = async (answers = commitmentRequestToUse) => {
  const db = { query: vi.fn().mockResolvedValue({}) }
  await dbSaveRequestToUseAnswers({
    db,
    quoteId: 7,
    answers,
    housingUnits: commitmentLevy.units
  })
  return db.query.mock.calls[0]
}

describe('dbSaveRequestToUseAnswers', () => {
  it('updates the quote with the developer name, address, amendment, planning type and housing units', async () => {
    const [sql, params] = await save()

    expect(sql).toContain('UPDATE quotes')
    expect(params).toEqual([
      7,
      'Sam Developer',
      '1 Test Street',
      '',
      'Bristol',
      '',
      'BS1 1AA',
      false,
      null,
      null,
      'full-planning-permission',
      commitmentLevy.units
    ])
  })

  it('saves every line of a full address and the original permission answers of an amendment', async () => {
    const [, params] = await save({
      ...commitmentRequestToUse,
      address: commitmentFullAddress,
      amendment: commitmentOriginalNrlAmendment
    })

    expect(params.slice(2, 10)).toEqual([
      '2 Test Road',
      'Floor 3',
      'Leeds',
      'West Yorkshire',
      'LS1 1AA',
      true,
      true,
      'NRL-000042'
    ])
  })

  it('saves an empty second line and county when the address leaves them out', async () => {
    const { addressLine1, townOrCity, postcode } = commitmentFullAddress
    const [, params] = await save({
      ...commitmentRequestToUse,
      address: { addressLine1, townOrCity, postcode }
    })

    expect(params.slice(2, 7)).toEqual([
      '2 Test Road',
      '',
      'Leeds',
      '',
      'LS1 1AA'
    ])
  })

  it('saves the housing units and leaves the boundary as it is', async () => {
    const [sql] = await save()

    expect(sql).toContain('residential_building_count = $12')
    expect(sql).not.toMatch(/boundary_/)
  })
})
