import { commitmentCertificateSchema } from './commitment-certificate-schema.js'
import {
  commitmentLevy,
  commitmentRequestToUse
} from '../../../test-utils/fixtures/quotePayloads.js'

const payload = {
  createCommitmentCertificate: true,
  levy: commitmentLevy,
  ...commitmentRequestToUse
}

describe('commitmentCertificateSchema', () => {
  it('accepts the request to use answers', () => {
    const { error } = commitmentCertificateSchema.validate(payload)

    expect(error).toBeUndefined()
  })

  it.each(['levy', 'developerFullName', 'address', 'amendment', 'quote'])(
    'rejects the request when the %s is missing',
    (field) => {
      const { error } = commitmentCertificateSchema.validate({
        ...payload,
        [field]: undefined
      })

      expect(error).toBeDefined()
    }
  )
})
