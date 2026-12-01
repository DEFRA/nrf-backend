import { emailQuoteLinkPayloadSchema } from './email-quote-link-payload-schema.js'

const maxLength = 254
const domain = `${'b'.repeat(63)}.${'b'.repeat(63)}.${'b'.repeat(63)}.${'b'.repeat(49)}.co`
const emailOfLength = (length) => {
  const local = 'a'.repeat(length - domain.length - 1)
  return `${local}@${domain}`
}

describe('emailQuoteLinkPayloadSchema', () => {
  const reference = 'NRL-000001'

  it('accepts an address of the maximum length', () => {
    const { error } = emailQuoteLinkPayloadSchema.validate({
      reference,
      email: emailOfLength(maxLength)
    })

    expect(error).toBeUndefined()
  })

  it.each([maxLength + 1, 256])(
    'rejects an address of %i characters',
    (length) => {
      const { error } = emailQuoteLinkPayloadSchema.validate({
        reference,
        email: emailOfLength(length)
      })

      expect(error).toBeDefined()
    }
  )
})
