import {
  dbSaveOrganisation,
  dbSaveUserOrganisation
} from './save-organisation.js'
import {
  commitmentOrganisation as organisation,
  savedUserId
} from '../../../test-utils/fixtures/quotePayloads.js'

describe('dbSaveOrganisation', () => {
  it('creates the organisation, or renames it only when the name changed', async () => {
    const db = { query: vi.fn().mockResolvedValue({}) }

    await dbSaveOrganisation({ db, organisation })

    const [sql, params] = db.query.mock.calls[0]
    const normalised = sql.replace(/\s+/g, ' ')
    expect(normalised).toContain('INSERT INTO organisations')
    expect(normalised).toContain('ON CONFLICT (defra_id) DO UPDATE')
    expect(normalised).toContain(
      'WHERE organisations.name IS DISTINCT FROM EXCLUDED.name'
    )
    expect(params).toEqual([organisation.defraId, organisation.name])
  })
})

describe('dbSaveUserOrganisation', () => {
  it('links the user and updates the relationship type of an existing link', async () => {
    const db = { query: vi.fn().mockResolvedValue({}) }

    await dbSaveUserOrganisation({ db, userId: savedUserId, organisation })

    const [sql, params] = db.query.mock.calls[0]
    const normalised = sql.replace(/\s+/g, ' ')
    expect(normalised).toContain('INSERT INTO user_organisations')
    expect(normalised).toContain(
      'ON CONFLICT (user_id, organisation_defra_id) DO UPDATE'
    )
    expect(params).toEqual([
      savedUserId,
      organisation.defraId,
      organisation.relationshipType
    ])
  })
})
