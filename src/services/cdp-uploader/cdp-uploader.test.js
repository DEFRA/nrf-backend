import { HttpResponse } from 'msw'

import { captureRequests } from '../../test-utils/msw-capture.js'
import { setConfig } from '../../test-utils/set-config.js'
import { setupMswServer } from '../../test-utils/setup-msw-server.js'

const traceId = vi.hoisted(() => 'trace-test-id')

vi.mock('@defra/hapi-tracing', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    withTraceId: (headerName, headers = {}) => ({
      ...headers,
      [headerName]: traceId
    })
  }
})

const { getCdpUploaderUrl, initiateUpload, getUploadStatus, getUploadDetails } =
  await import('./cdp-uploader.js')

const mswServer = setupMswServer()

const uploaderUrl = 'https://custom-uploader.example.com'
const traceHeader = 'x-cdp-request-id'
const uploadId = 'abc-123'
const uploadPath = `/upload/${uploadId}`
const unreachable = () => HttpResponse.error()

const stubStatus = (respond) =>
  captureRequests({
    mswServer,
    method: 'get',
    url: `${uploaderUrl}/status/${uploadId}`,
    respond
  })

describe('getCdpUploaderUrl', () => {
  const originalEnv = process.env.ENVIRONMENT

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.ENVIRONMENT
    } else {
      process.env.ENVIRONMENT = originalEnv
    }
  })

  it('should return explicit URL from config when set', () => {
    setConfig({ 'cdpUploader.url': uploaderUrl })

    expect(getCdpUploaderUrl()).toBe(uploaderUrl)
  })

  it('should derive URL from ENVIRONMENT when config is not set', () => {
    setConfig({ 'cdpUploader.url': null })
    process.env.ENVIRONMENT = 'dev'

    expect(getCdpUploaderUrl()).toBe(
      'https://cdp-uploader.dev.cdp-int.defra.cloud'
    )
  })

  it('should return localhost fallback when no config or environment', () => {
    setConfig({ 'cdpUploader.url': null })
    delete process.env.ENVIRONMENT

    expect(getCdpUploaderUrl()).toBe('http://localhost:7337')
  })
})

describe('initiateUpload', () => {
  const upload = {
    redirect: 'http://localhost:3000/done',
    s3Bucket: 'my-bucket'
  }
  const stubInitiate = (
    respond = () => HttpResponse.json({ uploadId, uploadUrl: uploadPath })
  ) =>
    captureRequests({
      mswServer,
      method: 'post',
      url: `${uploaderUrl}/initiate`,
      respond
    })

  beforeEach(() => {
    setConfig({ 'cdpUploader.url': uploaderUrl })
  })

  it('should send the upload with the trace ID, and return uploadId and the path from a full uploadUrl', async () => {
    const requests = stubInitiate(() =>
      HttpResponse.json({ uploadId, uploadUrl: `${uploaderUrl}${uploadPath}` })
    )

    const result = await initiateUpload({ ...upload, s3Path: 'uploads' })

    expect(result).toEqual({ uploadId, uploadUrl: uploadPath })
    expect(requests).toHaveLength(1)
    expect(requests[0].body).toEqual({ ...upload, s3Path: 'uploads' })
    expect(requests[0].headers.get('content-type')).toBe('application/json')
    expect(requests[0].headers.get(traceHeader)).toBe(traceId)
  })

  it('should omit s3Path from the payload when it is empty', async () => {
    const requests = stubInitiate()

    await initiateUpload({ ...upload, s3Path: '' })

    expect(requests[0].body).toEqual(upload)
  })

  it('should include maxFileSize in the payload when provided', async () => {
    const maxFileSize = 2 * 1024 * 1024
    const requests = stubInitiate()

    await initiateUpload({ ...upload, maxFileSize })

    expect(requests[0].body.maxFileSize).toBe(maxFileSize)
  })

  it('should return uploadUrl as-is when it is a relative path', async () => {
    stubInitiate()

    const result = await initiateUpload(upload)

    expect(result.uploadUrl).toBe(uploadPath)
  })

  it('should return error when the uploader cannot be reached', async () => {
    stubInitiate(unreachable)

    expect(await initiateUpload(upload)).toEqual({
      error: 'Unable to initiate upload'
    })
  })
})

describe('getUploadStatus', () => {
  beforeEach(() => {
    setConfig({ 'cdpUploader.url': uploaderUrl })
  })

  it('should send the trace ID and return uploadStatus from the response', async () => {
    const requests = stubStatus(() =>
      HttpResponse.json({ uploadStatus: 'ready' })
    )

    expect(await getUploadStatus(uploadId)).toEqual({ uploadStatus: 'ready' })
    expect(requests[0].headers.get(traceHeader)).toBe(traceId)
  })

  it('should return unknown when uploadStatus is missing', async () => {
    stubStatus(() => HttpResponse.json({}))

    expect(await getUploadStatus(uploadId)).toEqual({ uploadStatus: 'unknown' })
  })

  it('should return error status when the uploader cannot be reached', async () => {
    stubStatus(unreachable)

    expect(await getUploadStatus(uploadId)).toEqual({
      uploadStatus: 'error',
      error: 'Unable to check upload status'
    })
  })
})

describe('getUploadDetails', () => {
  beforeEach(() => {
    setConfig({ 'cdpUploader.url': uploaderUrl })
  })

  it('should send the trace ID and return the full payload from the uploader', async () => {
    const details = {
      uploadStatus: 'ready',
      form: {
        file: {
          s3Key: 'uploads/test.geojson',
          s3Bucket: 'boundaries',
          filename: 'test.geojson',
          contentType: 'application/geo+json'
        }
      }
    }
    const requests = stubStatus(() => HttpResponse.json(details))

    expect(await getUploadDetails(uploadId)).toEqual(details)
    expect(requests[0].headers.get(traceHeader)).toBe(traceId)
  })

  it.each([
    [
      'the uploader answers with an error',
      () => HttpResponse.json({}, { status: 404 }),
      404
    ],
    ['the uploader cannot be reached', unreachable, 502]
  ])(
    'should return error with the status code when %s',
    async (_, respond, statusCode) => {
      stubStatus(respond)

      expect(await getUploadDetails(uploadId)).toEqual({
        uploadStatus: 'error',
        error: 'upload_status_check_failed',
        statusCode
      })
    }
  )
})
