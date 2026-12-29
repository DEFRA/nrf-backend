import {
  commitmentCertificateEmailCommittedQuoteRow,
  commitmentCertificateEmailQuoteRow
} from '../../../test-utils/fixtures/emails.js'
import { mapQuoteRows } from '../../../services/db/quotes/quote-row-mapper.js'
import { toQuoteResponse } from './to-quote-response.js'

describe('toQuoteResponse', () => {
  it('should give the current EDPs in edps while the quote has no certificate', () => {
    const quote = mapQuoteRows([commitmentCertificateEmailQuoteRow])

    const response = toQuoteResponse(quote)

    expect(response.edps).toEqual(quote.edps)
    expect(response.commitmentCertificate).toBeNull()
    expect(response).not.toHaveProperty('edpImpacts')
  })

  it("should give only the certificate's EDPs once there is one, with each EDP's impact apart", () => {
    const quote = mapQuoteRows([commitmentCertificateEmailCommittedQuoteRow])
    const [{ edpId, impact, catchments }] = quote.edps

    const response = toQuoteResponse(quote)

    expect(response).not.toHaveProperty('edps')
    expect(response.commitmentCertificate).toEqual(quote.commitmentCertificate)
    expect(response.edpImpacts).toEqual([{ edpId, impact, catchments }])
  })
})
