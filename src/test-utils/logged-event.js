/**
 * The arguments of the first call to a mocked log method whose context has
 * the ECS event action given: `[context, message]`.
 * @param {object} params
 * @param {import('vitest').Mock} params.log - e.g. `mockLogger.info`
 * @param {string} params.action
 * @returns {[{ event?: { action?: string, outcome?: string } }, string] | undefined}
 */
export const findLoggedEvent = ({ log, action }) =>
  log.mock.calls.find(([context]) => context?.event?.action === action)
