import {
  dbLockRequestToUseUser,
  dbSaveRequestToUseUser
} from './save-request-to-use-user.js'
import {
  commitmentUser,
  otherDefraId,
  otherUserId,
  savedUserId as userId
} from '../../../test-utils/fixtures/quotePayloads.js'

const defraId = 'defra-1'
const newUserId = 'new-user'
const quoteJourneyUserId = 'quote-journey-user'
const mixedCaseEmail = 'Signed.In@housebuilder.com'

const user = {
  defraId,
  email: mixedCaseEmail,
  firstName: commitmentUser.firstName,
  lastName: commitmentUser.lastName
}

const row = (overrides = {}) => ({
  id: userId,
  defra_id: defraId,
  email: mixedCaseEmail.toLowerCase(),
  first_name: commitmentUser.firstName,
  last_name: commitmentUser.lastName,
  ...overrides
})

const setup = ({ byEmail = [], byDefraId = [] } = {}) => ({
  query: vi.fn().mockImplementation(async (sql) => {
    if (sql.includes('WHERE email')) {
      return { rows: byEmail }
    }
    if (sql.includes('WHERE defra_id')) {
      return { rows: byDefraId }
    }
    if (sql.includes('INSERT INTO users')) {
      return { rows: [{ id: newUserId }] }
    }
    return { rows: [] }
  })
})

const sqlOf = (db) =>
  db.query.mock.calls.map(([sql]) => sql.replace(/\s+/g, ' ').trim())

const writesOf = (db) =>
  sqlOf(db).filter((sql) => /^(UPDATE|DELETE|INSERT)/.test(sql))

