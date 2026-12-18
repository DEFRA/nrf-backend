import { sendQuoteResultsEmail } from './send-quote-results-email.js'
import { sendQuoteEmail } from './send-quote-email.js'
import { recordEmailNotification } from './record-email-notification.js'
import {
  quoteLevy,
  validQuotePayload
} from '../../../test-utils/fixtures/quotePayloads.js'

vi.mock('./send-quote-email.js')
vi.mock('./record-email-notification.js')

describe('sendQuoteResultsEmail', () => {
  const db = { query: vi.fn() }
  const quote = { id: 7, reference: 'NRL-000314' }
  const emailResult = { notificationId: 'notify-id' }

  beforeEach(() => {
    vi.mocked(sendQuoteEmail).mockResolvedValue(emailResult)
  })

  it('should email the levy amounts for its EDP to the quote email address', async () => {
    await sendQuoteResultsEmail({
      db,
      quote,
      quoteData: validQuotePayload,
      levy: quoteLevy
    })

    expect(sendQuoteEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        nrfQuoteReference: 'NRL-000314',
        recipientEmailAddress: validQuotePayload.email,
        housingUnits: validQuotePayload.housingUnits,
        planningType: validQuotePayload.planningType,
        edps: [
          {
            edpName: quoteLevy.edpName,
            levyGbp: {
              baseAmount: quoteLevy.provisionalAmount,
              amountInflationAdjusted: quoteLevy.inflationAdjustedAmount
            }
          }
        ],
        requestToUseLink: expect.stringContaining(
          '/request-to-use/enter-nrl-reference?nrlReference=NRL-000314'
        )
      })
    )
  })

  it('should record the send as the quote results email', async () => {
    await sendQuoteResultsEmail({
      db,
      quote,
      quoteData: validQuotePayload,
      levy: quoteLevy
    })

    expect(recordEmailNotification).toHaveBeenCalledWith({
      db,
      quoteId: 7,
      emailResult,
      emailType: 'quote_results'
    })
  })
})
