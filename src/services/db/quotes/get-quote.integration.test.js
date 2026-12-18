import { dbGetQuote } from './get-quote.js'
import { setupTestServer } from '../../../test-utils/setup-test-server.js'
import {
  createQuote,
  getQuoteId,
  insertEmailNotification,
  minutesAgo
} from '../../../test-utils/quote-request-helpers.js'
import { EMAIL_TYPE_RETRIEVE_QUOTE_LINK } from '../../../common/constants/email-type.js'
import { mockNotifyClient } from '../../../test-utils/mock-notify-client.js'
import { levyEndpointHandler } from '../../../test-utils/levy-endpoint.js'
import { setupMswServer } from '../../../test-utils/setup-msw-server.js'

vi.mock('../../sns/publish-event.js')
vi.mock('../../send-email/notify-client.js')

describe('dbGetQuote with a retrieve quote email', () => {
  setupMswServer(levyEndpointHandler())

  const getServer = setupTestServer()

  beforeEach(() => {
    mockNotifyClient()
  })

  it('keeps the quote email as the headline email but lists both emails', async () => {
    const { reference } = JSON.parse((await createQuote(getServer())).payload)
    const quoteId = await getQuoteId({ server: getServer(), reference })
    // Creating the quote recorded the quote results email
    await getServer().pg.query(
      'UPDATE quote_email_notifications SET created_at = $2 WHERE quote_id = $1',
      [quoteId, minutesAgo(30)]
    )
    await insertEmailNotification({
      server: getServer(),
      quoteId,
      emailType: EMAIL_TYPE_RETRIEVE_QUOTE_LINK,
      createdAt: minutesAgo(10)
    })

    const quote = await dbGetQuote({ db: getServer().pg, reference })

    expect(quote.email.emailType).toBe('quote_results')
    expect(quote.emailNotifications.map((n) => n.emailType)).toEqual([
      'quote_results',
      'retrieve_quote_link'
    ])
  })
})
