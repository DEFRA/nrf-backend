import { vi } from 'vitest'

/**
 * The logger every `createLogger()` returns in a test file that mocks the
 * logger module with `mockLoggerModule`.
 */
export const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn()
}

/**
 * The logger module with `createLogger` returning `mockLogger`. `vi.mock` is
 * hoisted above the imports, so load this inside its factory:
 *
 *   vi.mock('<path>/common/helpers/logging/logger.js', async () =>
 *     (await import('<path>/test-utils/mock-logger.js')).mockLoggerModule()
 *   )
 *
 * @returns {{ createLogger: import('vitest').Mock<() => typeof mockLogger> }}
 */
export const mockLoggerModule = () => ({
  createLogger: vi.fn(() => mockLogger)
})
