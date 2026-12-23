import {
  COMMITMENT_CERTIFICATE_EMAIL_SUBJECT_WORDING,
  expectedCommitmentCertificateEmail,
  housingUnitsInThousands,
  housingUnitsInThousandsText,
  SECOND_NRL_REFERENCE,
  validCommitmentCertificateEmailInput
} from '../../../test-utils/fixtures/emails.js'
import { buildCommitmentCertificateEmailContent } from './build-commitment-certificate-email-content.js'

const PROVISIONAL_LEVY_HEADING =
  '### Provisional nature restoration levy amount'
const INFLATION_ADJUSTED_LEVY_HEADING =
  '### Inflation-adjusted nature restoration levy amount'

describe('buildCommitmentCertificateEmailContent', () => {
  it('starts its subject with the NRL reference', () => {
    const { subject } = buildCommitmentCertificateEmailContent({
      ...validCommitmentCertificateEmailInput,
      nrfQuoteReference: SECOND_NRL_REFERENCE
    })

    expect(subject).toBe(
      `${SECOND_NRL_REFERENCE} – ${COMMITMENT_CERTIFICATE_EMAIL_SUBJECT_WORDING}`
    )
  })

  it('has its own subject line and opens with the request to use title', () => {
    const { subject, content } = buildCommitmentCertificateEmailContent(
      validCommitmentCertificateEmailInput
    )

    expect(subject).toBe(expectedCommitmentCertificateEmail.subject)
    expect(content).toMatch(
      /^# You have requested to use the nature restoration levy\n\n## NRL reference: NRL-000042\n\n/
    )
  })

  it.each([
    [1, '1 unit'],
    [10, '10 units'],
    [housingUnitsInThousands, `${housingUnitsInThousandsText} units`]
  ])(
    'states that the development is planned to have housing with a total of %j units, shown as %s',
    (housingUnits, residentialUnits) => {
      const { content } = buildCommitmentCertificateEmailContent({
        ...validCommitmentCertificateEmailInput,
        housingUnits
      })

      expect(content).toContain(
        `The relevant development is planned to have housing with a total of ${residentialUnits}.`
      )
    }
  )

  it.each([
    [1100, 1122, '£1,100', '£1,122'],
    [1100, 1122.5, '£1,100', '£1,122.50'],
    [1100.25, 26750, '£1,100.25', '£26,750']
  ])(
    'shows levy amounts of %s and %s as %s and %s, both plus VAT',
    (
      levyAmount,
      levyAmountInflationAdjusted,
      expectedLevy,
      expectedAdjusted
    ) => {
      const { content } = buildCommitmentCertificateEmailContent({
        ...validCommitmentCertificateEmailInput,
        levyAmount,
        levyAmountInflationAdjusted
      })

      expect(content).toContain(
        `${PROVISIONAL_LEVY_HEADING}\n\n${expectedLevy} (plus VAT)`
      )
      expect(content).toContain(
        `${INFLATION_ADJUSTED_LEVY_HEADING}\n\n${expectedAdjusted} (plus VAT)`
      )
    }
  )

  it('names every EDP the development is planned in', () => {
    const { content } = buildCommitmentCertificateEmailContent({
      ...validCommitmentCertificateEmailInput,
      edpNames: ['One', 'Two']
    })

    expect(content).toContain(
      '## Environmental Delivery Plan (EDP)\n\nOne, Two.'
    )
  })

  it('links to the commitment certificate, to the start page and to the published guidance', () => {
    const { content } = buildCommitmentCertificateEmailContent(
      validCommitmentCertificateEmailInput
    )

    expect(content).toContain(
      `[Download your commitment certificate](${validCommitmentCertificateEmailInput.certificateUrl})`
    )
    expect(content).toContain(
      `[Request to use the nature restoration levy](${validCommitmentCertificateEmailInput.startPageUrl})`
    )
    expect(content).toContain(
      '[habitats regulations assessment](https://www.gov.uk/guidance/habitats-regulations-assessments-protecting-a-european-site)'
    )
    expect(content).toContain(
      '[enquiries@naturalengland.org.uk](mailto:enquiries@naturalengland.org.uk)'
    )
    expect(content).toContain(
      '[Find out about call charges](https://www.gov.uk/call-charges)'
    )
    expect(content).toContain(
      '[What do you think of this service?](https://defragroup.eu.qualtrics.com/jfe/form/SV_9yRhrdtbb3vmw86?Journey=RequestToUse) (takes 30 seconds)'
    )
  })

  it('leaves a link to each page that does not exist yet as a placeholder', () => {
    const { content } = buildCommitmentCertificateEmailContent(
      validCommitmentCertificateEmailInput
    )

    expect(content.match(/\]\(#\)/g)).toHaveLength(5)
    expect(content).toContain(
      '[Read about the charging schedule for the EDP](#)'
    )
    expect(content).toContain(
      '[View the liability forms for the nature restoration levy](#)'
    )
    expect(content).toContain('[Read about paying by instalments](#)')
    expect(content).toContain(
      '[Read about paying the nature restoration levy](#)'
    )
    expect(content).toContain(
      '[Learn about the nature restoration levy enforcement policy](#)'
    )
  })

  it('sets the sections out in order', () => {
    const { content } = buildCommitmentCertificateEmailContent(
      validCommitmentCertificateEmailInput
    )

    const positions = [
      '## NRL reference: ',
      '## Next steps',
      '## Details of the relevant development',
      '## Environmental Delivery Plan (EDP)',
      '## Nature restoration levy amount',
      PROVISIONAL_LEVY_HEADING,
      INFLATION_ADJUSTED_LEVY_HEADING,
      '## How the nature restoration levy was calculated',
      '## What your levy will pay for',
      '## Preparing to pay the nature restoration levy',
      '## Get help with the nature restoration levy'
    ].map((heading) => content.indexOf(heading))

    expect(positions).not.toContain(-1)
    expect(positions).toEqual(positions.toSorted((a, b) => a - b))
  })

  it('ends by asking for feedback', () => {
    const { content } = buildCommitmentCertificateEmailContent(
      validCommitmentCertificateEmailInput
    )

    expect(content).toMatch(
      /\[What do you think of this service\?\]\(https:\/\/\S+\?Journey=RequestToUse\) \(takes 30 seconds\)$/
    )
  })

  it('is exactly the recorded email', () => {
    expect(
      buildCommitmentCertificateEmailContent(
        validCommitmentCertificateEmailInput
      )
    ).toEqual(expectedCommitmentCertificateEmail)
  })
})
