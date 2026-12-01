import { http, HttpResponse } from 'msw'

import { statusCodes } from '../common/constants/status-codes.js'
import { runSsclSmokeTest } from './sscl-smoke-test.js'
import { setupMswServer } from './setup-msw-server.js'
import {
  ssclSmokeTestParams as params,
  stubSsclSmokeTestServices
} from './sscl-smoke-test-stubs.js'
import {
  fakeSsclInvoiceRecord,
  fakeSsclInvoiceReplyFilename as replyFilename,
  fakeSsclReceivedWithReply,
  ssclTestExchangeResponse as exchange,
  ssclTestInvoiceFilename as pushed,
  ssclTestLaterInvoiceFilename
} from './fixtures/sscl.js'

const { backendUrl, fakeSsclUrl } = params

const received = [replyFilename, 'received']
const otherRecord = {
  ...fakeSsclInvoiceRecord,
  filename: ssclTestLaterInvoiceFilename
}

describe('runSsclSmokeTest', () => {
  const mswServer = setupMswServer()

  it('passes when the reply to the first push is pulled and removed on the next exchange', async () => {
    stubSsclSmokeTestServices({
      mswServer,
      exchanges: [exchange(), exchange({ pulled: [received] })]
    })
    const log = vi.fn()

    const result = await runSsclSmokeTest({ ...params, log })

    expect(result).toEqual({ pushed, reply: replyFilename })
    expect(log).toHaveBeenCalledTimes(3)
  })

  it('passes when the first exchange pulls the reply to its own push', async () => {
    stubSsclSmokeTestServices({
      mswServer,
      exchanges: [exchange({ pulled: [received] }), exchange()]
    })

    expect(await runSsclSmokeTest(params)).toEqual({
      pushed,
      reply: replyFilename
    })
  })

  it('passes when a pulled file was gone before it could be pulled', async () => {
    stubSsclSmokeTestServices({
      mswServer,
      exchanges: [
        exchange(),
        exchange({ pulled: [received, ['other.txt.pgp', 'gone']] })
      ]
    })

    expect(await runSsclSmokeTest(params)).toEqual({
      pushed,
      reply: replyFilename
    })
  })

  it('waits while the fake SSCL has only other files, then has taken the file but not replied', async () => {
    stubSsclSmokeTestServices({
      mswServer,
      exchanges: [exchange(), exchange({ pulled: [received] })],
      receivedLists: [
        [otherRecord],
        [otherRecord, fakeSsclInvoiceRecord],
        [otherRecord, ...fakeSsclReceivedWithReply]
      ]
    })

    expect(await runSsclSmokeTest(params)).toEqual({
      pushed,
      reply: replyFilename
    })
  })

  it('passes when the second push has the same name and is still in the push folder', async () => {
    stubSsclSmokeTestServices({
      mswServer,
      exchanges: [
        exchange(),
        exchange({ pushed, pushFolder: [pushed], pulled: [received] })
      ]
    })

    expect(await runSsclSmokeTest(params)).toEqual({
      pushed,
      reply: replyFilename
    })
  })

  it.each([
    {
      when: 'the exchange fails, even if the reply was pulled',
      exchanges: [exchange({ ok: false, pulled: [received] })],
      message: 'The test exchange failed'
    },
    {
      when: 'the fake SSCL rejects the file',
      exchanges: [exchange()],
      receivedLists: [
        [
          {
            ...fakeSsclInvoiceRecord,
            accepted: false,
            problems: ['File is empty']
          }
        ]
      ],
      message: `The fake SSCL rejected ${pushed}: File is empty`
    },
    {
      when: 'the fake SSCL never replies',
      exchanges: [exchange()],
      receivedLists: [[fakeSsclInvoiceRecord]],
      message: `did not accept and reply to ${pushed}`
    },
    {
      when: 'the reply was gone rather than received',
      exchanges: [exchange(), exchange({ pulled: [[replyFilename, 'gone']] })],
      message: `The reply ${replyFilename} was gone, not received`
    },
    {
      when: 'the backend does not pull the reply',
      exchanges: [exchange(), exchange({ notProcessed: 2 })],
      message: `did not pull ${replyFilename}; it pulled [] and left 2 for a later pull`
    },
    {
      when: 'the pushed file is still in the push folder',
      exchanges: [
        exchange(),
        exchange({
          pushed: ssclTestLaterInvoiceFilename,
          pushFolder: [pushed],
          pulled: [received]
        })
      ],
      message: `${pushed} is still in the push folder`
    }
  ])('fails when $when', async ({ exchanges, receivedLists, message }) => {
    stubSsclSmokeTestServices({ mswServer, exchanges, receivedLists })

    await expect(runSsclSmokeTest(params)).rejects.toThrow(message)
  })

  it('fails before sending anything when a fault is set on the fake SSCL', async () => {
    const backendCalled = vi.fn()
    stubSsclSmokeTestServices({
      mswServer,
      exchanges: [exchange()],
      fault: 'no-reply'
    })
    mswServer.use(
      http.post(`${backendUrl}/sftp/test-file`, () => {
        backendCalled()
        return HttpResponse.json(exchange())
      })
    )

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      'The fake SSCL has the no-reply fault set'
    )
    expect(backendCalled).not.toHaveBeenCalled()
  })

  it.each(['/fault', '/received'])(
    'fails when the fake SSCL’s GET %s returns an error status',
    async (path) => {
      stubSsclSmokeTestServices({ mswServer, exchanges: [exchange()] })
      const url = `${fakeSsclUrl}${path}`
      mswServer.use(
        http.get(
          url,
          () =>
            new HttpResponse(null, { status: statusCodes.internalServerError })
        )
      )

      await expect(runSsclSmokeTest(params)).rejects.toThrow(
        `GET ${url} returned 500`
      )
    }
  )

  it('fails when the backend returns an error status', async () => {
    stubSsclSmokeTestServices({ mswServer, exchanges: [] })
    mswServer.use(
      http.post(
        `${backendUrl}/sftp/test-file`,
        () => new HttpResponse(null, { status: statusCodes.notFound })
      )
    )

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      `POST ${backendUrl}/sftp/test-file returned 404`
    )
  })
})
