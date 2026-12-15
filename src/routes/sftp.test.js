import { createLogger } from '../common/helpers/logging/logger.js'
import { config } from '../config.js'
import { resetSsclClient } from '../services/sftp/get-sscl-client.js'
import { setupTestServer } from '../test-utils/setup-test-server.js'
import { generatePgpTestKeys } from '../test-utils/pgp-test-keys.js'
import {
  fakeSsclStartupReplyFilename,
  fakeSsclStartupReplyText,
  ssclTestCustomerText
} from '../test-utils/fixtures/sscl.js'
import {
  dropStartupReplyInSftpTestFolder,
  receivePushedFromSftpTestFolder
} from '../test-utils/sscl-route-test-helpers.js'
import {
  clearSftpTestFolders,
  loadSftpRouteTestConfig,
  namesInSftpTestFolder,
  sftpRouteTestFolders as folders,
  sftpRouteTestTimeoutMs,
  sftpTestFileRequest,
  sftpTestPullRequest,
  sftpTestHookTimeoutMs,
  sftpTestUsers
} from '../test-utils/sftp-test-server.js'

const invoiceFileType = 'NRLINV'
const oneMbPlusOneByte = 1024 * 1024 + 1

describe('POST /sftp/test-file', { timeout: sftpRouteTestTimeoutMs }, () => {
  const original = config.get('sscl')
  let keys

  beforeAll(async () => {
    keys = await generatePgpTestKeys()
    loadSftpRouteTestConfig({ keys, folders })
  })

  afterAll(() => {
    config.load({ sscl: original })
    resetSsclClient()
  })

  beforeEach(async () => {
    await clearSftpTestFolders({ folders })
  }, sftpTestHookTimeoutMs)

  const getServer = setupTestServer()

  it('logs a connection as the push user to push, then as the pull user to pull', async () => {
    const info = vi.spyOn(createLogger(), 'info')

    const response = await getServer().inject(sftpTestFileRequest())

    expect(response.statusCode).toBe(200)
    const connectedAs = info.mock.calls
      .filter(([, message]) => message.startsWith('SFTP connected to '))
      .map(([context]) => context.sftp.username)
    expect(connectedAs.at(0)).toBe(sftpTestUsers.push)
    expect(connectedAs.at(-1)).toBe(sftpTestUsers.pull)
    expect(new Set(connectedAs)).toEqual(
      new Set([sftpTestUsers.push, sftpTestUsers.pull])
    )
  })

  it('pushes a test file SSCL accepts, lists it and pulls the reply waiting for NRF', async () => {
    await dropStartupReplyInSftpTestFolder({ keys, folders })

    const response = await getServer().inject(sftpTestFileRequest())

    expect(response.statusCode).toBe(200)
    const body = JSON.parse(response.payload)
    expect(body).toEqual({
      ok: true,
      pushed: {
        ok: true,
        filename: expect.stringMatching(/^rainv_NRLINV_\d{14}\.dat\.pgp$/)
      },
      pushFolder: { ok: true, files: expect.any(Array) },
      pulled: {
        ok: true,
        files: [
          expect.objectContaining({
            filename: fakeSsclStartupReplyFilename,
            status: 'received'
          })
        ],
        notProcessed: 0
      }
    })
    expect(body.pushFolder.files.map((file) => file.name)).toContain(
      body.pushed.filename
    )
    expect(await namesInSftpTestFolder({ direction: 'pull', folders })).toEqual(
      []
    )

    const receipt = await receivePushedFromSftpTestFolder({
      keys,
      folders,
      filename: body.pushed.filename
    })
    expect(receipt.problems).toEqual([])
  })

  it('refuses a wrong service API key', async () => {
    const response = await getServer().inject(
      sftpTestFileRequest({ headers: { 'x-api-key': 'wrong' } })
    )

    expect(response.statusCode).toBe(401)
  })

  it('refuses a request with no service API key', async () => {
    const response = await getServer().injectWithoutApiKey(
      sftpTestFileRequest()
    )

    expect(response.statusCode).toBe(401)
  })

  it('pushes an uploaded customer file under the customer file name', async () => {
    const response = await getServer().inject(
      sftpTestFileRequest({
        payload: {
          fileType: 'NRLCUST',
          content: Buffer.from(ssclTestCustomerText).toString('base64')
        }
      })
    )

    expect(response.statusCode).toBe(200)
    const { pushed } = JSON.parse(response.payload)
    expect(pushed.filename).toMatch(/^rainv_NRLCUST_\d{14}\.dat\.pgp$/)
    const receipt = await receivePushedFromSftpTestFolder({
      keys,
      folders,
      filename: pushed.filename
    })
    expect(receipt.problems).toEqual([])
    expect(receipt.contents.toString()).toBe(ssclTestCustomerText)
  })

  it.each([
    ['no content', {}],
    ['empty content', { content: '' }]
  ])(
    'pushes a dummy invoice file when given a file type and %s',
    async (_, body) => {
      const response = await getServer().inject(
        sftpTestFileRequest({ payload: { fileType: invoiceFileType, ...body } })
      )

      const { pushed } = JSON.parse(response.payload)
      const receipt = await receivePushedFromSftpTestFolder({
        keys,
        folders,
        filename: pushed.filename
      })
      expect(receipt.contents.toString()).toMatch(
        /^NRF to SSCL dummy invoice test file\n/
      )
    }
  )

  it('returns the content of each file received', async () => {
    await dropStartupReplyInSftpTestFolder({ keys, folders })

    const response = await getServer().inject(sftpTestFileRequest())

    expect(JSON.parse(response.payload).pulled.files).toEqual([
      expect.objectContaining({
        filename: fakeSsclStartupReplyFilename,
        status: 'received',
        content: fakeSsclStartupReplyText,
        contentTruncated: false
      })
    ])
  })

  it('refuses content just over 1 MB as not valid', async () => {
    const response = await getServer().inject(
      sftpTestFileRequest({
        payload: {
          fileType: invoiceFileType,
          content: Buffer.alloc(oneMbPlusOneByte).toString('base64')
        }
      })
    )

    expect(response.statusCode).toBe(400)
  })

  it('refuses a body far over the size limit as too large', async () => {
    const response = await getServer().inject(
      sftpTestFileRequest({
        payload: {
          fileType: invoiceFileType,
          content: Buffer.alloc(2 * oneMbPlusOneByte).toString('base64')
        }
      })
    )

    expect(response.statusCode).toBe(413)
  })

  it.each([
    ['an empty', {}],
    ['a', { filename: '../../etc/passwd' }],
    ['an unknown file type in the', { fileType: 'NRLPAY' }],
    [
      'content that is not base64 in the',
      { fileType: invoiceFileType, content: '<not base64>' }
    ]
  ])('refuses a request with %s JSON body', async (_case, payload) => {
    const response = await getServer().inject(sftpTestFileRequest({ payload }))

    expect(response.statusCode).toBe(400)
  })

  describe('with a push folder that does not exist', () => {
    beforeAll(() => {
      loadSftpRouteTestConfig({
        keys,
        folders: { push: '/Interfaces/DEF/Missing/NRLIn', pull: folders.pull }
      })
    })

    afterAll(() => {
      loadSftpRouteTestConfig({ keys, folders })
    })

    it('reports a failed step as ok false with no detail of the error', async () => {
      const response = await getServer().inject(sftpTestFileRequest())

      expect(response.statusCode).toBe(200)
      const body = JSON.parse(response.payload)
      expect(body).toMatchObject({
        ok: false,
        pushed: { ok: false },
        pushFolder: { ok: false }
      })
      expect(Object.keys(body.pushed)).toEqual(['ok'])
      expect(response.payload).not.toMatch(/Missing|No such file|Error/i)
    })
  })

  describe('with no SFTP host', () => {
    beforeAll(() => {
      config.set('sscl.sftp.host', '')
      resetSsclClient()
    })

    afterAll(() => {
      loadSftpRouteTestConfig({ keys, folders })
    })

    it('fails with a plain 500 that does not name the missing setting', async () => {
      const response = await getServer().inject(sftpTestFileRequest())

      expect(response.statusCode).toBe(500)
      expect(response.payload).not.toMatch(/sscl|host/i)
    })
  })
})

