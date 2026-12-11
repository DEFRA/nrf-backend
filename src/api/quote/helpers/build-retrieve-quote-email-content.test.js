import {
  expectedRetrieveQuoteEmail,
  RETRIEVE_QUOTE_EMAIL_SUBJECT_WORDING,
  SECOND_NRL_REFERENCE,
  validRetrieveQuoteEmailInput
} from '../../../test-utils/fixtures/emails.js'
import { buildRetrieveQuoteEmailContent } from './build-retrieve-quote-email-content.js'

describe('buildRetrieveQuoteEmailContent', () => {
  it('starts its subject with the NRL reference', () => {
    const { subject } = buildRetrieveQuoteEmailContent({
      ...validRetrieveQuoteEmailInput,
      nrfQuoteReference: SECOND_NRL_REFERENCE
    })

    expect(subject).toBe(
      `${SECOND_NRL_REFERENCE} – ${RETRIEVE_QUOTE_EMAIL_SUBJECT_WORDING}`
    )
  })

  it('opens with the retrieve your quote title and the NRL reference', () => {
    const { content } = buildRetrieveQuoteEmailContent(
      validRetrieveQuoteEmailInput
    )

    expect(content).toMatch(
      /^# Nature restoration levy – retrieve your quote details\n\n## NRL reference: NRL-000042\n\n/
    )
  })

  it('links to the magic link for the quote', () => {
    const { content } = buildRetrieveQuoteEmailContent(
      validRetrieveQuoteEmailInput
    )

    expect(content).toContain(
      '[Retrieve the quote details](http://localhost:3000/request-to-use/retrieve/NRL-000042/abc123token).'
    )
  })

  it('ends with the get help section and has no feedback link', () => {
    const { content } = buildRetrieveQuoteEmailContent(
      validRetrieveQuoteEmailInput
    )

    expect(content).toContain('## Get help with the nature restoration levy')
    expect(content).toMatch(
      /\[Find out about call charges \(opens in new tab\)\]\(https:\/\/\S+\)$/
    )
    expect(content).not.toContain('What do you think of this service')
  })

  it('is exactly the recorded email', () => {
    expect(
      buildRetrieveQuoteEmailContent(validRetrieveQuoteEmailInput)
    ).toEqual(expectedRetrieveQuoteEmail)
  })
})
