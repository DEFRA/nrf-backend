import { buildLogger } from '@defra/nrf-library'

import { getLoggerOptions } from './logger-options.js'

let logger

/**
 * The service's logger, built from config on the first call and then shared.
 * Modules call this at the top level, so the first call is usually at import.
 * @returns {import('pino').Logger} The logger
 */
function createLogger() {
  logger ??= buildLogger(getLoggerOptions())
  return logger
}

export { createLogger }
