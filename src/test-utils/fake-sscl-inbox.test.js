import { createFakeSsclInbox } from './fake-sscl-inbox.js'
import {
  fakeSsclReplyTime,
  ssclBadlyNamedTestFilename,
  ssclTestInvoiceFilename
} from './fixtures/sscl.js'

const mockLogger = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }))
vi.mock('../common/helpers/logging/logger.js', () => ({
  createLogger: () => mockLogger
}))

const pushFolder = '/push'
const oversized = { name: ssclTestInvoiceFilename, size: 11 }
const badlyNamed = { name: ssclBadlyNamedTestFilename, size: 1 }
const partial = { name: `${ssclTestInvoiceFilename}.part`, size: 1 }

describe('createFakeSsclInbox', () => {
  let session
  let folders
  let inbox

  beforeEach(() => {
    session = { list: vi.fn(), download: vi.fn(), remove: vi.fn() }
    folders = {
      inPushFolder: (work) => work(session),
      removePushedFileWithAnyName: vi.fn()
    }
    inbox = createFakeSsclInbox({
      folders,
      pushFolder,
      keys: {},
      maxFileBytes: 10,
      now: () => fakeSsclReplyTime
    })
  })

  it('takes oversized and badly named files without downloading them, and leaves partial ones', async () => {
    session.list.mockResolvedValue([oversized, badlyNamed, partial])

    const received = await inbox.takePushedFiles()

    expect(received.map(({ filename }) => filename)).toEqual([
      oversized.name,
      badlyNamed.name
    ])
    expect(inbox.records()).toEqual(received)
    expect(session.download).not.toHaveBeenCalled()
    expect(session.remove.mock.calls).toEqual([
      [{ folder: pushFolder, filename: oversized.name }]
    ])
    expect(folders.removePushedFileWithAnyName.mock.calls).toEqual([
      [badlyNamed.name]
    ])
  })

  it('logs a file it cannot take and still takes the others', async () => {
    const error = new Error('in use')
    session.list.mockResolvedValue([oversized, badlyNamed])
    session.remove.mockRejectedValue(error)

    await inbox.takePushedFiles()

    expect(mockLogger.error).toHaveBeenCalledWith(
      error,
      `Fake SSCL could not take "${oversized.name}"`
    )
    expect(inbox.records().map(({ filename }) => filename)).toEqual([
      badlyNamed.name
    ])
  })
})
