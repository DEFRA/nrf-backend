import { dbGetQuoteById } from './get-quote-by-id.js'
import { buildQuoteEmailContent } from '../../../api/quote/helpers/build-quote-email-content.js'
import { setupTestServer } from '../../../test-utils/setup-test-server.js'
import { mockNotifyClient } from '../../../test-utils/mock-notify-client.js'
import { quoteLevy } from '../../../test-utils/fixtures/quotePayloads.js'
import { validQuoteEmailInput } from '../../../test-utils/fixtures/emails.js'
import {
  createQuote,
  getQuoteId
} from '../../../test-utils/quote-request-helpers.js'
import { levyEndpointHandler } from '../../../test-utils/levy-endpoint.js'
import { setupImpactAssessorMswServer } from '../../../test-utils/impact-assessor-handlers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../send-email/notify-client.js')
vi.mock('../../sns/publish-event.js')

describe('dbGetQuoteById with a levy under £50', () => {
  setupImpactAssessorMswServer(
    levyEndpointHandler({
      levy: {
        ...quoteLevy,
        provisionalAmount: 49.99,
        inflationAdjustedAmount: 0
      }
    })
  )

  const getServer = setupTestServer()

  beforeEach(() => {
    mockNotifyClient()
  })

  it('loads the levy a retried quote email shows: the provisional amount and a £0 inflation-adjusted amount', async () => {
    const { reference } = JSON.parse((await createQuote(getServer())).payload)
    const id = await getQuoteId({ server: getServer(), reference })

    const quote = await dbGetQuoteById({ db: getServer().pg, id })
    const { content } = buildQuoteEmailContent({
      ...validQuoteEmailInput,
      edps: quote.edps
    })

    expect(content).toContain(
      '### Provisional nature restoration levy amount: £49.99 (plus VAT)'
    )
    expect(content).toContain(
      '### Inflation-adjusted nature restoration levy amount: £0 (plus VAT)'
    )
  })
})
