import { sendQuoteResultsEmail } from './send-quote-results-email.js'
import { sendEmail } from '../../../services/send-email/send-email-client.js'
import { config } from '../../../config.js'
import { NOTIFY_NOTIFICATION_ID } from '../../../test-utils/fixtures/notify-statuses.js'
import { INSERT_EMAIL_NOTIFICATION } from '../../../test-utils/mock-notify-client.js'
import {
  quoteLevy,
  testQuoteId,
  testReference,
  validQuotePayload
} from '../../../test-utils/fixtures/quotePayloads.js'

// The Notify boundary is mocked rather than the neighbouring send-quote-email
// helper, so a break there (e.g. the wrong template) still fails this test.
vi.mock('../../../services/send-email/send-email-client.js')

describe('sendQuoteResultsEmail', () => {
  const quote = { id: testQuoteId, reference: testReference }

  /** @returns {{ query: import('vitest').Mock }} */
  const mockDb = () => ({ query: vi.fn().mockResolvedValue({ rows: [] }) })

  beforeEach(() => {
    vi.mocked(sendEmail).mockResolvedValue({
      notificationId: NOTIFY_NOTIFICATION_ID,
      sentDateTime: quoteLevy.calculationDate
    })
  })

  it('should email the quote for its EDP to the quote email address with the quote template', async () => {
    await sendQuoteResultsEmail({
      db: mockDb(),
      quote,
      quoteData: validQuotePayload,
      levy: quoteLevy
    })

    const [
      { recipientEmailAddress, emailReference, templateId, emailBodyVariables }
    ] = vi.mocked(sendEmail).mock.calls[0]
    expect(recipientEmailAddress).toBe(validQuotePayload.email)
    expect(emailReference).toBe(testReference)
    expect(templateId).toBe(config.get('notify').templateIds.quote)
    expect(emailBodyVariables.content).toContain(
      `Your relevant development is planned in ${quoteLevy.edpName}.`
    )
    expect(emailBodyVariables.content).toContain(
      `/request-to-use/enter-nrl-reference?nrlReference=${testReference}`
    )
  })

  it('should record the send against the quote as the quote results email', async () => {
    const db = mockDb()

    await sendQuoteResultsEmail({
      db,
      quote,
      quoteData: validQuotePayload,
      levy: quoteLevy
    })

    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining(INSERT_EMAIL_NOTIFICATION),
      [testQuoteId, NOTIFY_NOTIFICATION_ID, 'quote_results']
    )
  })
})
