import { runSsclTestExchange, runSsclTestPull } from './test-exchange.js'
import {
  sftpNoSuchFile,
  ssclErrorCodes
} from '../../common/helpers/sscl/sscl-errors.js'
import {
  overridePullSession,
  withCode
} from '../../test-utils/sscl-test-helpers.js'
import { createInMemorySsclClient } from '../../test-utils/in-memory-sscl.js'
import { receivePushedInMemory } from '../../test-utils/fake-sscl-test-helpers.js'
import {
  fakeSsclLargeReplyFilename as largeReplyFilename,
  fakeSsclStartupReplyFilename as replyFilename,
  fakeSsclStartupReplyText as replyText,
  ssclTestCustomerText,
  ssclTestInvoiceFilename as testFilename,
  ssclTestInvoiceTime as now
} from '../../test-utils/fixtures/sscl.js'

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn()
}))
vi.mock('../../common/helpers/logging/logger.js', () => ({
  createLogger: () => mockLogger
}))

describe('runSsclTestExchange', () => {
  let sscl
  let client

  beforeEach(async () => {
    ;({ sscl, client } = await createInMemorySsclClient())
  })

  it('pushes the test file, lists it, and pulls and removes the reply', async () => {
    const result = await runSsclTestExchange({ client, now })

    expect(result).toEqual({
      ok: true,
      pushed: { ok: true, filename: testFilename },
      pushFolder: {
        ok: true,
        files: [
          {
            name: testFilename,
            size: expect.any(Number),
            modifyTime: expect.any(Number)
          }
        ]
      },
      pulled: {
        ok: true,
        files: [
          expect.objectContaining({
            filename: replyFilename,
            status: 'received'
          })
        ],
        notProcessed: 0
      }
    })
  })

  it('pushes under the next second when the name is already taken', async () => {
    await runSsclTestExchange({ client, now })

    const result = await runSsclTestExchange({ client, now })

    expect(result.pushed).toEqual({
      ok: true,
      filename: 'rainv_NRLINV_20261109173006.dat.pgp'
    })
  })

  it('reports the push as failed when the next second is taken too', async () => {
    await runSsclTestExchange({ client, now })
    await runSsclTestExchange({ client, now })

    const result = await runSsclTestExchange({ client, now })

    expect(result.pushed).toEqual({ ok: false })
    expect(result.ok).toBe(false)
  })

  it.each([
    ['received', true],
    ['gone', true],
    ['too-large', false],
    ['download-failed', false],
    ['changed', false],
    ['unverified', false],
    ['not-stored', false],
    ['replaced', false],
    ['not-deleted', false]
  ])('treats a pulled file that is %s as ok: %s', async (pullStatus, ok) => {
    client.pullFiles = async () => ({
      files: [{ filename: replyFilename, size: 1, status: pullStatus }],
      notProcessed: 0
    })

    const result = await runSsclTestExchange({ client, now })

    expect(result.pulled.ok).toBe(ok)
    expect(result.ok).toBe(ok)
  })

  it('gives the pull a 60 second limit', async () => {
    const pullFiles = vi.spyOn(client, 'pullFiles')

    await runSsclTestExchange({ client, now })

    expect(pullFiles).toHaveBeenCalledWith(
      expect.objectContaining({ stopAfterMs: 60000 })
    )
  })

  it('is still ok when files are left for a later pull', async () => {
    client.pullFiles = async () => ({ files: [], notProcessed: 3 })

    const result = await runSsclTestExchange({ client, now })

    expect(result.ok).toBe(true)
    expect(result.pulled).toEqual({ ok: true, files: [], notProcessed: 3 })
  })

  describe('the summary it logs', () => {
    const summary = () =>
      mockLogger.info.mock.calls.find(
        ([context]) => context?.event?.action === 'sscl-test-exchange'
      )

    it('names the file pushed, the push folder and what the pull did', async () => {
      await runSsclTestExchange({ client, now })

      const [context, message] = summary()
      expect(context.event.outcome).toBe('success')
      expect(message).toMatch(
        new RegExp(
          `^SSCL test exchange finished, ok\\. Push: sent ${testFilename}\\. Push folder: 1 file: ${testFilename} \\(\\d+ bytes\\)\\. Pull: ${replyFilename} received$`
        )
      )
    })

    it('says when there was nothing to pull', async () => {
      await runSsclTestExchange({ client, now })
      mockLogger.info.mockClear()

      await runSsclTestExchange({
        client,
        now: new Date(now.getTime() + 60000)
      })

      expect(summary()[1]).toMatch(/\. Pull: nothing to pull$/)
    })

    it('says which steps failed', async () => {
      sscl.transport.pushFile = () => Promise.reject(new Error('refused'))
      sscl.transport.listPushFolder = () => Promise.reject(new Error('denied'))

      await runSsclTestExchange({ client, now })

      const [context, message] = summary()
      expect(context.event.outcome).toBe('failure')
      expect(message).toMatch(
        /^SSCL test exchange finished, not ok\. Push: failed \(see the error logged for that step\)\. Push folder: failed \(see the error logged for that step\)\. Pull: /
      )
    })
  })

  it('carries on with the other steps when pushing fails, without exposing the error', async () => {
    const error = new Error('connect ECONNREFUSED 10.0.0.1:3128')
    sscl.transport.pushFile = vi.fn(() => Promise.reject(error))

    const result = await runSsclTestExchange({ client, now })

    expect(sscl.transport.pushFile).toHaveBeenCalledTimes(1)
    expect(result.ok).toBe(false)
    expect(result.pushed).toEqual({ ok: false })
    expect(result.pulled.ok).toBe(true)
    expect(JSON.stringify(result)).not.toContain('ECONNREFUSED')
    expect(mockLogger.error).toHaveBeenCalledWith(
      error,
      'SSCL test exchange push step failed'
    )
  })

  it('carries on with the other steps when listing the push folder fails', async () => {
    const error = new Error('Permission denied')
    sscl.transport.listPushFolder = () => Promise.reject(error)

    const result = await runSsclTestExchange({ client, now })

    expect(result).toMatchObject({
      ok: false,
      pushed: { ok: true },
      pushFolder: { ok: false },
      pulled: { ok: true }
    })
    expect(mockLogger.error).toHaveBeenCalledWith(
      error,
      'SSCL test exchange list step failed'
    )
  })

  it('is not ok when a pulled file is left in the pull folder', async () => {
    overridePullSession({
      transport: sscl.transport,
      overrides: { remove: () => Promise.reject(new Error('denied')) }
    })

    const result = await runSsclTestExchange({ client, now })

    expect(result.ok).toBe(false)
    expect(result.pulled).toEqual(
      expect.objectContaining({
        ok: false,
        files: [expect.objectContaining({ status: 'not-deleted' })]
      })
    )
  })

  it('is still ok when a file was gone before it could be pulled', async () => {
    overridePullSession({
      transport: sscl.transport,
      overrides: {
        download: () => Promise.reject(withCode(sftpNoSuchFile))
      }
    })

    const result = await runSsclTestExchange({ client, now })

    expect(result.ok).toBe(true)
    expect(result.pulled).toEqual(
      expect.objectContaining({
        ok: true,
        files: [expect.objectContaining({ status: 'gone' })]
      })
    )
  })

  it('is not ok when another pull is already running', async () => {
    client.pullFiles = () =>
      Promise.reject(withCode(ssclErrorCodes.pullInProgress))

    const result = await runSsclTestExchange({ client, now })

    expect(result.pulled).toEqual({ ok: false })
  })

  it('logs each pulled file and discards its content', async () => {
    await runSsclTestExchange({ client, now })

    expect(mockLogger.info).toHaveBeenCalledWith(
      {
        sscl: {
          filename: replyFilename,
          decryptedSize: expect.any(Number),
          sha256: expect.stringMatching(/^[0-9a-f]{64}$/)
        }
      },
      expect.stringMatching(
        new RegExp(
          `^SSCL test exchange pulled ${replyFilename} \\(\\d+ bytes decrypted\\), content not logged$`
        )
      )
    )
  })

  describe('the file it pushes', () => {
    it('is a dummy invoice file when no file type or content is given', async () => {
      const result = await runSsclTestExchange({ client, now })

      expect(
        (
          await receivePushedInMemory({
            sscl,
            filename: result.pushed.filename
          })
        ).contents.toString()
      ).toBe(
        `NRF to SSCL dummy invoice test file\nSent: ${now.toISOString()}\n`
      )
    })

    it('is a dummy customer file named for customers when the file type is NRLCUST', async () => {
      const result = await runSsclTestExchange({
        client,
        now,
        fileType: 'NRLCUST'
      })

      expect(result.pushed).toEqual({
        ok: true,
        filename: 'rainv_NRLCUST_20261109173005.dat.pgp'
      })
      expect(
        (
          await receivePushedInMemory({
            sscl,
            filename: result.pushed.filename
          })
        ).contents.toString()
      ).toMatch(/^NRF to SSCL dummy customer test file\n/)
    })

    it('holds the content given', async () => {
      const data = Buffer.from(ssclTestCustomerText)

      const result = await runSsclTestExchange({
        client,
        now,
        fileType: 'NRLCUST',
        data
      })

      expect(
        (
          await receivePushedInMemory({
            sscl,
            filename: result.pushed.filename
          })
        ).contents.toString()
      ).toBe(data.toString())
    })

    it('is a dummy file when the content given is empty', async () => {
      const result = await runSsclTestExchange({
        client,
        now,
        data: Buffer.alloc(0)
      })

      expect(result.pushed.ok).toBe(true)
      expect(
        (
          await receivePushedInMemory({
            sscl,
            filename: result.pushed.filename
          })
        ).contents.toString()
      ).toMatch(/^NRF to SSCL dummy invoice test file\n/)
    })
  })

  describe('the content of the files it pulls', () => {
    it('is returned for each file received', async () => {
      const result = await runSsclTestExchange({ client, now })

      expect(result.pulled.files).toEqual([
        expect.objectContaining({
          filename: replyFilename,
          status: 'received',
          content: replyText,
          contentTruncated: false
        })
      ])
    })

    it('is not returned for a file that was not received', async () => {
      overridePullSession({
        transport: sscl.transport,
        overrides: { remove: () => Promise.reject(new Error('denied')) }
      })

      const result = await runSsclTestExchange({ client, now })

      expect(result.pulled.files).toEqual([
        expect.not.objectContaining({ content: expect.anything() })
      ])
    })

    it('is cut short, and says so, when the file is over the limit', async () => {
      await sscl.dropSignedInPullFolder({
        filename: largeReplyFilename,
        data: Buffer.alloc(32769, 'a')
      })

      const result = await runSsclTestExchange({ client, now })

      const file = result.pulled.files.find(
        ({ filename }) => filename === largeReplyFilename
      )
      expect(file.content).toHaveLength(32768)
      expect(file.contentTruncated).toBe(true)
    })

    it('is never logged', async () => {
      await runSsclTestExchange({ client, now })

      const logged = JSON.stringify([
        mockLogger.info.mock.calls,
        mockLogger.warn.mock.calls,
        mockLogger.error.mock.calls
      ])
      expect(logged).not.toContain(replyText.trim())
    })
  })
})

