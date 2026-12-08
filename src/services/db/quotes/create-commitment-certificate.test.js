import {
  dbCreateCommitmentCertificate,
  COMMITMENT_CERTIFICATE_CREATED,
  COMMITMENT_CERTIFICATE_UNAVAILABLE,
  COMMITMENT_CERTIFICATE_NO_RESULTS
} from './create-commitment-certificate.js'
import {
  commitmentLevy,
  commitmentOrganisation,
  commitmentRequestToUse,
  commitmentUser,
  otherDefraId,
  otherUserId,
  savedUserId
} from '../../../test-utils/fixtures/quotePayloads.js'

describe('dbCreateCommitmentCertificate', () => {
  const reference = 'NRL-000001'
  const userLock = 'pg_advisory_xact_lock'

  const setup = ({
    stampRows,
    insertedRows,
    usersByEmail = [],
    usersByDefraId = []
  }) => {
    const client = {
      query: vi.fn().mockImplementation(async (sql) => {
        if (sql.includes('SET commitment_certificate_created_at')) {
          return { rows: stampRows }
        }
        if (sql.includes('INSERT INTO quote_edp_results')) {
          return { rowCount: insertedRows }
        }
        if (sql.includes('FROM users WHERE defra_id')) {
          return { rows: usersByDefraId }
        }
        if (sql.includes('FROM users WHERE email')) {
          return { rows: usersByEmail }
        }
        if (sql.includes('INSERT INTO users')) {
          return { rows: [{ id: savedUserId }] }
        }
        return { rows: [] }
      }),
      release: vi.fn()
    }
    return { client, db: { connect: vi.fn().mockResolvedValue(client) } }
  }

  const statements = (client) =>
    client.query.mock.calls.map(([sql]) => sql.replace(/\s+/g, ' ').trim())

  const commit = (db, overrides = {}) =>
    dbCreateCommitmentCertificate({
      db,
      reference,
      levy: commitmentLevy,
      user: commitmentUser,
      answers: commitmentRequestToUse,
      ...overrides
    })

  it('only stamps a quote that has no commitment certificate time yet', async () => {
    const { client, db } = setup({ stampRows: [{ id: 7 }], insertedRows: 1 })

    await commit(db)

    const [sql, params] = client.query.mock.calls.find(([statement]) =>
      statement.includes('SET commitment_certificate_created_at')
    )
    const normalised = sql.replace(/\s+/g, ' ')
    expect(normalised).toContain('UPDATE quotes')
    expect(normalised).toContain(
      'SET commitment_certificate_created_at = now()'
    )
    expect(normalised).toContain(
      'AND commitment_certificate_created_at IS NULL'
    )
    expect(params).toEqual([reference])
  })

  it('locks the Defra ID user before it stamps the quote', async () => {
    const { client, db } = setup({ stampRows: [{ id: 7 }], insertedRows: 1 })

    await commit(db)

    expect(client.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining(userLock),
      [commitmentUser.defraId]
    )
  })

  it('stamps the quote, adds the history row and saves the answers and user in one committed transaction', async () => {
    const { client, db } = setup({ stampRows: [{ id: 7 }], insertedRows: 1 })

    const result = await commit(db)

    expect(result).toBe(COMMITMENT_CERTIFICATE_CREATED)
    expect(statements(client)).toEqual([
      'BEGIN',
      expect.stringContaining(userLock),
      expect.stringContaining('SET commitment_certificate_created_at'),
      expect.stringContaining('INSERT INTO quote_edp_results'),
      expect.stringContaining('FROM users WHERE defra_id'),
      expect.stringContaining('FROM users WHERE email'),
      expect.stringContaining('INSERT INTO users'),
      expect.stringContaining('SET user_id'),
      expect.stringContaining('SET developer_full_name'),
      'COMMIT'
    ])
    expect(client.release).toHaveBeenCalled()
  })

  it('sets the saved user on the stamped quote', async () => {
    const { client, db } = setup({ stampRows: [{ id: 7 }], insertedRows: 1 })

    await commit(db)

    const [, params] = client.query.mock.calls.at(-3)
    expect(params).toEqual([7, savedUserId, null])
  })

  it('saves the organisation and the relationship when the user has one', async () => {
    const { client, db } = setup({ stampRows: [{ id: 7 }], insertedRows: 1 })
    const organisation = commitmentOrganisation

    await commit(db, { organisation })

    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO organisations'),
      [organisation.defraId, organisation.name]
    )
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO user_organisations'),
      [savedUserId, organisation.defraId, organisation.relationshipType]
    )
    const [, params] = client.query.mock.calls.at(-3)
    expect(params).toEqual([7, savedUserId, organisation.defraId])
  })

  it('saves no organisation for an individual', async () => {
    const { client, db } = setup({ stampRows: [{ id: 7 }], insertedRows: 1 })

    await commit(db)

    expect(statements(client).join(' ')).not.toContain('organisations')
  })

  it('rolls back and writes no history when no quote was stamped', async () => {
    const { client, db } = setup({ stampRows: [], insertedRows: 1 })

    const result = await commit(db)

    expect(result).toBe(COMMITMENT_CERTIFICATE_UNAVAILABLE)
    expect(statements(client)).toEqual([
      'BEGIN',
      expect.stringContaining(userLock),
      expect.stringContaining('UPDATE quotes'),
      'ROLLBACK'
    ])
  })

  it('rolls back the stamp and saves no answers or user when the quote has no results to copy', async () => {
    const { client, db } = setup({ stampRows: [{ id: 7 }], insertedRows: 0 })

    const result = await commit(db)

    expect(result).toBe(COMMITMENT_CERTIFICATE_NO_RESULTS)
    expect(statements(client).at(-1)).toBe('ROLLBACK')
    expect(statements(client).join(' ')).not.toContain('developer_full_name')
    expect(statements(client).join(' ')).not.toContain('users')
  })

  it('rolls back everything when the new email of a known Defra ID user belongs to a different Defra ID', async () => {
    const { client, db } = setup({
      stampRows: [{ id: 7 }],
      insertedRows: 1,
      usersByDefraId: [
        {
          id: savedUserId,
          defra_id: commitmentUser.defraId,
          email: 'old@housebuilder.com',
          first_name: null,
          last_name: null
        }
      ],
      usersByEmail: [
        {
          id: otherUserId,
          defra_id: otherDefraId,
          email: commitmentUser.email,
          first_name: null,
          last_name: null
        }
      ]
    })

    await expect(commit(db)).rejects.toMatchObject({
      output: { statusCode: 500 }
    })

    expect(statements(client).at(-1)).toBe('ROLLBACK')
    expect(statements(client)).not.toContain('COMMIT')
    expect(client.release).toHaveBeenCalled()
  })

  it('rolls back and rethrows when a statement fails', async () => {
    const { client, db } = setup({ stampRows: [{ id: 7 }], insertedRows: 1 })
    client.query.mockImplementation(async (sql) => {
      if (sql.includes('UPDATE quotes')) {
        throw new Error('database is down')
      }
      return { rows: [] }
    })

    await expect(commit(db)).rejects.toThrow('database is down')

    expect(statements(client).at(-1)).toBe('ROLLBACK')
    expect(client.release).toHaveBeenCalled()
  })
  it('rolls back the stamp, the history row and the user when saving the answers fails', async () => {
    const { client, db } = setup({ stampRows: [{ id: 7 }], insertedRows: 1 })
    const runQuery = client.query.getMockImplementation()
    client.query.mockImplementation(async (sql) => {
      if (sql.includes('SET developer_full_name')) {
        throw new Error('answers update failed')
      }
      return runQuery(sql)
    })

    await expect(commit(db)).rejects.toThrow('answers update failed')

    expect(statements(client)).toEqual([
      'BEGIN',
      expect.stringContaining(userLock),
      expect.stringContaining('SET commitment_certificate_created_at'),
      expect.stringContaining('INSERT INTO quote_edp_results'),
      expect.stringContaining('FROM users WHERE defra_id'),
      expect.stringContaining('FROM users WHERE email'),
      expect.stringContaining('INSERT INTO users'),
      expect.stringContaining('SET user_id'),
      expect.stringContaining('SET developer_full_name'),
      'ROLLBACK'
    ])
    expect(client.release).toHaveBeenCalled()
  })
})
