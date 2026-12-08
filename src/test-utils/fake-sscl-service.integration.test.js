import { setTimeout as wait } from 'node:timers/promises'
import SftpClient from 'ssh2-sftp-client'

import { fakeSsclReplyFaults } from './fake-sscl.js'
import { pushedByNrf } from './fake-sscl-test-helpers.js'
import {
  fakeSsclInvoiceReplyFilename,
  fakeSsclReplyTime,
  fakeSsclStartupReplyFilename,
  ssclBadlyNamedTestFilename,
  ssclTestInvoiceFilename,
  ssclTestLaterInvoiceFilename
} from './fixtures/sscl.js'
import { setupFakeSsclService } from './setup-fake-sscl-service.js'
import {
  putInSftpTestFolder,
  sftpFakeSsclTestFolders as folders
} from './sftp-test-server.js'

vi.mock('node:timers/promises', { spy: true })

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn()
}))
vi.mock('../common/helpers/logging/logger.js', () => ({
  createLogger: () => mockLogger
}))

const data = Buffer.from('x')
const invoice = { filename: ssclTestInvoiceFilename, data }
const laterInvoice = { filename: ssclTestLaterInvoiceFilename, data }

describe('fake SSCL service over SFTP', { timeout: 30000 }, () => {
  const {
    getClient,
    getPgpKeys,
    createService,
    pullStatuses,
    namesIn,
    putPushedFileWithAnyName
  } = setupFakeSsclService({ folders })

  it('sends a startup reply NRF can pull', async () => {
    await createService().sendStartupReply()

    expect(await pullStatuses()).toEqual([
      { filename: fakeSsclStartupReplyFilename, status: 'received' }
    ])
  })

  it('takes what NRF pushes out of the push folder, records it and replies', async () => {
    const service = createService()
    await getClient().pushFile(invoice)

    const received = await service.processPushFolder()

    expect(received).toEqual([
      {
        filename: ssclTestInvoiceFilename,
        receivedAt: fakeSsclReplyTime.toISOString(),
        size: expect.any(Number),
        accepted: true,
        problems: [],
        replyFilename: fakeSsclInvoiceReplyFilename
      }
    ])
    expect(service.records()).toEqual(received)
    expect(await namesIn('push')).toEqual([])
    expect(await pullStatuses()).toEqual([
      { filename: fakeSsclInvoiceReplyFilename, status: 'received' }
    ])
  })

  it('records the problems with a file it rejects and does not reply', async () => {
    const service = createService()
    await getClient().pushFile({
      filename: ssclBadlyNamedTestFilename,
      data
    })

    const [entry] = await service.processPushFolder()

    expect(entry).toMatchObject({
      accepted: false,
      problems: [expect.stringMatching(/^Name does not match/)]
    })
    expect(entry.replyFilename).toBeUndefined()
    expect(service.records()).toEqual([entry])
    expect(await namesIn('push')).toEqual([])
    expect(await namesIn('pull')).toEqual([])
  })

  it('rejects and takes a file whose name is not safe to download', async () => {
    const service = createService()
    const unsafeName = 'not safe.dat.pgp'
    await putPushedFileWithAnyName({ filename: unsafeName, data })

    await service.processPushFolder()

    expect(service.records()).toMatchObject([
      {
        filename: unsafeName,
        accepted: false,
        problems: [expect.stringMatching(/^Name does not match/)]
      }
    ])
    expect(await namesIn('push')).toEqual([])
    expect(await namesIn('pull')).toEqual([])
  })

  it('rejects a file not signed by NRF, takes it and does not reply', async () => {
    const service = createService()
    const pgp = getPgpKeys()
    await putInSftpTestFolder({
      direction: 'push',
      folders,
      filename: ssclTestInvoiceFilename,
      data: await pushedByNrf({ text: 'x', pgp, signer: pgp.stranger })
    })

    await service.processPushFolder()

    expect(service.records()).toMatchObject([
      {
        filename: ssclTestInvoiceFilename,
        accepted: false,
        problems: [
          expect.stringMatching(/^Not encrypted to SSCL and signed by NRF/)
        ]
      }
    ])
    expect(await namesIn('push')).toEqual([])
    expect(await namesIn('pull')).toEqual([])
  })

  it('rejects a second file with a name it has already received', async () => {
    const service = createService()
    await getClient().pushFile(invoice)
    await service.processPushFolder()
    await getClient().pushFile(invoice)

    const [entry] = await service.processPushFolder()

    expect(entry).toMatchObject({
      accepted: false,
      problems: ['A file with this name was already received']
    })
    expect(service.records()).toEqual([
      expect.objectContaining({ accepted: true }),
      entry
    ])
  })

  it('leaves a file NRF is still uploading', async () => {
    const service = createService()
    const partial = `${ssclTestInvoiceFilename}.part`
    await putInSftpTestFolder({
      direction: 'push',
      folders,
      filename: partial,
      data: Buffer.from('half')
    })

    expect(await service.processPushFolder()).toEqual([])
    expect(await namesIn('push')).toEqual([partial])
  })

  it('rejects and takes a well named file over the size limit', async () => {
    const service = createService({ maxFileBytes: 10 })
    await putInSftpTestFolder({
      direction: 'push',
      folders,
      filename: ssclTestInvoiceFilename,
      data: Buffer.alloc(11)
    })

    await service.processPushFolder()

    expect(service.records()).toMatchObject([
      { accepted: false, size: 11, problems: ['File is over 10 bytes'] }
    ])
    expect(await namesIn('push')).toEqual([])
    expect(await namesIn('pull')).toEqual([])
  })

  it('rejects a file over the size limit, with any name problems, and does not reply', async () => {
    const service = createService({ maxFileBytes: 10 })
    await putInSftpTestFolder({
      direction: 'push',
      folders,
      filename: ssclBadlyNamedTestFilename,
      data: Buffer.alloc(11)
    })

    const [entry] = await service.processPushFolder()

    expect(entry).toMatchObject({
      accepted: false,
      size: 11,
      problems: [
        expect.stringMatching(/^Name does not match/),
        'File is over 10 bytes'
      ]
    })
    expect(await namesIn('push')).toEqual([])
    expect(await namesIn('pull')).toEqual([])
  })

  it.each([
    [fakeSsclReplyFaults.unsigned, 'unverified'],
    [fakeSsclReplyFaults.wrongKey, 'unverified'],
    [fakeSsclReplyFaults.oversized, 'too-large'],
    [fakeSsclReplyFaults.oddName, 'download-failed']
  ])(
    'with the %s fault, sends a reply NRF rejects as %s and leaves in the pull folder',
    async (fault, status) => {
      const service = createService()
      service.setFault(fault)

      const filename = await service.sendStartupReply()

      expect(await pullStatuses()).toEqual([{ filename, status }])
      expect(await namesIn('pull')).toEqual([filename])
    }
  )

  it('with the no-reply fault, takes the file but sends nothing', async () => {
    const service = createService({ fault: 'no-reply' })
    await getClient().pushFile(invoice)

    const [entry] = await service.processPushFolder()

    expect(entry).toMatchObject({ accepted: true, replyFilename: undefined })
    expect(service.records()).toEqual([entry])
    expect(await namesIn('push')).toEqual([])
    expect(await pullStatuses()).toEqual([])
  })

  it('with the slow-reply fault, waits before replying, whatever fault is set meanwhile', async () => {
    const slowReplyMs = 500
    const waitStarted = Promise.withResolvers()
    const waitFinished = Promise.withResolvers()
    vi.mocked(wait).mockImplementationOnce(() => {
      waitStarted.resolve()
      return waitFinished.promise
    })
    const service = createService({ fault: 'slow-reply', slowReplyMs })

    const sending = service.sendStartupReply()
    await waitStarted.promise

    expect(wait).toHaveBeenCalledWith(slowReplyMs)
    expect(await namesIn('pull')).toEqual([])

    service.setFault(fakeSsclReplyFaults.oddName)
    waitFinished.resolve()
    await sending

    expect(await pullStatuses()).toEqual([
      { filename: fakeSsclStartupReplyFilename, status: 'received' }
    ])
  })

  it('replies normally to the next file once the fault is cleared', async () => {
    const service = createService({ fault: 'no-reply' })
    await getClient().pushFile(invoice)
    await service.processPushFolder()

    service.setFault(undefined)
    await getClient().pushFile(laterInvoice)
    const [{ filename, replyFilename }] = await service.processPushFolder()

    expect(service.fault()).toBeUndefined()
    expect(filename).toBe(laterInvoice.filename)
    expect(await pullStatuses()).toEqual([
      { filename: replyFilename, status: 'received' }
    ])
  })

  it('clears the pull folder of replies NRF will never take, whatever their names', async () => {
    const service = createService({
      fault: fakeSsclReplyFaults.oddName
    })
    const sent = await service.sendStartupReply()

    const removed = await service.clearPullFolder()

    expect(sent).toContain(' ')
    expect(removed).toEqual([sent])
    expect(await namesIn('pull')).toEqual([])
  })

  it('leaves a file it cannot take, still takes the others, and takes it next time', async () => {
    const service = createService()
    await getClient().pushFile(invoice)
    await getClient().pushFile(laterInvoice)
    const remove = vi
      .spyOn(SftpClient.prototype, 'delete')
      .mockRejectedValueOnce(new Error('in use'))
    try {
      await service.processPushFolder()

      expect(await namesIn('push')).toEqual([invoice.filename])
      expect(service.records().map(({ filename }) => filename)).toEqual([
        laterInvoice.filename
      ])
    } finally {
      remove.mockRestore()
    }

    const [entry] = await service.processPushFolder()

    expect(entry).toMatchObject({
      filename: invoice.filename,
      accepted: true
    })
    expect(await namesIn('push')).toEqual([])
  })

  it('still replies to the other files when one reply fails', async () => {
    const service = createService()
    await getClient().pushFile(invoice)
    await getClient().pushFile(laterInvoice)
    const error = new Error('disk full')
    const put = vi
      .spyOn(SftpClient.prototype, 'put')
      .mockRejectedValueOnce(error)
    try {
      const [failed, replied] = await service.processPushFolder()

      expect(failed).toMatchObject({
        filename: invoice.filename,
        accepted: true
      })
      expect(failed.replyFilename).toBeUndefined()
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ message: error.message }),
        `Fake SSCL could not reply to "${invoice.filename}"`
      )
      expect(replied.filename).toBe(laterInvoice.filename)
      expect(await namesIn('pull')).toEqual([replied.replyFilename])
    } finally {
      put.mockRestore()
    }
  })

  it('refuses an unknown fault when set', () => {
    expect(() => createService().setFault('on-fire')).toThrow(
      'Unknown fake SSCL fault on-fire'
    )
  })

  it('refuses an unknown fault when created', () => {
    expect(() => createService({ fault: 'on-fire' })).toThrow(
      'Unknown fake SSCL fault on-fire'
    )
  })
})
