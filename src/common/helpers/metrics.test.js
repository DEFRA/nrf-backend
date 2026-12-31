import { StorageResolution, Unit } from 'aws-embedded-metrics'

import { metricsCounter } from './metrics.js'
import { config } from '../../config.js'
import {
  mockFlush,
  mockPutMetric
} from '../../test-utils/mock-aws-embedded-metrics.js'
import { enableMetrics } from '../../test-utils/enable-metrics.js'
import { mockLogger } from '../../test-utils/mock-logger.js'

vi.mock(import('aws-embedded-metrics'), async (importOriginal) =>
  (
    await import('../../test-utils/mock-aws-embedded-metrics.js')
  ).mockAwsEmbeddedMetrics(importOriginal)
)

vi.mock('./logging/logger.js', async () =>
  (await import('../../test-utils/mock-logger.js')).mockLoggerModule()
)

const metricName = 'someMetricName'

describe('metricsCounter', () => {
  describe('when metrics are disabled', () => {
    it('should send nothing', async () => {
      config.set('isMetricsEnabled', false)

      await metricsCounter(metricName)

      expect(mockPutMetric).not.toHaveBeenCalled()
      expect(mockFlush).not.toHaveBeenCalled()
    })
  })

  describe('when metrics are enabled', () => {
    enableMetrics()

    it('should send a count of one', async () => {
      await metricsCounter(metricName)

      expect(mockPutMetric).toHaveBeenCalledWith(
        metricName,
        1,
        Unit.Count,
        StorageResolution.Standard
      )
      expect(mockFlush).toHaveBeenCalledOnce()
    })

    it('should log a failed flush instead of throwing', async () => {
      const error = new Error('flush failed')
      mockFlush.mockRejectedValue(error)

      await expect(metricsCounter(metricName)).resolves.toBeUndefined()

      expect(mockLogger.error).toHaveBeenCalledWith(error, 'flush failed')
    })
  })
})
