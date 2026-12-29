import { statusCodes } from '../common/constants/status-codes.js'
import { setupTestServer } from '../test-utils/setup-test-server.js'
import { buildZip } from '../test-utils/build-zip.js'
import * as cdpUploaderService from '../services/cdp-uploader/cdp-uploader.js'
import * as s3Client from '../services/s3/s3-client.js'

vi.mock('../services/impact-assessor/impact-assessor.js')

const { checkBoundary, checkBoundaryGeometry } =
  await import('../services/impact-assessor/impact-assessor.js')

const CDP_UPLOADER_URL = 'http://localhost:7338'
const POLL_INTERVAL_MS = 100
const POLL_TIMEOUT_MS = 15_000

/**
 * Upload a file to CDP Uploader and wait until it is ready.
 * Returns the uploadId once the status is 'ready'.
 */
async function uploadFileAndWaitUntilReady(server, fileBuffer, filename) {
  const initiateRes = await server.inject({
    method: 'POST',
    url: '/upload/initiate',
    payload: {
      redirect: '/quote/upload-received'
    }
  })

  expect(initiateRes.statusCode).toBe(200)
  const { uploadId, uploadUrl } = JSON.parse(initiateRes.payload)

  // Upload the file directly to the CDP Uploader test container
  const form = new FormData()
  const blob = new globalThis.Blob([fileBuffer], { type: 'application/json' })
  form.append('file', blob, filename)

  await fetch(`${CDP_UPLOADER_URL}${uploadUrl}`, {
    method: 'POST',
    body: form,
    redirect: 'manual'
  })

  // Poll until status is 'ready'
  const deadline = Date.now() + POLL_TIMEOUT_MS
  while (Date.now() < deadline) {
    const statusRes = await server.inject({
      method: 'GET',
      url: `/upload/${uploadId}/status`
    })
    const { uploadStatus } = JSON.parse(statusRes.payload)
    if (uploadStatus === 'ready') {
      return uploadId
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
  }

  throw new Error(
    `Upload ${uploadId} did not become ready within ${POLL_TIMEOUT_MS}ms`
  )
}

describe('Boundary routes', () => {
  const getServer = setupTestServer()

  describe('POST /boundary/check/{uploadId}', () => {
    it('should return geojson on success', async () => {
      const mockGeojson = {
        type: 'FeatureCollection',
        features: []
      }

      vi.mocked(checkBoundary).mockResolvedValue({ geojson: mockGeojson })

      const testGeojson = JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-1.5, 52.0] },
            properties: {}
          }
        ]
      })

      const uploadId = await uploadFileAndWaitUntilReady(
        getServer(),
        Buffer.from(testGeojson),
        'test-boundary.geojson'
      )

      const response = await getServer().inject({
        method: 'POST',
        url: `/boundary/check/${uploadId}`
      })

      expect(response.statusCode).toBe(200)
      const body = JSON.parse(response.payload)
      expect(body.type).toBe('FeatureCollection')
      expect(body.boundaryFilename).toBe('test-boundary.geojson')

      expect(checkBoundary).toHaveBeenCalledWith(
        expect.any(Buffer),
        expect.stringContaining('test-boundary.geojson'),
        expect.any(String),
        { boundaryFilename: null }
      )
    }, 30_000)

    it('should return 404 when upload details have error', async () => {
      const nonExistentUploadId = 'f6b667d8-998f-4f55-8a20-204c0c289147'

      const response = await getServer().inject({
        method: 'POST',
        url: `/boundary/check/${nonExistentUploadId}`
      })

      expect(response.statusCode).toBe(404)
    })

    it('should return 400 when upload is not ready', async () => {
      // Initiate upload but don't upload a file, so status stays 'initiated'
      const initiateRes = await getServer().inject({
        method: 'POST',
        url: '/upload/initiate',
        payload: {
          redirect: '/quote/upload-received'
        }
      })

      const { uploadId } = JSON.parse(initiateRes.payload)

      const response = await getServer().inject({
        method: 'POST',
        url: `/boundary/check/${uploadId}`
      })

      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('upload_not_ready')
    })

    it('should return error from impact assessor', async () => {
      vi.mocked(checkBoundary).mockResolvedValue({
        error: 'unsupported_file_type',
        statusCode: statusCodes.badRequest
      })

      const uploadId = await uploadFileAndWaitUntilReady(
        getServer(),
        Buffer.from('not valid geometry'),
        'bad-file.txt'
      )

      const response = await getServer().inject({
        method: 'POST',
        url: `/boundary/check/${uploadId}`
      })

      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('unsupported_file_type')
    }, 30_000)

    it('should return 413 when the impact assessor reports the file is too large', async () => {
      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/large.geojson',
            s3Bucket: 'boundaries',
            filename: 'large.geojson',
            contentType: 'application/json'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: Buffer.from('large content'),
        filename: 'large.geojson',
        contentType: 'application/json'
      })
      vi.mocked(checkBoundary).mockResolvedValue({
        error: 'file_size_too_large',
        statusCode: 413
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(413)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('file_size_too_large')

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('should include boundary geometries in error response when available', async () => {
      const mockWgs84Geometry = {
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: { type: 'Polygon' } }]
      }
      const mockOriginalGeometry = {
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: { type: 'Polygon' } }]
      }

      const mockMetadata = { bounds: {}, centre: [1, 52] }
      vi.mocked(checkBoundary).mockResolvedValue({
        error: 'Invalid geometry',
        statusCode: statusCodes.badRequest,
        boundaryGeometryOriginal: mockOriginalGeometry,
        boundaryGeometryWgs84: mockWgs84Geometry,
        boundaryMetadata: mockMetadata
      })

      const uploadId = await uploadFileAndWaitUntilReady(
        getServer(),
        Buffer.from('test content'),
        'test.geojson'
      )

      const response = await getServer().inject({
        method: 'POST',
        url: `/boundary/check/${uploadId}`
      })

      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('Invalid geometry')
      expect(body.boundaryGeometryOriginal).toEqual(mockOriginalGeometry)
      expect(body.boundaryGeometryWgs84).toEqual(mockWgs84Geometry)
      expect(body.boundaryMetadata).toEqual(mockMetadata)
    }, 30_000)

    it('should default to 502 when impact assessor returns error without status code', async () => {
      vi.mocked(checkBoundary).mockResolvedValue({
        error: 'Service unavailable'
      })

      const uploadId = await uploadFileAndWaitUntilReady(
        getServer(),
        Buffer.from('test content'),
        'test.geojson'
      )

      const response = await getServer().inject({
        method: 'POST',
        url: `/boundary/check/${uploadId}`
      })

      expect(response.statusCode).toBe(502)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('Service unavailable')
    }, 30_000)

    it('should return 404 when no file info in upload details', async () => {
      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {}
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(404)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('upload_file_missing')

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
    })

    describe('when the uploader rejects the file', () => {
      afterEach(() => {
        vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      })

      it.each([
        {
          reason: 'size',
          errorMessage: 'The selected file must be smaller than 2.1 MB',
          expectedStatus: statusCodes.payloadTooLarge,
          expectedError: 'file_size_too_large'
        },
        {
          reason: 'virus',
          errorMessage: 'The selected file contains a virus',
          expectedStatus: statusCodes.badRequest,
          expectedError: 'file_contains_virus'
        },
        {
          reason: 'empty',
          errorMessage: 'The selected file is empty',
          expectedStatus: statusCodes.badRequest,
          expectedError: 'upload_file_missing'
        },
        {
          reason: 'another reason',
          errorMessage: 'The selected file must be a PNG',
          expectedStatus: statusCodes.badRequest,
          expectedError: 'file_rejected_by_uploader'
        }
      ])(
        'classifies a $reason rejection to $expectedError',
        async ({ errorMessage, expectedStatus, expectedError }) => {
          vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
            uploadStatus: 'ready',
            numberOfRejectedFiles: 1,
            form: {
              file: {
                fileStatus: 'rejected',
                hasError: true,
                errorMessage
              }
            }
          })

          const response = await getServer().inject({
            method: 'POST',
            url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
          })

          expect(response.statusCode).toBe(expectedStatus)
          const body = JSON.parse(response.payload)
          expect(body.error).toBe(expectedError)
        }
      )
    })

    it('should return fallback error when file is rejected with no error message', async () => {
      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        numberOfRejectedFiles: 1,
        form: {
          file: {
            fileStatus: 'rejected',
            hasError: true
          }
        }
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('file_rejected_by_uploader')

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
    })

    it('should return 502 when S3 download fails', async () => {
      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/test.geojson',
            s3Bucket: 'boundaries',
            filename: 'test.geojson',
            contentType: 'application/geo+json'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockRejectedValue(
        new Error('S3 error')
      )

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(502)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('s3_download_failed')

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('should fall back to config bucket when s3Bucket is not in upload details', async () => {
      const mockGeojson = { type: 'FeatureCollection', features: [] }
      vi.mocked(checkBoundary).mockResolvedValue({ geojson: mockGeojson })

      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/test.geojson',
            filename: 'test.geojson',
            contentType: 'application/geo+json'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: Buffer.from('{}'),
        contentType: 'application/geo+json',
        filename: 'test.geojson'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(200)
      expect(s3Client.downloadFromS3).toHaveBeenCalledWith(
        'boundaries',
        'uploads/test.geojson'
      )

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('should reject a zip with too many entries before calling impact assessor', async () => {
      const entries = []
      for (let i = 0; i < 15; i++) {
        entries.push({ name: `file${i}.txt`, content: 'x' })
      }
      const zipBuffer = await buildZip(entries)

      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/many.zip',
            s3Bucket: 'boundaries',
            filename: 'many.zip',
            contentType: 'application/zip'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: zipBuffer,
        filename: 'many.zip',
        contentType: 'application/zip'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('zip_too_many_files')
      expect(checkBoundary).not.toHaveBeenCalled()

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('should reject a zip bomb (suspicious compression ratio)', async () => {
      const zeros = Buffer.alloc(2 * 1024 * 1024, 0)
      const zipBuffer = await buildZip([{ name: 'bomb.bin', content: zeros }])

      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/bomb.zip',
            s3Bucket: 'boundaries',
            filename: 'bomb.zip',
            contentType: 'application/zip'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: zipBuffer,
        filename: 'bomb.zip',
        contentType: 'application/zip'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('zip_entry_too_large')
      expect(checkBoundary).not.toHaveBeenCalled()

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('should reject a zip missing shapefile companion files', async () => {
      const zipBuffer = await buildZip([
        { name: 'boundary.shp', content: 'shp' },
        { name: 'boundary.shx', content: 'shx' }
        // missing .dbf and .prj
      ])

      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/incomplete.zip',
            s3Bucket: 'boundaries',
            filename: 'incomplete.zip',
            contentType: 'application/zip'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: zipBuffer,
        filename: 'incomplete.zip',
        contentType: 'application/zip'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('zip_missing_shapefile_parts')
      expect(checkBoundary).not.toHaveBeenCalled()

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('should pass a clean zip through to the impact assessor', async () => {
      const zipBuffer = await buildZip([
        { name: 'boundary.shp', content: 'shp' },
        { name: 'boundary.shx', content: 'shx' },
        { name: 'boundary.dbf', content: 'dbf' },
        { name: 'boundary.prj', content: 'GEOGCS["WGS 84"]' }
      ])
      vi.mocked(checkBoundary).mockResolvedValue({
        geojson: { type: 'FeatureCollection', features: [] }
      })

      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/clean.zip',
            s3Bucket: 'boundaries',
            filename: 'clean.zip',
            contentType: 'application/zip'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: zipBuffer,
        filename: 'clean.zip',
        contentType: 'application/zip'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(200)
      expect(checkBoundary).toHaveBeenCalledWith(
        expect.any(Buffer),
        'clean.zip',
        'application/zip',
        { boundaryFilename: 'boundary.shp' }
      )
      const body = JSON.parse(response.payload)
      expect(body.boundaryFilename).toBe('boundary.shp')

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('picks the lexicographically first .shp from a multi-shapefile zip', async () => {
      const zipBuffer = await buildZip([
        // Added in reverse alphabetical order to prove the sort drives
        // selection, not zip-entry order.
        { name: 'zebra.shp', content: 'shp' },
        { name: 'zebra.shx', content: 'shx' },
        { name: 'zebra.dbf', content: 'dbf' },
        { name: 'zebra.prj', content: 'GEOGCS["WGS 84"]' },
        { name: 'alpha.shp', content: 'shp' },
        { name: 'alpha.shx', content: 'shx' },
        { name: 'alpha.dbf', content: 'dbf' },
        { name: 'alpha.prj', content: 'GEOGCS["WGS 84"]' }
      ])
      vi.mocked(checkBoundary).mockResolvedValue({
        geojson: { type: 'FeatureCollection', features: [] }
      })

      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/multi.zip',
            s3Bucket: 'boundaries',
            filename: 'multi.zip',
            contentType: 'application/zip'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: zipBuffer,
        filename: 'multi.zip',
        contentType: 'application/zip'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(200)
      const body = JSON.parse(response.payload)
      expect(body.boundaryFilename).toBe('alpha.shp')
      expect(checkBoundary).toHaveBeenCalled()

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('rejects an upload whose metadata has no filename', async () => {
      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/3f2a9d41-8c7b-4f2e-9a1d-6b0c5d8e7f21',
            s3Bucket: 'boundaries'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: Buffer.from('{}'),
        contentType: 'application/geo+json',
        filename: '3f2a9d41-8c7b-4f2e-9a1d-6b0c5d8e7f21'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('filename_missing')
      expect(s3Client.downloadFromS3).not.toHaveBeenCalled()
      expect(checkBoundary).not.toHaveBeenCalled()

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('should fall back to S3 metadata for contentType', async () => {
      const mockGeojson = { type: 'FeatureCollection', features: [] }
      vi.mocked(checkBoundary).mockResolvedValue({ geojson: mockGeojson })

      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/test.geojson',
            s3Bucket: 'boundaries',
            filename: 'test.geojson'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: Buffer.from('{}'),
        contentType: 'application/geo+json',
        filename: 'test.geojson'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(200)
      expect(checkBoundary).toHaveBeenCalledWith(
        expect.any(Buffer),
        'test.geojson',
        'application/geo+json',
        { boundaryFilename: null }
      )

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('rejects a standalone upload whose filename contains unsafe characters', async () => {
      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/hostile.geojson',
            s3Bucket: 'boundaries',
            filename: '<script>alert(1)</script>.geojson',
            contentType: 'application/geo+json'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: Buffer.from('{}'),
        filename: '<script>alert(1)</script>.geojson',
        contentType: 'application/geo+json'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('unsafe_filename')
      expect(checkBoundary).not.toHaveBeenCalled()

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })

    it('rejects a zip upload whose inner .shp name contains unsafe characters', async () => {
      const stem = '<script>alert(1)</script>'
      const zipBuffer = await buildZip([
        { name: `${stem}.shp`, content: 'shp' },
        { name: `${stem}.shx`, content: 'shx' },
        { name: `${stem}.dbf`, content: 'dbf' },
        { name: `${stem}.prj`, content: 'GEOGCS["WGS 84"]' }
      ])

      vi.spyOn(cdpUploaderService, 'getUploadDetails').mockResolvedValue({
        uploadStatus: 'ready',
        form: {
          file: {
            s3Key: 'uploads/hostile.zip',
            s3Bucket: 'boundaries',
            filename: 'boundary.zip',
            contentType: 'application/zip'
          }
        }
      })
      vi.spyOn(s3Client, 'downloadFromS3').mockResolvedValue({
        body: zipBuffer,
        filename: 'boundary.zip',
        contentType: 'application/zip'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check/f6b667d8-998f-4f55-8a20-204c0c289147'
      })

      expect(response.statusCode).toBe(400)
      const body = JSON.parse(response.payload)
      expect(body.error).toBe('unsafe_filename')
      expect(checkBoundary).not.toHaveBeenCalled()

      vi.mocked(cdpUploaderService.getUploadDetails).mockRestore()
      vi.mocked(s3Client.downloadFromS3).mockRestore()
    })
  })

  describe('POST /boundary/check', () => {
    const validGeometry = {
      type: 'Polygon',
      coordinates: [
        [
          [-1.5, 52.0],
          [-1.4, 52.0],
          [-1.4, 52.1],
          [-1.5, 52.0]
        ]
      ]
    }

    it('should forward the geometry to the impact assessor and return geojson', async () => {
      const mockGeojson = {
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] },
        intersectingEdps: []
      }

      vi.mocked(checkBoundaryGeometry).mockResolvedValue({
        geojson: mockGeojson
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check',
        payload: { geometry: validGeometry }
      })

      expect(response.statusCode).toBe(200)
      expect(JSON.parse(response.payload)).toEqual(mockGeojson)
      expect(checkBoundaryGeometry).toHaveBeenCalledWith(validGeometry)
    })

    it('should return the impact assessor error and status code on failure', async () => {
      vi.mocked(checkBoundaryGeometry).mockResolvedValue({
        error: 'Invalid geometry',
        statusCode: statusCodes.badRequest,
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] }
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check',
        payload: { geometry: validGeometry }
      })

      expect(response.statusCode).toBe(400)
      expect(JSON.parse(response.payload)).toEqual({
        error: 'Invalid geometry',
        boundaryGeometryOriginal: { type: 'Polygon', coordinates: [] },
        boundaryGeometryWgs84: { type: 'Polygon', coordinates: [] }
      })
    })

    it('should default to 502 when impact assessor returns no status code', async () => {
      vi.mocked(checkBoundaryGeometry).mockResolvedValue({
        error: 'Unable to contact impact assessor service'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check',
        payload: { geometry: validGeometry }
      })

      expect(response.statusCode).toBe(502)
    })

    it.each([
      [
        "a Feature whose geometry type isn't a geometry",
        { type: 'Feature', geometry: { type: 'Feature' } }
      ],
      [
        'a Feature whose geometry has no type',
        { type: 'Feature', geometry: {} }
      ],
      [
        "a FeatureCollection with a Feature whose geometry type isn't a geometry",
        {
          type: 'FeatureCollection',
          features: [{ type: 'Feature', geometry: { type: 'Feature' } }]
        }
      ],
      [
        'a FeatureCollection with a Feature whose geometry has no type',
        {
          type: 'FeatureCollection',
          features: [{ type: 'Feature', geometry: {} }]
        }
      ],
      [
        'a FeatureCollection with an item that is not a Feature',
        { type: 'FeatureCollection', features: [validGeometry] }
      ]
    ])('should reject %s', async (_, geometry) => {
      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check',
        payload: { geometry }
      })

      expect(response.statusCode).toBe(400)
      expect(checkBoundaryGeometry).not.toHaveBeenCalled()
    })

    it('should accept a FeatureCollection of Features', async () => {
      vi.mocked(checkBoundaryGeometry).mockResolvedValue({ geojson: {} })
      const geometry = {
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: validGeometry }]
      }

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check',
        payload: { geometry }
      })

      expect(response.statusCode).toBe(200)
      expect(checkBoundaryGeometry).toHaveBeenCalledWith(geometry)
    })

    it('should reject a request with no geometry', async () => {
      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check',
        payload: {}
      })

      expect(response.statusCode).toBe(400)
      expect(checkBoundaryGeometry).not.toHaveBeenCalled()
    })

    it('should default to 502 when the impact assessor returns an unexpected response with no status code', async () => {
      vi.mocked(checkBoundaryGeometry).mockResolvedValue({
        error: 'Received an unexpected response from the boundary check service'
      })

      const response = await getServer().inject({
        method: 'POST',
        url: '/boundary/check',
        payload: { geometry: validGeometry }
      })

      expect(response.statusCode).toBe(502)
      const body = JSON.parse(response.payload)
      expect(body.error).toBeDefined()
    })
  })
})
