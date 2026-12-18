import { randomUUID } from 'node:crypto'

import { adminUser } from './internalStaffAccess.js'

/**
 * The request behind an addition to the list: who asked for it, and its Jira
 * ticket.
 */
export const requestDetails = {
  requestor: 'Grace Hopper',
  jiraTicket: 'NRF2-1234'
}

export const uniqueDeveloperEmail = () =>
  `developer.${randomUUID()}@example.com`

/**
 * The fields of a new user that a test may leave out or replace.
 * @typedef {Partial<import('../../services/db/private-beta-users/columns.js').NewPrivateBetaUser>} PrivateBetaUserOverrides
 */

/** @param {PrivateBetaUserOverrides} [overrides] Replace the defaults */
export const validAddPayload = (overrides = {}) => ({
  email: uniqueDeveloperEmail(),
  ...requestDetails,
  ...adminUser,
  ...overrides
})

/** A row as the list endpoint returns it */
export const privateBetaUser = {
  id: 9,
  email: 'jane.smith@example.com',
  ...requestDetails,
  ...adminUser,
  createdAt: new Date('2026-12-01T09:30:00Z')
}
