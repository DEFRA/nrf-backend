import { getCdpUploaderUrl } from '../../services/cdp-uploader/cdp-uploader.js'

async function checkCdpUploaderHealth(logger) {
  const baseUrl = getCdpUploaderUrl()
  const url = `${baseUrl}/health`

  try {
    const response = await fetch(url)
    if (response.ok) {
      logger.info(
        { event: { action: 'cdp-uploader-health-check' } },
        `CDP Uploader health check passed - url: ${url}`
      )
    } else {
      const message = `CDP Uploader health check failed - url: ${url}, status: ${response.status}`
      logger.warn(
        { event: { action: 'cdp-uploader-health-check', outcome: 'failure' } },
        message
      )
    }
  } catch (error) {
    logger.error(error, `CDP Uploader health check error - url: ${url}`)
  }
}

export { checkCdpUploaderHealth }
