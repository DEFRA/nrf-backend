import SftpClient from 'ssh2-sftp-client'

import { fakeSsclReplyFilename } from './fake-sscl.js'
import {
  fakeSsclReplyTime,
  fakeSsclStartupReplyFilename,
  ssclBadlyNamedTestFilename,
  ssclTestInvoiceFilename,
  ssclTestInvoiceStem
} from './fixtures/sscl.js'
import { setupFakeSsclService } from './setup-fake-sscl-service.js'
import {
  namesInSftpTestFolder,
  putInSftpTestFolder,
  sftpFakeSsclTestFolders as folders
} from './sftp-test-server.js'

const invoice = { filename: ssclTestInvoiceFilename, data: Buffer.from('x') }

describe('fake SSCL service over SFTP', { timeout: 30000 }, () => {
  const { getClient, createService, pullStatuses } = setupFakeSsclService({
    folders
  })

  const namesIn = (direction) => namesInSftpTestFolder({ direction, folders })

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

    const replyFilename = fakeSsclReplyFilename({
      about: ssclTestInvoiceStem,
      time: fakeSsclReplyTime
    })
    expect(received).toEqual([
      {
        filename: ssclTestInvoiceFilename,
        receivedAt: fakeSsclReplyTime.toISOString(),
        size: expect.any(Number),
        accepted: true,
        problems: [],
        replyFilename
      }
    ])
    expect(service.records()).toEqual(received)
    expect(await namesIn('push')).toEqual([])
    expect(await pullStatuses()).toEqual([
      { filename: replyFilename, status: 'received' }
    ])
  })

  it('records the problems with a file it rejects and does not reply', async () => {
    const service = createService()
    await getClient().pushFile({
      filename: ssclBadlyNamedTestFilename,
      data: Buffer.from('x')
    })

    const [entry] = await service.processPushFolder()

    expect(entry).toMatchObject({
      accepted: false,
      problems: [expect.stringMatching(/^Name does not match/)]
    })
    expect(entry.replyFilename).toBeUndefined()
    expect(await namesIn('push')).toEqual([])
    expect(await namesIn('pull')).toEqual([])
  })

  it('rejects a second file with a name it has already received', async () => {
    const service = createService()
    await getClient().pushFile(invoice)
    await service.processPushFolder()
    await getClient().pushFile(invoice)

    const [entry] = await service.processPushFolder()

    expect(entry.problems).toEqual([
      'A file with this name was already received'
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
    ['unsigned-reply', 'unverified'],
    ['wrong-key-reply', 'unverified'],
    ['oversized-reply', 'too-large'],
    ['odd-name-reply', 'download-failed']
  ])(
    'with the %s fault, sends a reply NRF rejects as %s',
    async (fault, status) => {
      const service = createService()
      service.setFault(fault)

      await service.sendStartupReply()

      expect((await pullStatuses()).map((file) => file.status)).toEqual([
        status
      ])
    }
  )

  it('with the no-reply fault, takes the file but sends nothing', async () => {
    const service = createService({ fault: 'no-reply' })
    await getClient().pushFile(invoice)

    const [entry] = await service.processPushFolder()

    expect(entry).toMatchObject({ accepted: true, replyFilename: undefined })
    expect(await namesIn('push')).toEqual([])
    expect(await namesIn('pull')).toEqual([])
  })

  it('with the slow-reply fault, waits before replying', async () => {
    const slowReplyMs = 500
    const service = createService({ fault: 'slow-reply', slowReplyMs })
    const started = Date.now()

    await service.sendStartupReply()

    expect(Date.now() - started).toBeGreaterThanOrEqual(slowReplyMs)
    expect(await namesIn('pull')).toEqual([fakeSsclStartupReplyFilename])
  })

  it('replies normally again once the fault is cleared', async () => {
    const service = createService({ fault: 'no-reply' })

    service.setFault(undefined)
    await service.sendStartupReply()

    expect(service.fault()).toBeUndefined()
    expect(await pullStatuses()).toEqual([
      { filename: fakeSsclStartupReplyFilename, status: 'received' }
    ])
  })

  it('clears the pull folder of replies NRF will never take, whatever their names', async () => {
    const service = createService({ fault: 'odd-name-reply' })
    const sent = await service.sendStartupReply()

    const removed = await service.clearPullFolder()

    expect(sent).toContain(' ')
    expect(removed).toEqual([sent])
    expect(await namesIn('pull')).toEqual([])
  })

  it('still replies to the other files when one reply fails', async () => {
    const service = createService()
    await getClient().pushFile(invoice)
    await getClient().pushFile({
      filename: invoice.filename.replace('05.dat', '06.dat'),
      data: invoice.data
    })
    service.setFault('odd-name-reply')
    let calls = 0
    const original = SftpClient.prototype.put
    const put = vi
      .spyOn(SftpClient.prototype, 'put')
      .mockImplementation(function failFirst(...args) {
        calls++
        return calls === 1
          ? Promise.reject(new Error('disk full'))
          : original.apply(this, args)
      })
    try {
      const entries = await service.processPushFolder()

      expect(entries.map((entry) => Boolean(entry.replyFilename))).toEqual([
        false,
        true
      ])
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