describe('runSsclTestPull', () => {
  let sscl
  let client

  beforeEach(async () => {
    ;({ sscl, client } = await createInMemorySsclClient())
  })

  const pullSummary = () =>
    mockLogger.info.mock.calls.find(
      ([context]) => context?.event?.action === 'sscl-test-pull'
    )

  it('pulls and removes the reply, with its content, and pushes nothing', async () => {
    const pushFile = vi.spyOn(client, 'pushFile')

    const result = await runSsclTestPull({ client })

    expect(result).toEqual({
      ok: true,
      pulled: {
        ok: true,
        files: [
          expect.objectContaining({
            filename: replyFilename,
            status: 'received',
            content: replyText,
            contentTruncated: false
          })
        ],
        notProcessed: 0
      }
    })
    expect(pushFile).not.toHaveBeenCalled()
    expect(await client.listPushFolder()).toEqual([])
    expect((await runSsclTestPull({ client })).pulled.files).toEqual([])
  })

  it('gives the pull a 60 second limit', async () => {
    const pullFiles = vi.spyOn(client, 'pullFiles')

    await runSsclTestPull({ client })

    expect(pullFiles).toHaveBeenCalledWith(
      expect.objectContaining({ stopAfterMs: 60000 })
    )
  })

  it('is not ok when a pulled file is left in the pull folder', async () => {
    overridePullSession({
      transport: sscl.transport,
      overrides: { remove: () => Promise.reject(new Error('denied')) }
    })

    const result = await runSsclTestPull({ client })

    expect(result.ok).toBe(false)
    expect(result.pulled.files).toEqual([
      expect.objectContaining({ status: 'not-deleted' })
    ])
  })

  it('reports a failed pull as ok false without exposing the error', async () => {
    const error = withCode(ssclErrorCodes.pullInProgress)
    client.pullFiles = () => Promise.reject(error)

    const result = await runSsclTestPull({ client })

    expect(result).toEqual({ ok: false, pulled: { ok: false } })
    expect(mockLogger.error).toHaveBeenCalledWith(
      error,
      'SSCL test exchange pull step failed'
    )
  })

  it('logs a summary of what the pull did', async () => {
    await runSsclTestPull({ client })

    const [context, message] = pullSummary()
    expect(context).toEqual({
      sscl: { ok: true },
      event: { action: 'sscl-test-pull', outcome: 'success' }
    })
    expect(message).toBe(
      `SSCL test pull finished, ok. Pull: ${replyFilename} received`
    )
  })

  it('logs a failed summary when the pull fails', async () => {
    client.pullFiles = () => Promise.reject(new Error('refused'))

    await runSsclTestPull({ client })

    const [context, message] = pullSummary()
    expect(context.event.outcome).toBe('failure')
    expect(message).toBe(
      'SSCL test pull finished, not ok. Pull: failed (see the error logged for that step)'
    )
  })
})
