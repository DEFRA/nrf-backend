import {
  expectedNeOperationsCertificateEmail,
  NE_OPERATIONS_CERTIFICATE_EMAIL_SUBJECT_WORDING,
  SECOND_NRL_REFERENCE,
  validNeOperationsCertificateEmailInput
} from '../../../test-utils/fixtures/emails.js'
import { buildNeOperationsCertificateEmailContent } from './build-ne-operations-certificate-email-content.js'

describe('buildNeOperationsCertificateEmailContent', () => {
  it('lists each field under its label', () => {
    expect(
      buildNeOperationsCertificateEmailContent(
        validNeOperationsCertificateEmailInput
      )
    ).toEqual(expectedNeOperationsCertificateEmail)
  })

  it('starts its subject with the NRL reference', () => {
    const { subject } = buildNeOperationsCertificateEmailContent({
      ...validNeOperationsCertificateEmailInput,
      nrfQuoteReference: SECOND_NRL_REFERENCE
    })

    expect(subject).toBe(
      `${SECOND_NRL_REFERENCE} – ${NE_OPERATIONS_CERTIFICATE_EMAIL_SUBJECT_WORDING}`
    )
  })

  it('names a single LPA on its own', () => {
    const { content } = buildNeOperationsCertificateEmailContent({
      ...validNeOperationsCertificateEmailInput,
      lpaNames: ['Norwich City Council']
    })

    expect(content).toContain(
      'Local planning authorities: Norwich City Council\n'
    )
  })
})