describe('dbSaveRequestToUseUser', () => {
  it('creates a user when neither the Defra ID nor the email is known', async () => {
    const db = setup()

    const id = await dbSaveRequestToUseUser({ db, user })

    expect(id).toBe(newUserId)
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO users'),
      [defraId, mixedCaseEmail, user.firstName, user.lastName]
    )
  })

  it('looks the user up again when a concurrent request inserted the same new user first', async () => {
    const inserted = row({ defra_id: defraId })
    let lookups = 0
    const db = {
      query: vi.fn().mockImplementation(async (sql) => {
        if (sql.includes('WHERE defra_id')) {
          lookups += 1
          return { rows: lookups > 1 ? [inserted] : [] }
        }
        return { rows: [] }
      })
    }

    const id = await dbSaveRequestToUseUser({ db, user })

    expect(id).toBe(userId)
    expect(
      sqlOf(db).filter((sql) => sql.includes('INSERT INTO users'))
    ).toEqual([expect.stringContaining('ON CONFLICT DO NOTHING')])
  })

  it('throws a 500 when the user still cannot be saved after a concurrent insert', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) }

    await expect(dbSaveRequestToUseUser({ db, user })).rejects.toMatchObject({
      isBoom: true,
      output: { statusCode: 500 }
    })
  })

  it('stores a missing or empty name as null', async () => {
    const db = setup()

    await dbSaveRequestToUseUser({
      db,
      user: { ...user, firstName: '', lastName: undefined }
    })

    expect(db.query).toHaveBeenLastCalledWith(
      expect.stringContaining('INSERT INTO users'),
      [defraId, mixedCaseEmail, null, null]
    )
  })

  it('claims the user the quote journey created for the email', async () => {
    const db = setup({
      byEmail: [row({ defra_id: null, first_name: null, last_name: null })]
    })

    const id = await dbSaveRequestToUseUser({ db, user })

    expect(id).toBe(userId)
    expect(db.query).toHaveBeenLastCalledWith(
      expect.stringContaining('UPDATE users'),
      [userId, defraId, mixedCaseEmail, user.firstName, user.lastName]
    )
  })

  it('uses the user found by email when a concurrent request has just claimed it for this Defra ID', async () => {
    const db = setup({ byEmail: [row()] })

    const id = await dbSaveRequestToUseUser({ db, user })

    expect(id).toBe(userId)
    expect(writesOf(db)).toEqual([])
  })

  it('writes nothing when the user already holds these details, whatever the email case', async () => {
    const row1 = row()
    const db = setup({ byDefraId: [row1], byEmail: [row1] })

    const id = await dbSaveRequestToUseUser({ db, user })

    expect(id).toBe(userId)
    expect(writesOf(db)).toEqual([])
  })

  it('updates the email of a known Defra ID user whose email has changed', async () => {
    const db = setup({ byDefraId: [row({ email: 'old@housebuilder.com' })] })

    const id = await dbSaveRequestToUseUser({ db, user })

    expect(id).toBe(userId)
    expect(writesOf(db)).toEqual([expect.stringContaining('UPDATE users')])
    expect(db.query).toHaveBeenLastCalledWith(
      expect.stringContaining('UPDATE users'),
      [userId, defraId, mixedCaseEmail, user.firstName, user.lastName]
    )
  })

  it('merges the quote journey user into the known Defra ID user when it holds the new email', async () => {
    const db = setup({
      byDefraId: [row({ email: 'old@housebuilder.com' })],
      byEmail: [row({ id: quoteJourneyUserId, defra_id: null })]
    })

    const id = await dbSaveRequestToUseUser({ db, user })

    expect(id).toBe(userId)
    expect(writesOf(db)).toEqual([
      'UPDATE quotes SET quote_creator_user_id = $2 WHERE quote_creator_user_id = $1',
      'DELETE FROM users WHERE id = $1',
      expect.stringContaining('UPDATE users')
    ])
    expect(db.query).toHaveBeenCalledWith(
      'UPDATE quotes SET quote_creator_user_id = $2 WHERE quote_creator_user_id = $1',
      [quoteJourneyUserId, userId]
    )
    expect(db.query).toHaveBeenCalledWith('DELETE FROM users WHERE id = $1', [
      quoteJourneyUserId
    ])
  })

  it('throws and writes nothing when the new email belongs to a different Defra ID', async () => {
    const db = setup({
      byDefraId: [row({ email: 'old@housebuilder.com' })],
      byEmail: [row({ id: otherUserId, defra_id: otherDefraId })]
    })

    await expect(dbSaveRequestToUseUser({ db, user })).rejects.toMatchObject({
      isBoom: true,
      output: { statusCode: 500 }
    })

    expect(writesOf(db)).toEqual([])
  })

  it('throws and writes nothing when the email belongs to a different Defra ID and this one is new', async () => {
    const db = setup({
      byEmail: [row({ id: otherUserId, defra_id: otherDefraId })]
    })

    await expect(dbSaveRequestToUseUser({ db, user })).rejects.toMatchObject({
      isBoom: true,
      output: { statusCode: 500 }
    })

    expect(writesOf(db)).toEqual([])
  })

  it.each([
    [
      'the new email belongs to another Defra ID',
      {
        byDefraId: [row({ email: 'old@housebuilder.com' })],
        byEmail: [row({ id: otherUserId, defra_id: otherDefraId })]
      }
    ],
    [
      'the email belongs to another Defra ID and this one is new',
      { byEmail: [row({ id: otherUserId, defra_id: otherDefraId })] }
    ]
  ])(
    'does not put the email or a Defra ID in the error when %s',
    async (_name, rows) => {
      const db = setup(rows)

      const error = await dbSaveRequestToUseUser({ db, user }).catch((e) => e)

      expect(error.message).not.toContain('housebuilder.com')
      expect(error.message).not.toContain(defraId)
      expect(error.message).not.toContain(otherDefraId)
    }
  )
})

describe('dbLockRequestToUseUser', () => {
  it('takes a transaction lock keyed on the Defra ID', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [{}] }) }

    await dbLockRequestToUseUser({ db, defraId })

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_xact_lock'),
      [defraId]
    )
  })
})
