import { INTERNAL_STAFF_ACCESS_TYPES } from '@defra/nrf-library'
import { randomUUID } from 'node:crypto'

export const COMMITMENT_CERTIFICATE_ACCESS =
  INTERNAL_STAFF_ACCESS_TYPES.commitmentCertificate

export const adminUser = {
  createdByEmail: 'admin.user@defra.gov.uk',
  createdByName: 'Alex Admin'
}

export const uniqueStaffEmail = () => `staff.${randomUUID()}@defra.gov.uk`

export const validAddPayload = (overrides = {}) => ({
  accessType: COMMITMENT_CERTIFICATE_ACCESS,
  email: uniqueStaffEmail(),
  ...adminUser,
  ...overrides
})

export const STAFF_EMAIL = 'staff.member@defra.gov.uk'

export const staffAccessRow = { id: 7, email: STAFF_EMAIL }
