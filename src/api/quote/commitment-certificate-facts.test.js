import { resendCommitmentCertificateEmail } from './helpers/send-commitment-certificate-email.js'
import { buildQuoteEmailContent } from './helpers/build-quote-email-content.js'
import {
  JOURNEY_QUOTE,
  JOURNEY_REQUEST_TO_USE
} from '../../common/constants/journey.js'
import {
  certificateLevy,
  certificateLevyStoredAmounts,
  commitmentOrganisation,
  laterLevy,
  renamedCommitmentOrganisation,
  templateVersionSent
} from '../../test-utils/fixtures/quotePayloads.js'
import {
  committedLevyAmountText,
  laterLevyAmountText,
  validQuoteEmailInput
} from '../../test-utils/fixtures/emails.js'
import { EXPIRY_CASES } from '../../test-utils/fixtures/expiry-dates.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import {
  addLevyCalculation,
  completeRequestToUse,
  createQuoteWithEdps,
  getLevyRows,
  getQuote,
  sendCommitmentCertificateRequest,
  uniqueCommitmentOrganisation,
  uniqueCommitmentUser,
  uniqueUserCommitmentCertificatePayload
} from '../../test-utils/quote-request-helpers.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { sixMonthsAfterUkDay } from '../../test-utils/six-months-after-uk-day.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

setupImpactAssessorMswServer()

const COMMITTED_AMOUNT_LINE = `${committedLevyAmountText} (plus VAT)`

