import {
  approvedEmailAddress,
  approvedEmailDomain,
  approvedEmailPatterns,
  customerEmailAddress
} from '../../test-utils/fixtures/quoteDelete.js'
import { matchesEmailPattern } from './matches-email-pattern.js'

describe('matchesEmailPattern', () => {
  it.each([`name${approvedEmailDomain}`, approvedEmailAddress])(
    'matches %s',
    (email) => {
      expect(
        matchesEmailPattern({ email, patterns: approvedEmailPatterns })
      ).toBe(true)
    }
  )

  it.each([
    customerEmailAddress,
    `other.${approvedEmailAddress}`,
    `name${approvedEmailDomain}.example.com`
  ])('does not match %s', (email) => {
    expect(
      matchesEmailPattern({ email, patterns: approvedEmailPatterns })
    ).toBe(false)
  })

  it('ignores case and spaces in a pattern', () => {
    expect(
      matchesEmailPattern({
        email: `Name${approvedEmailDomain.toUpperCase()}`,
        patterns: [` ${approvedEmailDomain} `]
      })
    ).toBe(true)
  })

  it.each([[[]], [['  ']]])(
    'matches nothing when the patterns are %j',
    (patterns) => {
      expect(
        matchesEmailPattern({ email: `name${approvedEmailDomain}`, patterns })
      ).toBe(false)
    }
  )
})
