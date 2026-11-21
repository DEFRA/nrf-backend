import { http, HttpResponse } from 'msw'

import { runSsclSmokeTest } from './sscl-smoke-test.js'
import { setupMswServer } from './setup-msw-server.js'
import {
  fakeSsclReceivedWithReply,
  fakeSsclReplyFilename as replyFilename,
  ssclTestExchangeResponse as exchange,
  ssclTestInvoiceFilename as pushed
} from './fixtures/sscl.js'

const backendUrl = 'http://backend.test'
const fakeSsclUrl = 'http://fake-sscl.test'
const apiKey = 'smoke-test-key'
const params = { backendUrl, fakeSsclUrl, apiKey, pollMs: 1, timeoutMs: 50 }

const received = [replyFilename, 'received']

describe('runSsclSmokeTest', () => {
  const mswServer = setupMswServer()

  const stub = ({
    exchanges,
    fakeSsclRecords = fakeSsclReceivedWithReply,
    fault = null
  }) => {
    const queue = [...exchanges]
    mswServer.use(
      http.get(`${fakeSsclUrl}/fault`, () => HttpResponse.json({ fault })),
      http.post(`${backendUrl}/sftp/test-file`, ({ request }) => {
        expect(request.headers.get('x-api-key')).toBe(apiKey)
        return HttpResponse.json(queue.shift())
      }),
      http.get(`${fakeSsclUrl}/received`, () =>
        HttpResponse.json(fakeSsclRecords)
      )
    )
  }

  it('passes when the reply to the first push is pulled and removed on the next exchange', async () => {
    stub({ exchanges: [exchange(), exchange({ pulled: [received] })] })
    const log = vi.fn()

    const result = await runSsclSmokeTest({ ...params, log })

    expect(result).toEqual({ pushed, reply: replyFilename })
    expect(log).toHaveBeenCalledTimes(3)
  })

  it('passes when the first exchange pulls the reply to its own push', async () => {
    stub({ exchanges: [exchange({ pulled: [received] }), exchange()] })

    expect(await runSsclSmokeTest(params)).toEqual({
      pushed,
      reply: replyFilename
    })
  })

  it('passes when a pulled file was gone before it could be pulled', async () => {
    stub({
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

  it('fails when the exchange fails, even if the reply was pulled', async () => {
    stub({
      exchanges: [exchange({ ok: false, pulled: [received] }), exchange()]
    })

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      'The test exchange failed'
    )
  })

  it('fails with the fake SSCL’s problems when it rejects the file', async () => {
    stub({
      exchanges: [exchange()],
      fakeSsclRecords: [
        { filename: pushed, accepted: false, problems: ['File is empty'] }
      ]
    })

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      `The fake SSCL rejected ${pushed}: File is empty`
    )
  })

  it('fails when the fake SSCL never replies', async () => {
    stub({
      exchanges: [exchange()],
      fakeSsclRecords: [{ filename: pushed, accepted: true, problems: [] }]
    })

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      `did not accept and reply to ${pushed}`
    )
  })

  it('fails before sending anything when a fault is set on the fake SSCL', async () => {
    const backendCalled = vi.fn()
    stub({ exchanges: [exchange()], fault: 'no-reply' })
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

  it('fails when the reply the fake SSCL sent was gone rather than received', async () => {
    stub({
      exchanges: [exchange(), exchange({ pulled: [[replyFilename, 'gone']] })]
    })

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      `The reply ${replyFilename} was gone, not received`
    )
  })

  it('fails when the fake SSCL returns an error status', async () => {
    mswServer.use(
      http.get(`${fakeSsclUrl}/fault`, () =>
        HttpResponse.json({ fault: null })
      ),
      http.post(`${backendUrl}/sftp/test-file`, () =>
        HttpResponse.json(exchange())
      ),
      http.get(
        `${fakeSsclUrl}/received`,
        () => new HttpResponse(null, { status: 500 })
      )
    )

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      'GET /received returned 500'
    )
  })

  it('fails when the backend does not pull the reply', async () => {
    stub({ exchanges: [exchange(), exchange()] })

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      `did not pull ${replyFilename}`
    )
  })

  it('fails when a pulled file was not received and removed', async () => {
    stub({
      exchanges: [
        exchange(),
        exchange({ pulled: [received, ['other.txt.pgp', 'not-deleted']] })
      ]
    })

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      'not received and removed'
    )
  })

  it('fails when the pushed file is still in the push folder', async () => {
    stub({
      exchanges: [
        exchange(),
        exchange({ pushFolder: [pushed], pulled: [received] })
      ]
    })

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      `${pushed} is still in the push folder`
    )
  })

  it('fails when the backend reports the exchange failed', async () => {
    stub({ exchanges: [exchange({ ok: false })], fakeSsclRecords: [] })

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      'The test exchange failed'
    )
  })

  it('fails when the backend returns an error status', async () => {
    mswServer.use(
      http.get(`${fakeSsclUrl}/fault`, () =>
        HttpResponse.json({ fault: null })
      ),
      http.post(
        `${backendUrl}/sftp/test-file`,
        () => new HttpResponse(null, { status: 404 })
      )
    )

    await expect(runSsclSmokeTest(params)).rejects.toThrow(
      'POST /sftp/test-file returned 404'
    )
  })
})
