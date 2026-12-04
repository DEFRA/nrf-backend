import { startFakeSsclLoops } from './fake-sscl-loops.js'
import {
  fakeSsclInvoiceRecord,
  fakeSsclStartupReplyFilename
} from './fixtures/sscl.js'

const mockLogger = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }))
vi.mock('../common/helpers/logging/logger.js', () => ({
  createLogger: () => mockLogger
}))

const pollMs = 2000
const startupRetryMs = 3000
const error = new Error('no connection')

describe('startFakeSsclLoops', () => {
  let service

  const start = () => startFakeSsclLoops({ service, pollMs, startupRetryMs })

  beforeEach(() => {
    vi.useFakeTimers()
    service = {
      sendStartupReply: vi.fn().mockResolvedValue(fakeSsclStartupReplyFilename),
      processPushFolder: vi.fn().mockResolvedValue([])
    }
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends one startup reply', async () => {
    start()
    await vi.advanceTimersByTimeAsync(startupRetryMs * 2)

    expect(service.sendStartupReply).toHaveBeenCalledTimes(1)
    expect(mockLogger.info).toHaveBeenCalledWith(
      { fakeSscl: { filename: fakeSsclStartupReplyFilename } },
      `Fake SSCL sent its startup reply "${fakeSsclStartupReplyFilename}"`
    )
  })

  it('does not claim to have sent a startup reply when the fault stopped it', async () => {
    service.sendStartupReply.mockResolvedValue(undefined)

    start()
    await vi.advanceTimersByTimeAsync(startupRetryMs)

    expect(service.sendStartupReply).toHaveBeenCalledTimes(1)
    expect(mockLogger.info.mock.calls).toEqual([
      [
        { fakeSscl: { filename: undefined } },
        'Fake SSCL sent no startup reply, because of its no-reply fault'
      ]
    ])
  })

  it('tries the startup reply again until it gets through', async () => {
    service.sendStartupReply
      .mockRejectedValueOnce(error)
      .mockRejectedValueOnce(error)

    start()
    await vi.advanceTimersByTimeAsync(startupRetryMs - 1)
    expect(service.sendStartupReply).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    expect(service.sendStartupReply).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(startupRetryMs * 3)
    expect(service.sendStartupReply).toHaveBeenCalledTimes(3)
    expect(mockLogger.error).toHaveBeenCalledWith(
      error,
      'Fake SSCL could not send its startup reply'
    )
  })

  it('takes pushed files at each interval and logs each one', async () => {
    service.processPushFolder
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([fakeSsclInvoiceRecord])

    start()
    await vi.advanceTimersByTimeAsync(pollMs)

    expect(service.processPushFolder).toHaveBeenCalledTimes(2)
    expect(mockLogger.info).toHaveBeenCalledWith(
      { fakeSscl: fakeSsclInvoiceRecord },
      `Fake SSCL received "${fakeSsclInvoiceRecord.filename}" (1 bytes): accepted`
    )
  })

  it('says why it rejected a file in the log message', async () => {
    const rejected = {
      ...fakeSsclInvoiceRecord,
      accepted: false,
      problems: ['not signed by NRF', 'name already used']
    }
    service.processPushFolder.mockResolvedValueOnce([rejected])

    start()
    await vi.advanceTimersByTimeAsync(0)

    expect(mockLogger.info).toHaveBeenCalledWith(
      { fakeSscl: rejected },
      `Fake SSCL received "${rejected.filename}" (1 bytes): rejected, not signed by NRF; name already used`
    )
  })

  it('keeps polling after a poll fails', async () => {
    service.processPushFolder.mockRejectedValueOnce(error)

    start()
    await vi.advanceTimersByTimeAsync(pollMs)

    expect(mockLogger.error).toHaveBeenCalledWith(
      error,
      'Fake SSCL poll failed'
    )
    expect(service.processPushFolder).toHaveBeenCalledTimes(2)
  })

  it('does not start a poll while one is running', async () => {
    service.processPushFolder.mockReturnValue(new Promise(() => {}))

    start()
    await vi.advanceTimersByTimeAsync(pollMs * 3)

    expect(service.processPushFolder).toHaveBeenCalledTimes(1)
  })

  it('takes pushed files while a slow startup reply is being sent', async () => {
    service.sendStartupReply.mockReturnValue(new Promise(() => {}))

    start()
    await vi.advanceTimersByTimeAsync(pollMs)

    expect(service.processPushFolder).toHaveBeenCalledTimes(2)
  })
})
