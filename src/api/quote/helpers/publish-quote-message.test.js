import { describe, it, expect, vi } from 'vitest'
import { publishQuoteMessage } from './publish-quote-message.js'
import { publishEvent } from '../../../services/sns/publish-event.js'

vi.mock('../../../services/sns/publish-event.js')

const logger = { info: vi.fn(), error: vi.fn() }
const quoteData = {
  reference: 'NRL-123456',
  boundaryGeojson: { type: 'Polygon', coordinates: [] },
  housingUnits: 10,
  impactRequestedAt: new Date('2026-12-18T11:55:00.123Z')
}

describe('publishQuoteMessage', () => {
  it('publishes an event with the quote data and trace id', () => {
    publishQuoteMessage({ quoteData, logger, traceId: 'trace-abc-123' })

    expect(publishEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        topicArn: expect.any(String),
        data: expect.objectContaining({
          reference: quoteData.reference,
          impactRequestedAt: '2026-12-18T11:55:00.123Z',
          traceId: 'trace-abc-123'
        })
      }),
      logger
    )
  })

  it('publishes an event without traceId when not provided', () => {
    publishQuoteMessage({ quoteData, logger })

    expect(publishEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        topicArn: expect.any(String),
        data: expect.objectContaining({
          reference: quoteData.reference,
          traceId: undefined
        })
      }),
      logger
    )
  })
})
