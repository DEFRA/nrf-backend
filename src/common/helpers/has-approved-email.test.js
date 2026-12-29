import {
  approvedEmailAddress,
  approvedEmailPatterns,
  customerEmailAddress
} from '../../test-utils/fixtures/quoteDelete.js'
import { hasApprovedEmail } from './has-approved-email.js'

describe('hasApprovedEmail', () => {
  it.each([
    { original: approvedEmailAddress, certificate: null },
    { original: approvedEmailAddress, certificate: customerEmailAddress },
    { original: customerEmailAddress, certificate: approvedEmailAddress }
  ])(
    'is true with original email $original and certificate email $certificate',
    ({ original, certificate }) => {
      const quote = {
        email: { address: original },
        user: certificate ? { email: certificate } : null
      }

      expect(hasApprovedEmail({ quote, patterns: approvedEmailPatterns })).toBe(
        true
      )
    }
  )

  it.each([
    {
      description: 'neither email is approved',
      quote: {
        email: { address: customerEmailAddress },
        user: { email: customerEmailAddress }
      },
      patterns: approvedEmailPatterns
    },
    {
      description: 'there is no certificate and the original is not approved',
      quote: { email: { address: customerEmailAddress }, user: null },
      patterns: approvedEmailPatterns
    },
    {
      description: 'no address is approved',
      quote: {
        email: { address: approvedEmailAddress },
        user: { email: approvedEmailAddress }
      },
      patterns: []
    }
  ])('is false when $description', ({ quote, patterns }) => {
    expect(hasApprovedEmail({ quote, patterns })).toBe(false)
  })
})
