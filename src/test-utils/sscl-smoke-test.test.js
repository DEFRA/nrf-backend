import { http, HttpResponse } from 'msw'

import { statusCodes } from '../common/constants/status-codes.js'
import { runSsclSmokeTest } from './sscl-smoke-test.js'
import { setupMswServer } from './setup-msw-server.js'
import {
  ssclSmokeTestParams as params,
  stubSsclSmokeTestServices
} from './sscl-smoke-test-stubs.js'
import {
  fakeSsclCustomerRecord,
  fakeSsclInvoiceRecord,
  fakeSsclInvoiceReplyFilename as replyFilename,
  fakeSsclReceivedWithReply,
  ssclTestExchangeResponse as exchange,
  ssclTestExchangesWithReply,
  ssclTestInvoiceFilename as pushed,
  ssclTestLaterInvoiceFilename,
  ssclTestReplyFilename
} from './fixtures/sscl.js'

const { backendUrl, fakeSsclUrl } = params

const received = [replyFilename, 'received']

describe('runSsclSmokeTest', () => {
  const mswServer = setupMswServer()

  it('passes when the reply to the first push is pulled and removed on the next exchange', async () => {
    stubSsclSmokeTestServices({
      mswServer,
      exchanges: ssclTestExchangesWithReply
    })
    const log = vi.fn()

    const result = await runSsclSmokeTest({ ...params, log })

    expect(result).toEqual({ pushed, reply: replyFilename })
    expect(log).toHaveBeenCalledTimes(3)
  })

  it.each([
    {
      when: 'the first exchange pulls the reply to its own push',
      exchanges: [exchange({ pulled: [received] }), exchange()]
    },
    {
      when: 'another pulled file was gone before it could be pulled',
      exchanges: [
        exchange(),
        exchange({ pulled: [received, [ssclTestReplyFilename, 'gone']] })
      ]
    },
    {
      when: 'the fake SSCL takes the file late and replies later still',
      exchanges: ssclTestExchangesWithReply,
      receivedLists: [
        [fakeSsclCustomerRecord],
        [fakeSsclCustomerRecord, fakeSsclInvoiceRecord],
        [fakeSsclCustomerRecord, ...fakeSsclReceivedWithReply]
      ]
    },
    {
      when: 'the second push has the same name and is still in the push folder',
      exchanges: [
        exchange(),
        exchange({ pushed, pushFolder: [pushed], pulled: [received] })
      ]
    }
  ])('passes when $when', async ({ exchanges, receivedLists }) => {
    stubSsclSmokeTestServices({ mswServer, exchanges, receivedLists })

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
      when: 'the fake SSCL never receives the file',
      exchanges: [exchange()],
      receivedLists: [[]],
      timeoutMs: 50,
      message: `The fake SSCL did not receive ${pushed} within 50ms`
    },
    {
      when: 'the fake SSCL never replies',
      exchanges: [exchange()],
      receivedLists: [[fakeSsclInvoiceRecord]],
      timeoutMs: 50,
      message: `The fake SSCL accepted ${pushed} but did not reply within 50ms`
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
  ])(
    'fails when $when',
    async ({ exchanges, receivedLists, timeoutMs, message }) => {
      stubSsclSmokeTestServices({ mswServer, exchanges, receivedLists })

      await expect(
        runSsclSmokeTest({ ...params, ...(timeoutMs && { timeoutMs }) })
      ).rejects.toThrow(message)
    }
  )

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

  it('names the request when the response is not JSON', async () => {
    stubSsclSmokeTestServices({ mswServer, exchanges: [] })
    const url = `${fakeSsclUrl}/fault`
    mswServer.use(http.get(url, () => HttpResponse.html('<html>')))

    await expect(runSsclSmokeTest(params)).rejects.toThrow(`GET ${url} failed`)
  })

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
