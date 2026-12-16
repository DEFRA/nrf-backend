import { dbAddInternalStaffAccess } from './add-internal-staff-access.js'
import { dbDeleteInternalStaffAccess } from './delete-internal-staff-access.js'
import { dbHasInternalStaffAccess } from './has-internal-staff-access.js'
import { dbListInternalStaffAccess } from './list-internal-staff-access.js'
import {
  adminUser,
  COMMITMENT_CERTIFICATE_ACCESS,
  staffAccessRow as row,
  STAFF_EMAIL
} from '../../../test-utils/fixtures/internalStaffAccess.js'

describe('internal staff access queries', () => {
  it('lists the rows for an access type', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [row] }) }

    const rows = await dbListInternalStaffAccess({
      db,
      accessType: COMMITMENT_CERTIFICATE_ACCESS
    })

    expect(rows).toEqual([row])
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE access_type = $1'),
      [COMMITMENT_CERTIFICATE_ACCESS]
    )
  })

  it.each([
    [[{}], true],
    [[], false]
  ])(
    'checks access with the values as parameters (rows %j)',
    async (rows, expected) => {
      const db = { query: vi.fn().mockResolvedValue({ rows }) }

      const hasAccess = await dbHasInternalStaffAccess({
        db,
        accessType: COMMITMENT_CERTIFICATE_ACCESS,
        email: STAFF_EMAIL
      })

      expect(hasAccess).toBe(expected)
      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('staff_defra_id_email = $2'),
        [COMMITMENT_CERTIFICATE_ACCESS, STAFF_EMAIL]
      )
    }
  )

  it('checks access only against rows for the given access type', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) }

    await dbHasInternalStaffAccess({
      db,
      accessType: COMMITMENT_CERTIFICATE_ACCESS,
      email: STAFF_EMAIL
    })

    expect(db.query).toHaveBeenCalledWith(
      expect.stringMatching(/WHERE access_type = \$1 AND/),
      [COMMITMENT_CERTIFICATE_ACCESS, STAFF_EMAIL]
    )
  })

  it('adds a row with the values as parameters', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [row] }) }

    const added = await dbAddInternalStaffAccess({
      db,
      access: {
        email: STAFF_EMAIL,
        accessType: COMMITMENT_CERTIFICATE_ACCESS,
        ...adminUser
      }
    })

    expect(added).toEqual(row)
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('ON CONFLICT'),
      [
        STAFF_EMAIL,
        COMMITMENT_CERTIFICATE_ACCESS,
        adminUser.createdByEmail,
        adminUser.createdByName
      ]
    )
  })

  it('returns undefined when the email is already on the list', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) }

    const added = await dbAddInternalStaffAccess({
      db,
      access: {
        email: STAFF_EMAIL,
        accessType: COMMITMENT_CERTIFICATE_ACCESS,
        ...adminUser
      }
    })

    expect(added).toBeUndefined()
  })

  it('deletes a row by id', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [row] }) }

    const removed = await dbDeleteInternalStaffAccess({ db, id: row.id })

    expect(removed).toEqual(row)
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM internal_staff_access'),
      [row.id]
    )
  })

  it('returns undefined when there is no row to delete', async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [] }) }

    expect(
      await dbDeleteInternalStaffAccess({ db, id: row.id })
    ).toBeUndefined()
  })
})
