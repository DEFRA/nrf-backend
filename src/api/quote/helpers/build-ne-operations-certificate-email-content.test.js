import {
  expectedNeOperationsCertificateEmail,
  NE_OPERATIONS_CERTIFICATE_EMAIL_SUBJECT_WORDING,
  SECOND_NRL_REFERENCE,
  lpasEmailLine,
  validNeOperationsCertificateEmailInput
} from '../../../test-utils/fixtures/emails.js'
import {
  LPA_BROADLAND,
  LPA_LOOKUP_FAILED
} from '../../../test-utils/fixtures/lpas.js'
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

  it.each([
    {
      case: 'names a single LPA on its own',
      lpaNames: [LPA_BROADLAND],
      shown: [LPA_BROADLAND]
    },
    {
      case: 'says an error occurred fetching the LPAs when there are none',
      lpaNames: [],
      shown: LPA_LOOKUP_FAILED
    }
  ])('$case', ({ lpaNames, shown }) => {
    const { content } = buildNeOperationsCertificateEmailContent({
      ...validNeOperationsCertificateEmailInput,
      lpaNames
    })

    expect(content).toContain(lpasEmailLine(shown))
  })
})
