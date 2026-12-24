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
 * hoisted above the imports, so mock the logger module with a factory that
 * dynamically imports this module and returns `mockLoggerModule()`.
 *
 * @returns {{ createLogger: import('vitest').Mock<() => typeof mockLogger> }}
 */
export const mockLoggerModule = () => ({
  createLogger: vi.fn(() => mockLogger)
})
