import { randomUUID } from 'node:crypto'

import { audit } from '@defra/cdp-auditing'

import { auditedEvents, failAuditOf } from '../../test-utils/audited-events.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import {
  commitmentLevy,
  commitmentOriginalNrlAmendment,
  commitmentRequestToUse,
  unknownReference
} from '../../test-utils/fixtures/quotePayloads.js'
import { QUOTE_LPA_NAMES } from '../../test-utils/fixtures/lpas.js'
import {
  createQuoteWithEdps,
  createQuoteWithEdpsPastItsEmail,
  getQuote,
  sendCommitmentCertificateRequest,
  uniqueCommitmentOrganisation,
  uniqueCommitmentUser,
  uniqueUserCommitmentCertificatePayload
} from '../../test-utils/quote-request-helpers.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { auditActions } from '../../test-utils/fixtures/auditActions.js'
import { notifyRejectedError } from '../../test-utils/fixtures/service-errors.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

const EMAIL_SENT = 'email-sent'

describe('Commitment certificate audit event', () => {
  const getServer = setupTestServer()
  setupImpactAssessorMswServer()
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
  })

  /**
   * Creates a quote with levy results.
   * @param {Parameters<typeof createQuoteWithEdps>[1]} [overrides] - quote payload fields to override
   * @returns {Promise<string>} the quote's reference
   */
  const createQuoteWithResults = (overrides) =>
    createQuoteWithEdps(getServer(), overrides)

  /**
   * Completes request to use for the quote as a user no other test has used.
   * @param {object} params
   * @param {string} params.reference
   * @param {Record<string, unknown>} [params.overrides] - payload fields to override
   */
  const complete = ({ reference, overrides = {} }) =>
    sendCommitmentCertificateRequest({
      server: getServer(),
      reference,
      payload: uniqueUserCommitmentCertificatePayload(overrides)
    })

  const certificateEvents = () =>
    auditedEvents(auditActions.createCommitmentCertificate)

  it('should send one event recording who committed to which levy, for which development, and when', async () => {
    const reference = await createQuoteWithResults()
    const user = uniqueCommitmentUser()

    const response = await complete({ reference, overrides: { user } })

    const quote = await getQuote({ server: getServer(), reference })
    expect(response.statusCode).toBe(200)
    expect(certificateEvents()).toEqual([
      {
        event: {
          category: 'commitment',
          action: auditActions.createCommitmentCertificate,
          actor: { type: 'user', id: quote.user.id }
        },
        context: {
          internal: false,
          user: {
            defraId: user.defraId,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName
          },
          commitmentCertificate: { createdAt: expect.any(Date) },
          quote: {
            reference,
            planningType: commitmentRequestToUse.quote.planningType,
            housingUnits: commitmentLevy.units,
            developerFullName: commitmentRequestToUse.developerFullName,
            address: expect.objectContaining({
              addressLine1: commitmentRequestToUse.address.addressLine1,
              townOrCity: commitmentRequestToUse.address.townOrCity,
              postcode: commitmentRequestToUse.address.postcode
            }),
            amendment: { isAmendment: false },
            edps: [
              { edpId: commitmentLevy.edpId, edpName: commitmentLevy.edpName }
            ],
            lpaNames: QUOTE_LPA_NAMES
          },
          levy: {
            calculationDate: new Date(commitmentLevy.calculationDate),
            provisionalAmount: commitmentLevy.provisionalAmount,
            inflationAdjustedAmount: commitmentLevy.inflationAdjustedAmount,
            baseChargePerUnit: commitmentLevy.baseChargePerUnit,
            originalBaseAmount: commitmentLevy.originalBaseAmount,
            originalBaseChargePerUnit: commitmentLevy.originalBaseChargePerUnit,
            units: commitmentLevy.units,
            calculatorVersion: commitmentLevy.calculatorVersion
          }
        }
      }
    ])
  })

  it("should record the quote's stored certificate time, not the time the event was sent", async () => {
    const reference = await createQuoteWithResults()

    await complete({ reference })

    const quote = await getQuote({ server: getServer(), reference })
    const [{ context }] = certificateEvents()
    expect(context.commitmentCertificate.createdAt.toISOString()).toBe(
      quote.commitmentCertificateCreatedAt
    )
  })

  it('should record the organisation request to use was completed for', async () => {
    const reference = await createQuoteWithResults()
    const organisation = uniqueCommitmentOrganisation()

    await complete({ reference, overrides: { organisation } })

    const [{ context }] = certificateEvents()
    expect(context.organisation).toEqual({
      defraId: organisation.defraId,
      name: organisation.name,
      relationshipType: organisation.relationshipType
    })
  })

  it('should record the original permission answers of an amendment', async () => {
    const reference = await createQuoteWithResults()

    await complete({
      reference,
      overrides: { amendment: commitmentOriginalNrlAmendment }
    })

    const [{ context }] = certificateEvents()
    expect(context.quote.amendment).toEqual(commitmentOriginalNrlAmendment)
  })

  it('should flag the event internal when the quote was created with analytics and audit turned off', async () => {
    const reference = await createQuoteWithResults({
      disableAnalyticsAudit: true
    })

    await complete({ reference })

    const [{ context }] = certificateEvents()
    expect(context.internal).toBe(true)
  })

  it('should send no second event for a repeat call', async () => {
    const reference = await createQuoteWithResults()
    await complete({ reference })

    const response = await complete({ reference })

    expect(response.statusCode).toBe(409)
    expect(certificateEvents()).toHaveLength(1)
  })

  it('should send one event when two calls arrive together', async () => {
    const reference = await createQuoteWithResults()

    const responses = await Promise.all([
      complete({ reference }),
      complete({ reference })
    ])

    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([
      200, 409
    ])
    expect(certificateEvents()).toHaveLength(1)
  })

  it('should send no event for an unknown quote', async () => {
    const response = await complete({ reference: unknownReference })

    expect(response.statusCode).toBe(404)
    expect(certificateEvents()).toEqual([])
  })

  it('should send no event for an invalid request', async () => {
    const reference = await createQuoteWithResults()

    const response = await complete({ reference, overrides: { levy: {} } })

    expect(response.statusCode).toBe(400)
    expect(certificateEvents()).toEqual([])
  })

  it('should send no event when the transaction is rolled back', async () => {
    const first = uniqueCommitmentUser()
    const second = uniqueCommitmentUser()
    await complete({
      reference: await createQuoteWithResults(),
      overrides: { user: first }
    })
    await complete({
      reference: await createQuoteWithResults(),
      overrides: { user: second }
    })
    const reference = await createQuoteWithResults()
    vi.mocked(audit).mockClear()

    const response = await complete({
      reference,
      overrides: { user: { ...second, email: first.email } }
    })

    expect(response.statusCode).toBe(500)
    expect(certificateEvents()).toEqual([])
  })

  it('should send the event once both emails have been sent', async () => {
    const reference = await createQuoteWithEdpsPastItsEmail({
      server: getServer(),
      notifySendEmail
    })

    // Each send finishes a tick after it starts, so the event is only recorded
    // after both if the endpoint waits for them to finish
    const finished = []
    notifySendEmail.mockImplementation(async () => {
      await new Promise((resolve) => setImmediate(resolve))
      finished.push(EMAIL_SENT)
      return { data: { id: randomUUID() } }
    })
    vi.mocked(audit).mockImplementation(({ event }) => {
      finished.push(event.action)
    })

    await complete({ reference })

    expect(
      finished.filter((step) =>
        [EMAIL_SENT, auditActions.createCommitmentCertificate].includes(step)
      )
    ).toEqual([
      EMAIL_SENT,
      EMAIL_SENT,
      auditActions.createCommitmentCertificate
    ])
  })

  it('should send the event when the emails fail', async () => {
    const reference = await createQuoteWithResults()
    notifySendEmail.mockRejectedValue(notifyRejectedError())

    const response = await complete({ reference })

    expect(response.statusCode).toBe(200)
    expect(certificateEvents()).toHaveLength(1)
  })

  it('should still create the certificate when the event cannot be sent', async () => {
    const reference = await createQuoteWithResults()
    failAuditOf(auditActions.createCommitmentCertificate)

    const response = await complete({ reference })

    const quote = await getQuote({ server: getServer(), reference })
    expect(response.statusCode).toBe(200)
    expect(quote.commitmentCertificateCreatedAt).not.toBeNull()
  })
})
