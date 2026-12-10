import {
  COMMITMENT_CERTIFICATE_PAGE_PATH,
  SERVICE_URL
} from '../../../test-utils/fixtures/emails.js'
import { buildCommitmentCertificateLink } from './build-commitment-certificate-link.js'

const REFERENCE = 'NRL-000001'
const CERTIFICATE_PAGE = `${SERVICE_URL}${COMMITMENT_CERTIFICATE_PAGE_PATH}/${REFERENCE}`

describe('buildCommitmentCertificateLink', () => {
  it('links to the commitment certificate page for the quote', () => {
    expect(buildCommitmentCertificateLink({ reference: REFERENCE })).toBe(
      CERTIFICATE_PAGE
    )
  })

  it('carries the reference and nothing else, so the link cannot expire', () => {
    const link = new URL(
      buildCommitmentCertificateLink({ reference: REFERENCE })
    )

    expect(link.pathname).toBe(
      `${COMMITMENT_CERTIFICATE_PAGE_PATH}/${REFERENCE}`
    )
    expect(link.search).toBe('')
    expect(link.hash).toBe('')
  })
})
