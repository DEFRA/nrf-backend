import { dbAddPrivateBetaUser } from './add-private-beta-user.js'
import { dbDeletePrivateBetaUser } from './delete-private-beta-user.js'
import { dbHasPrivateBetaUser } from './has-private-beta-user.js'
import { dbListPrivateBetaUsers } from './list-private-beta-users.js'
import { adminUser } from '../../../test-utils/fixtures/internalStaffAccess.js'
import {
  privateBetaUser as row,
  requestDetails
} from '../../../test-utils/fixtures/privateBetaUsers.js'

describe('private beta user queries', () => {
  it('lists every user, newest first', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [row] }) }

    const users = await dbListPrivateBetaUsers({ db })

    expect(users).toEqual([row])
    expect(db.query).toHaveBeenCalledWith(
      expect.stringMatching(
        /FROM private_beta_users\s+ORDER BY created_at DESC, id DESC/
      )
    )
  })

  it.each([
    ['is on the list', [{}], true],
    ['is not on the list', [], false]
  ])(
    'says whether an email address %s, with the address as a parameter',
    async (_title, rows, expected) => {
      const db = { query: vi.fn().mockResolvedValue({ rows }) }

      const hasAccess = await dbHasPrivateBetaUser({ db, email: row.email })

      expect(hasAccess).toBe(expected)
      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE email = $1'),
        [row.email]
      )
    }
  )

  it('adds a row with the values as parameters', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [row] }) }

    const added = await dbAddPrivateBetaUser({
      db,
      user: { ...requestDetails, email: row.email, ...adminUser }
    })

    expect(added).toEqual(row)
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('ON CONFLICT (email) DO NOTHING'),
      [
        row.email,
        requestDetails.requestor,
        requestDetails.jiraTicket,
        adminUser.createdByEmail,
        adminUser.createdByName
      ]
    )
  })

  it('returns undefined when the email address is already on the list', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) }

    const added = await dbAddPrivateBetaUser({
      db,
      user: { ...requestDetails, email: row.email, ...adminUser }
    })

    expect(added).toBeUndefined()
  })

  it('deletes a row by id', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [row] }) }

    const removed = await dbDeletePrivateBetaUser({ db, id: row.id })

    expect(removed).toEqual(row)
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM private_beta_users'),
      [row.id]
    )
  })

  it('returns undefined when there is no row to delete', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) }

    expect(await dbDeletePrivateBetaUser({ db, id: row.id })).toBeUndefined()
  })
})
