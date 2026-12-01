import { createFakeSsclServer } from './fake-sscl-server.js'
import { createFakeSsclService } from './fake-sscl-service.js'
import { fakeSsclInvoiceRecord } from './fixtures/sscl.js'

const mockLogger = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }))
vi.mock('../common/helpers/logging/logger.js', () => ({
  createLogger: () => mockLogger
}))

const faults = [
  'unsigned-reply',
  'wrong-key-reply',
  'oversized-reply',
  'odd-name-reply',
  'no-reply',
  'slow-reply'
]

describe('createFakeSsclServer', () => {
  let service
  let server

  /**
   * @param {string} method
   * @param {string} url
   */
  const send = async (method, url) => {
    const { statusCode, result } = await server.inject({ method, url })
    return { statusCode, result }
  }

  beforeEach(() => {
    service = createFakeSsclService({ sftp: {}, keys: {}, maxFileBytes: 1 })
    server = createFakeSsclServer({ service })
  })

  it('lists what NRF has pushed', async () => {
    vi.spyOn(service, 'records').mockReturnValue([fakeSsclInvoiceRecord])

    expect(await send('GET', '/received')).toEqual({
      statusCode: 200,
      result: [fakeSsclInvoiceRecord]
    })
  })

  it('shows no fault to start with', async () => {
    expect(await send('GET', '/fault')).toEqual({
      statusCode: 200,
      result: { fault: null }
    })
  })

  it.each(faults)('sets the %s fault', async (fault) => {
    expect(await send('PUT', `/fault?fault=${fault}`)).toEqual({
      statusCode: 200,
      result: { fault }
    })
    expect(await send('GET', '/fault')).toEqual({
      statusCode: 200,
      result: { fault }
    })
  })

  it.each(['/fault', '/fault?fault='])(
    'clears the fault on PUT %s',
    async (url) => {
      await send('PUT', '/fault?fault=no-reply')

      expect(await send('PUT', url)).toEqual({
        statusCode: 200,
        result: { fault: null }
      })
      expect((await send('GET', '/fault')).result).toEqual({ fault: null })
    }
  )

  it.each(['fault=on-fire', 'falut=no-reply'])(
    'refuses PUT /fault?%s, lists the faults and leaves the fault as it was',
    async (query) => {
      await send('PUT', '/fault?fault=no-reply')

      expect(await send('PUT', `/fault?${query}`)).toEqual({
        statusCode: 400,
        result: { faults }
      })
      expect((await send('GET', '/fault')).result).toEqual({
        fault: 'no-reply'
      })
    }
  )

  it('clears the pull folder', async () => {
    const removed = ['reply.txt.pgp']
    vi.spyOn(service, 'clearPullFolder').mockResolvedValue(removed)

    expect(await send('DELETE', '/pull-folder')).toEqual({
      statusCode: 200,
      result: { removed }
    })
  })

  it('returns 500 and logs the error when the pull folder cannot be cleared', async () => {
    const error = new Error('no connection')
    vi.spyOn(service, 'clearPullFolder').mockRejectedValue(error)

    expect((await send('DELETE', '/pull-folder')).statusCode).toBe(500)
    expect(mockLogger.error).toHaveBeenCalledWith(
      error,
      'Fake SSCL could not clear the pull folder'
    )
  })
})