describe('POST /sftp/test-file when switched off', () => {
  const getServer = setupTestServer()

  it('is not found', async () => {
    const response = await getServer().inject(sftpTestFileRequest())

    expect(response.statusCode).toBe(404)
  })
})

describe('POST /sftp/test-pull', { timeout: sftpRouteTestTimeoutMs }, () => {
  const original = config.get('sscl')
  let keys

  beforeAll(async () => {
    keys = await generatePgpTestKeys()
    loadSftpRouteTestConfig({ keys, folders })
  })

  afterAll(() => {
    config.load({ sscl: original })
    resetSsclClient()
  })

  beforeEach(async () => {
    await clearSftpTestFolders({ folders })
  }, sftpTestHookTimeoutMs)

  const getServer = setupTestServer()

  it('pulls the reply waiting for NRF, with its content, and pushes nothing', async () => {
    await dropStartupReplyInSftpTestFolder({ keys, folders })

    const response = await getServer().inject(sftpTestPullRequest())

    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.payload)).toEqual({
      ok: true,
      pulled: {
        ok: true,
        files: [
          expect.objectContaining({
            filename: fakeSsclStartupReplyFilename,
            status: 'received',
            content: fakeSsclStartupReplyText,
            contentTruncated: false
          })
        ],
        notProcessed: 0
      }
    })
    expect(await namesInSftpTestFolder({ direction: 'pull', folders })).toEqual(
      []
    )
    expect(await namesInSftpTestFolder({ direction: 'push', folders })).toEqual(
      []
    )
  })

  it('only connects as the pull user', async () => {
    const info = vi.spyOn(createLogger(), 'info')

    await getServer().inject(sftpTestPullRequest())

    const connectedAs = info.mock.calls
      .filter(([, message]) => message.startsWith('SFTP connected to '))
      .map(([context]) => context.sftp.username)
    expect(new Set(connectedAs)).toEqual(new Set([sftpTestUsers.pull]))
  })

  it('refuses a wrong service API key', async () => {
    const response = await getServer().inject(
      sftpTestPullRequest({ headers: { 'x-api-key': 'wrong' } })
    )

    expect(response.statusCode).toBe(401)
  })

  it('refuses a request with a body', async () => {
    const response = await getServer().inject(
      sftpTestPullRequest({ payload: { fileType: invoiceFileType } })
    )

    expect(response.statusCode).toBe(400)
  })
})

describe('POST /sftp/test-pull when switched off', () => {
  const getServer = setupTestServer()

  it('is not found', async () => {
    const response = await getServer().inject(sftpTestPullRequest())

    expect(response.statusCode).toBe(404)
  })
})
