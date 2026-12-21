import { audit } from '@defra/cdp-auditing'

/**
 * The calls made to the mocked `audit` for one event action. The test file
 * must mock `@defra/cdp-auditing`.
 * @param {string} action - e.g. 'update-quote'
 * @returns {Parameters<typeof audit>[]}
 */
export const auditCallsFor = (action) =>
  vi.mocked(audit).mock.calls.filter(([{ event }]) => event.action === action)