describe('What a commitment certificate committed to', () => {
  const getServer = setupTestServer()
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
  })

  /**
   * Completes request to use for a new quote, committing to `certificateLevy`.
   * @param {Record<string, unknown>} [payload] - fields of the certificate request to add or override
   * @returns {Promise<string>} the quote's reference
   */
  const commit = (payload) =>
    completeRequestToUse({ server: getServer(), payload })

  /**
   * Gives a committed quote a later calculation, worth `laterLevy`, which
   * becomes its current one. No journey can do this.
   * @param {string} reference
   * @returns {Promise<void>}
   */
  const addLaterCalculation = (reference) =>
    addLevyCalculation({
      server: getServer(),
      reference,
      journey: JOURNEY_QUOTE,
      levy: laterLevy
    })

  /**
   * The quote's commitment certificate, read back through the get quote
   * endpoint.
   * @param {string} reference
   * @returns {Promise<import('../../services/db/quotes/quote-row-mapper.js').MappedCommitmentCertificate>}
   */
  const certificateOf = async (reference) =>
    (await getQuote({ server: getServer(), reference })).commitmentCertificate

  it('is nothing until request to use is completed', async () => {
    const reference = await createQuoteWithEdps(getServer())

    const quote = await getQuote({ server: getServer(), reference })

    expect(quote.commitmentCertificateCreatedAt).toBeNull()
    expect(quote.commitmentCertificate).toBeNull()
  })

  describe('template version', () => {
    it('is the version the request sends', async () => {
      const reference = await commit({
        templateVersion: templateVersionSent
      })

      expect((await certificateOf(reference)).templateVersion).toBe(
        templateVersionSent
      )
    })

    it('is 1 when the request sends none', async () => {
      const reference = await commit()

      expect((await certificateOf(reference)).templateVersion).toBe(1)
    })

    it('leaves the quote without a certificate when the request sends 0', async () => {
      const server = getServer()
      const reference = await createQuoteWithEdps(server)

      const response = await sendCommitmentCertificateRequest({
        server,
        reference,
        payload: uniqueUserCommitmentCertificatePayload({
          levy: certificateLevy,
          templateVersion: 0
        })
      })

      expect(response.statusCode).toBe(400)
      const quote = await getQuote({ server, reference })
      expect(quote.commitmentCertificateCreatedAt).toBeNull()
      expect(quote.commitmentCertificate).toBeNull()
      // Still only the calculation that priced the quote: none was committed
      const journeys = (await getLevyRows({ server, reference })).map(
        ({ journey }) => journey
      )
      expect(journeys).toEqual(['quote'])
    })
  })

  describe('expiry date', () => {
    it.each(EXPIRY_CASES)(
      'a certificate created at %s expires on %s (%s)',
      async (createdAt, expiresOn) => {
        const server = getServer()
        const reference = await createQuoteWithEdps(server)
        // A certificate created at that instant, which a request cannot be
        // made to use
        await server.pg.query(
          `UPDATE quotes
              SET commitment_certificate_created_at = $1,
                  commitment_certificate_template_version = 1
            WHERE reference = $2`,
          [createdAt, reference]
        )

        expect((await certificateOf(reference)).expiresOn).toBe(expiresOn)
      }
    )

    it('is six months after the UK day of issue for a certificate a request creates', async () => {
      const reference = await commit()

      const { commitmentCertificateCreatedAt, commitmentCertificate } =
        await getQuote({ server: getServer(), reference })

      expect(commitmentCertificate.expiresOn).toBe(
        sixMonthsAfterUkDay(commitmentCertificateCreatedAt)
      )
    })
  })

  describe('organisation name', () => {
    it("is the organisation's name when the user signed in under one", async () => {
      const reference = await commit({
        organisation: uniqueCommitmentOrganisation()
      })

      expect((await certificateOf(reference)).organisationName).toBe(
        commitmentOrganisation.name
      )
    })

    it('is null for an individual', async () => {
      const reference = await commit()

      expect((await certificateOf(reference)).organisationName).toBeNull()
    })

    it('is kept when a later request to use renames the organisation', async () => {
      const server = getServer()
      const user = uniqueCommitmentUser()
      const organisation = uniqueCommitmentOrganisation()
      const first = await commit({ user, organisation })

      const second = await commit({
        user,
        organisation: { ...organisation, ...renamedCommitmentOrganisation }
      })

      expect((await certificateOf(first)).organisationName).toBe(
        commitmentOrganisation.name
      )
      expect((await certificateOf(second)).organisationName).toBe(
        renamedCommitmentOrganisation.name
      )
      // The organisation itself now has the new name
      expect(
        (await getQuote({ server, reference: first })).organisation.name
      ).toBe(renamedCommitmentOrganisation.name)
    })
  })

  describe('committed levy rows', () => {
    it('are the calculation the certificate committed to once the quote gains a later one', async () => {
      const reference = await commit()
      await addLaterCalculation(reference)

      const { commitmentCertificate, edps } = await getQuote({
        server: getServer(),
        reference
      })

      expect(commitmentCertificate.edps).toHaveLength(1)
      expect(commitmentCertificate.edps[0]).toMatchObject({
        edpId: certificateLevy.edpId,
        edpName: certificateLevy.edpName,
        levyGbp: {
          amountExcludingVat: certificateLevyStoredAmounts.amountExcludingVat,
          amountInflationAdjusted:
            certificateLevyStoredAmounts.amountInflationAdjusted,
          units: certificateLevy.units
        }
      })
      // The later calculation is still the quote's current one
      expect(edps[0].levyGbp.amountExcludingVat).toBe(
        laterLevy.provisionalAmount.toFixed(2)
      )
    })
  })

  describe('database rules', () => {
    it('refuse a second committed row for the same quote and EDP', async () => {
      const reference = await commit()

      await expect(
        addLevyCalculation({
          server: getServer(),
          reference,
          journey: JOURNEY_REQUEST_TO_USE,
          levy: laterLevy
        })
      ).rejects.toMatchObject({
        code: '23505',
        constraint: 'uq_quote_levy_history_request_to_use'
      })
      expect((await certificateOf(reference)).edps).toHaveLength(1)
    })

    it.each([
      [
        'the template version',
        'commitment_certificate_template_version = NULL',
        { code: '23514', constraint: 'ck_quotes_certificate_complete' }
      ],
      [
        'the expiry date',
        'commitment_certificate_expires_on = NULL',
        { code: '428C9' }
      ]
    ])(
      'refuse an update that clears %s of a quote that has a certificate',
      async (_cleared, assignment, error) => {
        const reference = await commit()

        await expect(
          getServer().pg.query(
            `UPDATE quotes SET ${assignment} WHERE reference = $1`,
            [reference]
          )
        ).rejects.toMatchObject(error)
      }
    )

    it('refuse a template version on a quote that has no certificate', async () => {
      const reference = await createQuoteWithEdps(getServer())

      await expect(
        getServer().pg.query(
          'UPDATE quotes SET commitment_certificate_template_version = 1 WHERE reference = $1',
          [reference]
        )
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'ck_quotes_certificate_complete'
      })
    })
  })

  describe('emails for a quote that gained a later calculation', () => {
    it('show the committed provisional amount in the re-sent commitment certificate email, not a later calculation', async () => {
      const server = getServer()
      const reference = await commit()
      await addLaterCalculation(reference)

      await resendCommitmentCertificateEmail({
        quote: await getQuote({ server, reference }),
        retryNo: 1
      })

      const { content } = notifySendEmail.mock.calls.at(-1)[2].personalisation
      expect(content).toContain(COMMITTED_AMOUNT_LINE)
      expect(content).not.toContain(laterLevyAmountText)
    })

    // The retry worker's choice of rows is tested beside the worker; this is
    // the content the committed rows give
    it('show the committed provisional amount in the quote results email built from the committed rows, not a later calculation', async () => {
      const server = getServer()
      const reference = await commit()
      await addLaterCalculation(reference)
      const { commitmentCertificate } = await getQuote({
        server,
        reference
      })

      const { content } = buildQuoteEmailContent({
        ...validQuoteEmailInput,
        nrfQuoteReference: reference,
        edps: commitmentCertificate.edps
      })

      expect(content).toContain(
        `### Provisional nature restoration levy amount: ${COMMITTED_AMOUNT_LINE}`
      )
      expect(content).not.toContain(laterLevyAmountText)
    })
  })
})
