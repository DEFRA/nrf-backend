import { audit } from '@defra/cdp-auditing'

import { auditUnavailableError } from './fixtures/service-errors.js'

/**
 * The events passed to the mocked `audit` with the action given, in the order
 * they were sent. The test file must `vi.mock('@defra/cdp-auditing')`.
 * @param {string} action - e.g. `update-quote`
 * @returns {Array<Parameters<typeof audit>[0]>}
 */
export const auditedEvents = (action) =>
  vi
    .mocked(audit)
    .mock.calls.map(([auditEvent]) => auditEvent)
    .filter(({ event }) => event.action === action)

/**
 * Makes the mocked `audit` throw for events with the action given, and accept
 * every other event. The test file must `vi.mock('@defra/cdp-auditing')`.
 * @param {string} action - e.g. `update-quote`
 */
export const failAuditOf = (action) =>
  vi.mocked(audit).mockImplementation(({ event }) => {
    if (event.action === action) {
      throw auditUnavailableError()
    }
  })
