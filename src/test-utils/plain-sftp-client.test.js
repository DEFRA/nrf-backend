import SftpClient from 'ssh2-sftp-client'

import { withPlainSftpClient } from './plain-sftp-client.js'
import { generateSshTestKeyPair } from './ssh-test-keys.js'

const mockLogger = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('../common/helpers/logging/logger.js', () => ({
  createLogger: () => mockLogger
}))

const error = new Error('refused')

describe('withPlainSftpClient', () => {
  let settings
  let connect
  let end

  beforeEach(() => {
    const { public: hostKey, private: privateKey } = generateSshTestKeyPair()
    settings = {
      host: '127.0.0.1',
      port: 22,
      username: 'user',
      privateKey,
      hostKey,
      timeoutMs: 1000
    }
    connect = vi.spyOn(SftpClient.prototype, 'connect').mockResolvedValue()
    end = vi.spyOn(SftpClient.prototype, 'end').mockResolvedValue(true)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns what the work returns and ends the connection', async () => {
    const result = await withPlainSftpClient({
      settings,
      work: async () => 'done'
    })

    expect(result).toBe('done')
    expect(end).toHaveBeenCalledTimes(1)
  })

  it('ends the connection when the work fails', async () => {
    const work = () => Promise.reject(error)

    await expect(withPlainSftpClient({ settings, work })).rejects.toBe(error)
    expect(end).toHaveBeenCalledTimes(1)
  })

  it('logs a failed disconnect and still returns what the work returned', async () => {
    end.mockRejectedValue(error)

    const result = await withPlainSftpClient({
      settings,
      work: async () => 'done'
    })

    expect(result).toBe('done')
    expect(mockLogger.error).toHaveBeenCalledWith(
      error,
      'Plain SFTP disconnect failed'
    )
  })

  it('does not end a connection that failed to open', async () => {
    connect.mockRejectedValue(error)
    const work = vi.fn()

    await expect(withPlainSftpClient({ settings, work })).rejects.toBe(error)
    expect(work).not.toHaveBeenCalled()
    expect(end).not.toHaveBeenCalled()
  })

  it('closes the connection and fails when the work never finishes', async () => {
    vi.useFakeTimers()
    let destroy
    const work = (client) => {
      destroy = vi.spyOn(client.client, 'destroy')
      return new Promise(() => {})
    }

    const outcome = expect(
      withPlainSftpClient({ settings, work })
    ).rejects.toThrow('Plain SFTP session timed out after 15000ms')
    await vi.advanceTimersByTimeAsync(15000)
    await outcome

    expect(destroy).toHaveBeenCalledTimes(1)
  })
})
