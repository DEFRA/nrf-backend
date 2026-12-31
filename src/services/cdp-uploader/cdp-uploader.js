import Wreck from '@hapi/wreck'

import { withTraceId } from '@defra/hapi-tracing'
import {
  BOUNDARY_ERRORS,
  serviceBaseUrl,
  wreckErrorContext
} from '@defra/nrf-library'

import { config } from '../../config.js'
import { createLogger } from '../../common/helpers/logging/logger.js'

const getTraceHeaderName = () => config.get('tracing.header')

const logger = createLogger()

/**
 * Get the CDP Uploader base URL
 * @returns {string}
 */
export function getCdpUploaderUrl() {
  return serviceBaseUrl({
    configuredUrl: config.get('cdpUploader.url'),
    serviceName: 'cdp-uploader',
    localhostPort: 7337
  })
}

/**
 * Initiate an upload session with CDP Uploader
 * @param {object} options - Upload options
 * @param {string} options.redirect - URL to redirect to after upload
 * @param {string} options.s3Bucket - Destination S3 bucket
 * @param {string} [options.s3Path] - Optional path within the bucket
 * @param {Record<string, string>} [options.metadata] - Optional metadata
 * @param {number} [options.maxFileSize] - Maximum file size in bytes
 * @returns {Promise<{uploadId: string, uploadUrl: string} | {error: string}>}
 */
export async function initiateUpload({
  redirect,
  s3Bucket,
  s3Path,
  metadata,
  maxFileSize
}) {
  const baseUrl = getCdpUploaderUrl()
  const url = `${baseUrl}/initiate`

  logger.info(
    { event: { action: 'initiate-upload' } },
    `Initiating upload - url: ${url}, s3Bucket: ${s3Bucket}, s3Path: ${s3Path}, maxFileSize: ${maxFileSize}`
  )

  try {
    const body = { redirect, s3Bucket, metadata }
    if (s3Path) {
      body.s3Path = s3Path
    }
    if (maxFileSize != null) {
      body.maxFileSize = maxFileSize
    }

    const { payload } = await Wreck.post(url, {
      payload: JSON.stringify(body),
      headers: withTraceId(getTraceHeaderName(), {
        'Content-Type': 'application/json'
      }),
      json: true
    })

    // Extract just the path from uploadUrl (cdp-uploader may return full URL)
    const uploadUrl = payload.uploadUrl.startsWith('http')
      ? new URL(payload.uploadUrl).pathname
      : payload.uploadUrl

    return {
      uploadId: payload.uploadId,
      uploadUrl
    }
  } catch (error) {
    const { statusCode, responsePayload } = wreckErrorContext(error)
    logger.error(
      error,
      `Error initiating upload - url: ${url}, baseUrl: ${baseUrl}, s3Bucket: ${s3Bucket}, s3Path: ${s3Path}, statusCode: ${statusCode}, responsePayload: ${JSON.stringify(responsePayload)}`
    )
    return {
      error: 'Unable to initiate upload'
    }
  }
}

/**
 * Get the upload status from CDP Uploader
 * @param {string} uploadId - The upload ID to check status for
 * @returns {Promise<{uploadStatus: string, error?: string}>}
 */
export async function getUploadStatus(uploadId) {
  const baseUrl = getCdpUploaderUrl()
  const url = `${baseUrl}/status/${uploadId}`

  logger.info(
    { event: { action: 'fetch-upload-status' } },
    `Fetching upload status - url: ${url}, uploadId: ${uploadId}`
  )

  try {
    const { payload } = await Wreck.get(url, {
      json: true,
      headers: withTraceId(getTraceHeaderName())
    })

    return {
      uploadStatus: payload.uploadStatus ?? 'unknown'
    }
  } catch (error) {
    const { statusCode, responsePayload } = wreckErrorContext(error)
    logger.error(
      error,
      `Error fetching upload status - url: ${url}, baseUrl: ${baseUrl}, uploadId: ${uploadId}, statusCode: ${statusCode}, responsePayload: ${JSON.stringify(responsePayload)}`
    )
    return {
      uploadStatus: 'error',
      error: 'Unable to check upload status'
    }
  }
}

/**
 * The scanned file in an upload.
 * @typedef {object} UploadedFile
 * @property {string} [filename]
 * @property {string} s3Key
 * @property {string} [s3Bucket]
 * @property {string} [contentType]
 * @property {string} [fileStatus]
 * @property {boolean} [hasError]
 * @property {string} [errorMessage]
 */

/**
 * An upload as CDP Uploader reports it, or why it could not be fetched.
 * @typedef {object} UploadDetails
 * @property {string} uploadStatus
 * @property {{ file?: UploadedFile }} [form]
 * @property {number} [numberOfRejectedFiles]
 * @property {string} [error]
 * @property {number} [statusCode] the uploader's status when the fetch failed
 */

/**
 * Get the full upload details from CDP Uploader, including file info.
 * @param {string} uploadId - The upload ID
 * @returns {Promise<UploadDetails>}
 */
export async function getUploadDetails(uploadId) {
  const baseUrl = getCdpUploaderUrl()
  const url = `${baseUrl}/status/${uploadId}`

  logger.info(
    { event: { action: 'fetch-upload-details' } },
    `Fetching upload details - url: ${url}, uploadId: ${uploadId}`
  )

  try {
    const { payload } = await Wreck.get(url, {
      json: true,
      headers: withTraceId(getTraceHeaderName())
    })

    return payload
  } catch (error) {
    const { statusCode, responsePayload } = wreckErrorContext(error)
    logger.error(
      error,
      `Error fetching upload details - url: ${url}, uploadId: ${uploadId}, statusCode: ${statusCode}, responsePayload: ${JSON.stringify(responsePayload)}`
    )
    return {
      uploadStatus: 'error',
      error: BOUNDARY_ERRORS.UPLOAD.UPLOAD_STATUS_CHECK_FAILED,
      statusCode
    }
  }
}
