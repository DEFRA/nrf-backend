import {
  dbCreateCommitmentCertificate,
  COMMITMENT_CERTIFICATE_CREATED,
  COMMITMENT_CERTIFICATE_UNAVAILABLE
} from './create-commitment-certificate.js'
import {
  boundaryFilename,
  boundaryGeojson
} from '../../../test-utils/fixtures/boundaryGeojson.js'
import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'
import { IMPACT_REQUESTED_AT } from '../../../test-utils/fixtures/impact-requests.js'
import {
  commitmentLevy,
  commitmentOrganisation,
  commitmentRequestToUse,
  commitmentUser,
  otherDefraId,
  otherUserId,
  savedUserId,
  templateVersionSent,
  testCertificateCreatedAt,
  testCreatedCertificate,
  testQuoteId,
  testReference
} from '../../../test-utils/fixtures/quotePayloads.js'
import {
  capacityOutcome,
  testEdpCapacity
} from '../../../test-utils/fixtures/capacity.js'
import { fakePool, statements } from '../../../test-utils/fake-pool.js'

describe('dbCreateCommitmentCertificate', () => {
  const reference = testReference
  const userLock = "hashtext('request-to-use-user')"
  const edpLock = "hashtext('edp-capacity')"
  const capacityHeldQuery = 'AS capacity_held'
  const stamp = 'SET commitment_certificate_created_at'
  const stamped = [
    {
      id: testQuoteId,
      commitment_certificate_created_at: testCertificateCreatedAt,
      disable_analytics_audit: false
    }
  ]

  const impactRequestedAt = new Date(IMPACT_REQUESTED_AT)

  /**
   * A pool whose client answers each statement as the database would.
   * @param {object} params
   * @param {Array<Record<string, unknown>>} params.stampRows - the quotes the commitment certificate stamp updates
   * @param {number} [params.capacityHeld] - the units already held in the EDP
   * @param {Array<Record<string, unknown>>} [params.usersByEmail] - the users found by email
   * @param {Array<Record<string, unknown>>} [params.usersByDefraId] - the users found by Defra ID
   * @returns {ReturnType<typeof fakePool>}
   */
  const setup = ({
    stampRows,
    capacityHeld = 0,
    usersByEmail = [],
    usersByDefraId = []
  }) =>
    fakePool(async (sql) => {
      if (sql.includes(capacityHeldQuery)) {
        return { rows: [{ capacity_held: capacityHeld }] }
      }
      if (sql.includes(stamp)) {
        return { rows: stampRows }
      }
      if (sql.includes('SET impact_requested_at')) {
        return { rows: [{ impact_requested_at: impactRequestedAt }] }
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
    })

  /**
   * Creates the commitment certificate with the fixture levy, user, answers
   * and template version.
   * @param {{ connect: import('vitest').Mock }} db
   * @param {Partial<Parameters<typeof dbCreateCommitmentCertificate>[0]>} [overrides]
   */
  const commit = (db, overrides = {}) =>
    dbCreateCommitmentCertificate({
      db,
      reference,
      levy: commitmentLevy,
      edpCapacity: testEdpCapacity,
      user: commitmentUser,
      answers: commitmentRequestToUse,
      lpaNames: QUOTE_LPA_NAMES,
      templateVersion: templateVersionSent,
      ...overrides
    })

  /**
   * The statement that stamps the quote, with its bound values.
   * @param {import('vitest').Mock} query - the fake client's `query`
   * @returns {[string, unknown[]]}
   */
  const stampStatement = (query) =>
    query.mock.calls.find(([statement]) => statement.includes(stamp))

  it('only stamps a quote that has no commitment certificate time yet', async () => {
    const { client, db } = setup({ stampRows: stamped })

    await commit(db)

    const [sql] = stampStatement(client.query)
    const normalised = sql.replace(/\s+/g, ' ')
    expect(normalised).toContain('UPDATE quotes')
    expect(normalised).toContain(
      'SET commitment_certificate_created_at = now()'
    )
    expect(normalised).toContain(
      'AND commitment_certificate_created_at IS NULL'
    )
  })

  it.each([
    ['an individual', undefined, null],
    [
      'a user signed in under an organisation',
      commitmentOrganisation,
      commitmentOrganisation.name
    ]
  ])(
    'records the template version sent and the organisation name of %s in the statement that stamps the quote',
    async (_case, organisation, organisationName) => {
      const { client, db } = setup({ stampRows: stamped })

      await commit(db, { organisation })

      const [sql, params] = stampStatement(client.query)
      const normalised = sql.replace(/\s+/g, ' ')
      expect(normalised).toContain(
        'commitment_certificate_template_version = $2'
      )
      expect(normalised).toContain('developer_organisation_name = $3')
      expect(params).toEqual([
        reference,
        templateVersionSent,
        organisationName,
        JSON.stringify(QUOTE_LPA_NAMES)
      ])
    }
  )

  it('clears the LPAs saved with the quote, in the statement that stamps it, when they are not known', async () => {
    const { client, db } = setup({ stampRows: stamped })

    await commit(db, { lpaNames: null })

    const [sql, params] = stampStatement(client.query)
    expect(sql).toContain('lpas = $4')
    expect(params.at(-1)).toBeNull()
  })

  it.each([
    [true, true],
    [false, false],
    [null, false]
  ])(
    'returns the stored certificate time and audit opt-out of the stamped quote (stored %s, returned %s)',
    async (stored, disableAnalyticsAudit) => {
      const { db } = setup({
        stampRows: [{ ...stamped[0], disable_analytics_audit: stored }]
      })

      const { certificate: returned } = await commit(db)

      expect(returned).toEqual({
        ...testCreatedCertificate,
        disableAnalyticsAudit
      })
    }
  )

  it('locks the Defra ID user before it stamps the quote', async () => {
    const { client, db } = setup({ stampRows: stamped })

    await commit(db)

    expect(client.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining(userLock),
      [commitmentUser.defraId]
    )
  })

  it('stamps the quote, adds the history row and saves the answers and user in one committed transaction', async () => {
    const { client, db } = setup({ stampRows: stamped })

    const result = await commit(db)

    expect(result).toEqual({
      outcome: COMMITMENT_CERTIFICATE_CREATED,
      certificate: testCreatedCertificate,
      impactRequestedAt: undefined
    })
    expect(statements(client)).toEqual([
      'BEGIN',
      expect.stringContaining(userLock),
      expect.stringContaining(edpLock),
      expect.stringContaining(stamp),
      expect.stringContaining('INSERT INTO quote_levy_history'),
      expect.stringContaining('FROM users WHERE defra_id'),
      expect.stringContaining('FROM users WHERE email'),
      expect.stringContaining('INSERT INTO users'),
      expect.stringContaining('SET user_id'),
      expect.stringContaining('SET developer_full_name'),
      expect.stringContaining(capacityHeldQuery),
      'COMMIT'
    ])
    expect(client.release).toHaveBeenCalled()
  })

  it('sets the saved user on the stamped quote', async () => {
    const { client, db } = setup({ stampRows: stamped })

    await commit(db)

    const [, params] = client.query.mock.calls.at(-4)
    expect(params).toEqual([testQuoteId, savedUserId, null])
  })

  it('saves the organisation and the relationship when the user has one', async () => {
    const { client, db } = setup({ stampRows: stamped })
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
    const [, params] = client.query.mock.calls.at(-4)
    expect(params).toEqual([testQuoteId, savedUserId, organisation.defraId])
  })

  it('saves no organisation for an individual', async () => {
    const { client, db } = setup({ stampRows: stamped })

    await commit(db)

    expect(statements(client).join(' ')).not.toContain('organisations')
  })

  it('locks the EDP of the accepted levy', async () => {
    const { client, db } = setup({ stampRows: stamped })

    await commit(db)

    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining(edpLock),
      [commitmentLevy.edpId]
    )
  })

  it('rolls back everything when the EDP then holds more units than its capacity', async () => {
    const { client, db } = setup({
      stampRows: stamped,
      capacityHeld: testEdpCapacity + 1
    })

    await expect(commit(db)).rejects.toMatchObject({
      output: {
        statusCode: 422,
        payload: { outcome: capacityOutcome.notEnough }
      }
    })

    expect(statements(client).at(-1)).toBe('ROLLBACK')
    expect(statements(client)).not.toContain('COMMIT')
  })

  it('writes nothing when no quote was stamped', async () => {
    const { client, db } = setup({ stampRows: [] })

    const result = await commit(db)

    expect(result).toEqual({ outcome: COMMITMENT_CERTIFICATE_UNAVAILABLE })
    expect(statements(client)).toEqual([
      'BEGIN',
      expect.stringContaining(userLock),
      expect.stringContaining(edpLock),
      expect.stringContaining('UPDATE quotes'),
      'COMMIT'
    ])
  })

  it('saves the relayed levy as a request to use row', async () => {
    const { client, db } = setup({ stampRows: stamped })

    await commit(db)

    const [, params] = client.query.mock.calls.find(([sql]) =>
      sql.includes('INSERT INTO quote_levy_history')
    )
    expect(params.slice(0, 4)).toEqual([
      testQuoteId,
      'request_to_use',
      commitmentLevy.edpId,
      commitmentLevy.edpName
    ])
  })

  it('requests no impact assessment when the boundary and units are unchanged', async () => {
    const { client, db } = setup({ stampRows: stamped })

    await commit(db)

    expect(statements(client).join(' ')).not.toContain('impact_requested_at')
    expect(statements(client).join(' ')).not.toContain('boundary_geodata')
  })

  it('records an impact assessment request, after the answers, and leaves the boundary when only the units changed', async () => {
    const { client, db } = setup({ stampRows: stamped })

    const result = await commit(db, { reassessImpact: {} })

    expect(result).toEqual({
      outcome: COMMITMENT_CERTIFICATE_CREATED,
      certificate: testCreatedCertificate,
      impactRequestedAt
    })
    expect(statements(client).slice(-4)).toEqual([
      expect.stringContaining('SET developer_full_name'),
      expect.stringContaining(capacityHeldQuery),
      expect.stringContaining('SET impact_requested_at'),
      'COMMIT'
    ])
    expect(statements(client).join(' ')).not.toContain('boundary_geodata')
  })

  it('saves the new boundary before recording the impact assessment request when the boundary changed', async () => {
    const { client, db } = setup({ stampRows: stamped })
    const boundary = {
      boundaryEntryType: 'upload',
      boundaryFilename,
      boundaryGeojson
    }

    await commit(db, { reassessImpact: { boundary } })

    expect(statements(client).slice(-3)).toEqual([
      expect.stringContaining('SET boundary_entry_type'),
      expect.stringContaining('SET impact_requested_at'),
      'COMMIT'
    ])
    const [, params] = client.query.mock.calls.find(([sql]) =>
      sql.includes('SET boundary_entry_type')
    )
    expect(params).toEqual([
      testQuoteId,
      'upload',
      JSON.stringify(boundaryGeojson.boundaryGeometryOriginal),
      expect.any(Number),
      boundaryFilename,
      JSON.stringify(QUOTE_LPA_NAMES)
    ])
  })

  it('rolls back everything when the new email of a known Defra ID user belongs to a different Defra ID', async () => {
    const { client, db } = setup({
      stampRows: stamped,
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
    const { client, db } = setup({ stampRows: stamped })
    const runQuery = client.query.getMockImplementation()
    client.query.mockImplementation(async (sql) => {
      if (sql.includes('UPDATE quotes')) {
        throw new Error('database is down')
      }
      return runQuery(sql)
    })

    await expect(commit(db)).rejects.toThrow('database is down')

    expect(statements(client).at(-1)).toBe('ROLLBACK')
    expect(client.release).toHaveBeenCalled()
  })

  it('rolls back the stamp, the history row and the user when saving the answers fails', async () => {
    const { client, db } = setup({ stampRows: stamped })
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
      expect.stringContaining(edpLock),
      expect.stringContaining(stamp),
      expect.stringContaining('INSERT INTO quote_levy_history'),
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
