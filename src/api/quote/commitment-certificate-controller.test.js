import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { publishEvent } from '../../services/sns/publish-event.js'
import { boundaryGeojson } from '../../test-utils/fixtures/boundaryGeojson.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { notifyRejectedError } from '../../test-utils/fixtures/service-errors.js'
import { config } from '../../config.js'
import {
  COMMITMENT_CERTIFICATE_EMAIL_SUBJECT_WORDING,
  COMMITMENT_CERTIFICATE_LINK_EMAIL_TYPE,
  COMMITMENT_CERTIFICATE_PAGE_PATH,
  commitmentCertificateEmailCommittedQuoteRow,
  NE_OPERATIONS_CERTIFICATE_EMAIL_SUBJECT_WORDING,
  NE_OPERATIONS_CERTIFICATE_EMAIL_TYPE,
  NE_OPERATIONS_TEST_EMAIL_ADDRESS,
  lpasEmailLine,
  SERVICE_URL
} from '../../test-utils/fixtures/emails.js'
import {
  anotherEdp,
  commitmentFullAddress,
  commitmentLevy,
  commitmentOriginalNrlAmendment,
  commitmentUser,
  quoteLevyStoredAmounts,
  renamedCommitmentOrganisation,
  testEdp,
  unknownReference,
  validEdpsPayload,
  validQuotePayload
} from '../../test-utils/fixtures/quotePayloads.js'
import {
  buildCommitmentCertificatePayload,
  createQuote,
  createQuoteWithEdpsPastItsEmail,
  getImpactRequestTimes,
  getQuote,
  getUserOrganisationRows,
  getUserRowsByDefraId,
  getUserRowsByEmail,
  sendCommitmentCertificateRequest,
  sendImpactAssessment,
  uniqueCommitmentOrganisation,
  uniqueCommitmentUser,
  uniqueEmail,
  uniqueUserCommitmentCertificatePayload
} from '../../test-utils/quote-request-helpers.js'
import {
  boundaryLpasHandler,
  setupImpactAssessorMswServer
} from '../../test-utils/impact-assessor-handlers.js'
import {
  LPA_BROADLAND,
  QUOTE_LPA_NAMES
} from '../../test-utils/fixtures/lpas.js'
import { HOSTILE_FILENAMES } from '../../test-utils/fixtures/invalid-inputs.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

const mswServer = setupImpactAssessorMswServer()

describe('Commitment certificate endpoint', () => {
  const getServer = setupTestServer()

  beforeEach(() => {
    mockNotifyClient()
  })

  const createReference = async () => {
    const postResponse = await createQuote(getServer())
    return JSON.parse(postResponse.payload).reference
  }

  const createQuoteWithResults = async () => {
    const reference = await createReference()
    await sendImpactAssessment({ server: getServer(), reference })
    return reference
  }

  it('should have no commitment certificate time on a new quote', async () => {
    const reference = await createReference()

    const quote = await getQuote({ server: getServer(), reference })

    expect(quote.commitmentCertificateCreatedAt).toBeNull()
  })

  it('should record the time and return it from the get quote endpoint', async () => {
    const reference = await createQuoteWithResults()
    const before = Date.now()

    const response = await sendCommitmentCertificateRequest({
      server: getServer(),
      reference
    })

    const quote = await getQuote({ server: getServer(), reference })
    expect(response.statusCode).toBe(200)
    expect(
      new Date(quote.commitmentCertificateCreatedAt).getTime()
    ).toBeGreaterThanOrEqual(before - 1000)
  })

  it('should reject a repeat call and keep the first time', async () => {
    const reference = await createQuoteWithResults()
    await sendCommitmentCertificateRequest({ server: getServer(), reference })
    const first = await getQuote({ server: getServer(), reference })

    const response = await sendCommitmentCertificateRequest({
      server: getServer(),
      reference
    })

    const second = await getQuote({ server: getServer(), reference })
    expect(response.statusCode).toBe(409)
    expect(second.commitmentCertificateCreatedAt).toBe(
      first.commitmentCertificateCreatedAt
    )
  })

  it('should let exactly one of several simultaneous calls succeed', async () => {
    const reference = await createQuoteWithResults()

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        sendCommitmentCertificateRequest({ server: getServer(), reference })
      )
    )

    const responseCodes = responses
      .map((response) => response.statusCode)
      .sort()
    expect(responseCodes).toEqual([200, 409, 409, 409, 409])
  })

  it('should return 404 for an unknown quote', async () => {
    const response = await sendCommitmentCertificateRequest({
      server: getServer(),
      reference: unknownReference
    })

    expect(response.statusCode).toBe(404)
  })

  it('should return 400 for an invalid reference', async () => {
    const response = await sendCommitmentCertificateRequest({
      server: getServer(),
      reference: 'invalid'
    })

    expect(response.statusCode).toBe(400)
  })

  it.each([
    ['false', { createCommitmentCertificate: false }],
    ['missing', { createCommitmentCertificate: undefined }],
    ['not a boolean', { createCommitmentCertificate: 'yes' }],
    ['sent with an unexpected extra field', { other: 1 }]
  ])(
    'should return 400 and not record the time when the flag is %s',
    async (_description, overrides) => {
      const reference = await createReference()

      const response = await sendCommitmentCertificateRequest({
        server: getServer(),
        reference,
        payload: buildCommitmentCertificatePayload(overrides)
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(response.statusCode).toBe(400)
      expect(quote.commitmentCertificateCreatedAt).toBeNull()
    }
  )

  describe('commitment certificate email', () => {
    let notifySendEmail

    beforeEach(() => {
      notifySendEmail = mockNotifyClient()
    })

    const sentEmail = async (call) => {
      const [templateId, recipient, options] = notifySendEmail.mock.calls[call]
      const { data } = await notifySendEmail.mock.results[call].value
      return { templateId, recipient, options, notificationId: data.id }
    }

    const firstSentEmail = () => sentEmail(0)
    const operationsEmail = () => sentEmail(1)

    const createQuoteWithResultsPastItsEmail = () =>
      createQuoteWithEdpsPastItsEmail({ server: getServer(), notifySendEmail })

    const QUOTE_RESULTS = 'quote_results'

    it("should email the Defra ID user's email address with a link to its commitment certificate", async () => {
      const reference = await createQuoteWithResultsPastItsEmail()

      const response = await sendCommitmentCertificateRequest({
        server: getServer(),
        reference
      })
      const { templateId, recipient, options } = await firstSentEmail()

      expect(response.statusCode).toBe(200)
      expect(templateId).toBe(
        config.get('notify.templateIds.commitmentCertificate')
      )
      // The quote journey gave another address: the email follows the account
      // that completed request to use, the only one that can open the link
      expect(recipient).toBe(commitmentUser.email)
      expect(recipient).not.toBe(validQuotePayload.email)
      expect(options.reference).toBe(reference)
      expect(options.personalisation.subject).toBe(
        `${reference} – ${COMMITMENT_CERTIFICATE_EMAIL_SUBJECT_WORDING}`
      )
      expect(options.personalisation.content).toContain(
        `## NRL reference: ${reference}`
      )
      expect(options.personalisation.content).toContain(
        `[Download your commitment certificate](${SERVICE_URL}${COMMITMENT_CERTIFICATE_PAGE_PATH}/${reference})`
      )
      expect(options.personalisation.content).toContain(
        `${validEdpsPayload.edps[0].edpName}.`
      )
      expect(options.personalisation.content).toContain(
        'housing with a total of 10 units.'
      )
      expect(
        options.personalisation.content.match(/£30,000 \(plus VAT\)/g) ?? []
      ).toHaveLength(2)
    })

    it('should record the notification so its delivery status can be polled', async () => {
      const reference = await createQuoteWithResultsPastItsEmail()

      await sendCommitmentCertificateRequest({ server: getServer(), reference })
      const { notificationId } = await firstSentEmail()
      const { notificationId: operationsNotificationId } =
        await operationsEmail()

      const { emailNotifications } = await getQuote({
        server: getServer(),
        reference
      })
      expect(emailNotifications).toEqual([
        expect.objectContaining({ emailType: QUOTE_RESULTS }),
        expect.objectContaining({
          emailType: COMMITMENT_CERTIFICATE_LINK_EMAIL_TYPE,
          notificationId,
          notifySendStatus: null
        }),
        expect.objectContaining({
          emailType: NE_OPERATIONS_CERTIFICATE_EMAIL_TYPE,
          notificationId: operationsNotificationId,
          notifySendStatus: null
        })
      ])
    })

    it("should email the Natural England operations team the reference, signed-in user's email, LPAs and certificate link", async () => {
      const reference = await createQuoteWithResultsPastItsEmail()

      await sendCommitmentCertificateRequest({ server: getServer(), reference })
      const { templateId, recipient, options } = await operationsEmail()

      expect(notifySendEmail).toHaveBeenCalledTimes(2)
      expect(templateId).toBe(
        config.get('notify.templateIds.commitmentCertificate')
      )
      expect(recipient).toBe(NE_OPERATIONS_TEST_EMAIL_ADDRESS)
      expect(options.reference).toBe(`${reference}-ne-operations`)
      expect(options.personalisation.subject).toBe(
        `${reference} – ${NE_OPERATIONS_CERTIFICATE_EMAIL_SUBJECT_WORDING}`
      )
      expect(options.personalisation.content).toContain(
        `NRL reference: ${reference}\n`
      )
      expect(options.personalisation.content).toContain(
        `Developer email address: ${commitmentUser.email}\n`
      )
      expect(options.personalisation.content).toContain(
        lpasEmailLine(QUOTE_LPA_NAMES)
      )
      expect(options.personalisation.content).toContain(
        `Commitment certificate: ${SERVICE_URL}${COMMITMENT_CERTIFICATE_PAGE_PATH}/${reference}`
      )
    })

    it('should email each recipient once when several requests arrive together', async () => {
      const reference = await createQuoteWithResultsPastItsEmail()

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          sendCommitmentCertificateRequest({ server: getServer(), reference })
        )
      )

      expect(
        responses.map((response) => response.statusCode).toSorted()
      ).toEqual([200, 409, 409, 409, 409])
      expect(notifySendEmail).toHaveBeenCalledTimes(2)
    })

    it.each([
      [
        'the quote already has a commitment certificate',
        async () => {
          const reference = await createQuoteWithResultsPastItsEmail()
          await sendCommitmentCertificateRequest({
            server: getServer(),
            reference
          })
          notifySendEmail.mockClear()
          return { reference, statusCode: 409 }
        }
      ],
      [
        'the quote does not exist',
        async () => ({ reference: unknownReference, statusCode: 404 })
      ]
    ])('should send no email when %s', async (_description, arrange) => {
      const { reference, statusCode } = await arrange()

      const response = await sendCommitmentCertificateRequest({
        server: getServer(),
        reference
      })

      expect(response.statusCode).toBe(statusCode)
      expect(notifySendEmail).not.toHaveBeenCalled()
    })

    it('should still complete the request when Notify rejects the emails', async () => {
      const reference = await createQuoteWithResultsPastItsEmail()
      notifySendEmail.mockRejectedValue(notifyRejectedError())

      const response = await sendCommitmentCertificateRequest({
        server: getServer(),
        reference
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(response.statusCode).toBe(200)
      expect(quote.commitmentCertificateCreatedAt).not.toBeNull()
      expect(quote.emailNotifications).toEqual([
        expect.objectContaining({ emailType: QUOTE_RESULTS }),
        expect.objectContaining({
          emailType: COMMITMENT_CERTIFICATE_LINK_EMAIL_TYPE,
          notificationId: null
        }),
        expect.objectContaining({
          emailType: NE_OPERATIONS_CERTIFICATE_EMAIL_TYPE,
          notificationId: null
        })
      ])
    })
  })

  describe('levy calculation history', () => {
    it('should add a request to use row with the accepted levy, keeping the quote row', async () => {
      const reference = await createQuoteWithResults()

      await sendCommitmentCertificateRequest({ server: getServer(), reference })

      const { edps } = await getQuote({ server: getServer(), reference })
      expect(edps[0].levyGbp).toMatchObject({
        journey: 'request_to_use',
        amountExcludingVat:
          commitmentCertificateEmailCommittedQuoteRow.levy_provisional_amount,
        baseChargePerUnit: '3000.00',
        units: 10
      })
      expect(edps[0].previousLevyCalculations).toEqual([
        expect.objectContaining({
          journey: 'quote',
          provisionalAmount: quoteLevyStoredAmounts.provisionalAmount
        })
      ])
    })

    it("should keep the quote's impact assessment", async () => {
      const reference = await createQuoteWithResults()

      await sendCommitmentCertificateRequest({ server: getServer(), reference })

      const { edps } = await getQuote({ server: getServer(), reference })
      expect(edps[0]).toMatchObject({
        edpId: validEdpsPayload.edps[0].edpId,
        edpName: validEdpsPayload.edps[0].edpName,
        impact: validEdpsPayload.edps[0].impact,
        catchments: validEdpsPayload.edps[0].catchments
      })
    })

    it('should add the row even when the amounts are unchanged', async () => {
      const reference = await createQuoteWithResults()
      const same = {
        ...commitmentLevy,
        provisionalAmount: 1100,
        inflationAdjustedAmount: 1122
      }

      await sendCommitmentCertificateRequest({
        server: getServer(),
        reference,
        payload: buildCommitmentCertificatePayload({
          levy: same,
          user: uniqueCommitmentUser()
        })
      })

      const { edps } = await getQuote({ server: getServer(), reference })
      expect(edps[0].levyGbp.journey).toBe('request_to_use')
      expect(edps[0].previousLevyCalculations).toHaveLength(1)
    })

    it('should price the quote only for the EDP of the accepted levy when request to use moved it to another EDP', async () => {
      const reference = await createQuoteWithResults()

      await sendCommitmentCertificateRequest({
        server: getServer(),
        reference,
        payload: buildCommitmentCertificatePayload({
          levy: { ...commitmentLevy, ...anotherEdp },
          user: uniqueCommitmentUser()
        })
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.levyGbp).toEqual({
        levyAmountExcludingVat: 30000,
        levyAmountInflationAdjusted: 30000
      })
      expect(quote.edps).toHaveLength(1)
      expect(quote.edps[0]).toMatchObject({
        edpId: anotherEdp.edpId,
        edpName: anotherEdp.edpName,
        impact: null,
        levyGbp: {
          journey: 'request_to_use',
          amountExcludingVat:
            commitmentCertificateEmailCommittedQuoteRow.levy_provisional_amount
        }
      })
      expect(quote.edps[0].previousLevyCalculations).toEqual([
        expect.objectContaining({
          edpId: testEdp.edpId,
          journey: 'quote',
          provisionalAmount: quoteLevyStoredAmounts.provisionalAmount
        })
      ])
    })

    it('should create the certificate for a quote whose impact assessment has not arrived', async () => {
      const reference = await createReference()

      const response = await sendCommitmentCertificateRequest({
        server: getServer(),
        reference
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(response.statusCode).toBe(200)
      expect(quote.commitmentCertificateCreatedAt).not.toBeNull()
      expect(quote.edps[0]).toMatchObject({
        impact: null,
        levyGbp: { journey: 'request_to_use' }
      })
    })

    it('should return 400 and record nothing when the levy is missing', async () => {
      const reference = await createQuoteWithResults()

      const response = await sendCommitmentCertificateRequest({
        server: getServer(),
        reference,
        payload: buildCommitmentCertificatePayload({ levy: undefined })
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(response.statusCode).toBe(400)
      expect(quote.commitmentCertificateCreatedAt).toBeNull()
      expect(quote.edps[0].previousLevyCalculations).toEqual([])
    })
  })

  describe('request to use answers', () => {
    const complete = ({ reference, payload }) =>
      sendCommitmentCertificateRequest({
        server: getServer(),
        reference,
        payload
      })

    it('should have no request to use answers on a new quote', async () => {
      const reference = await createQuoteWithResults()

      const quote = await getQuote({ server: getServer(), reference })

      expect(quote).toMatchObject({
        developerFullName: null,
        address: null,
        amendment: null
      })
    })

    it('should save the address, developer name and amendment answers on the quote', async () => {
      const reference = await createQuoteWithResults()

      const response = await complete({
        reference,
        payload: buildCommitmentCertificatePayload({
          developerFullName: 'Pat Developer',
          address: commitmentFullAddress,
          amendment: commitmentOriginalNrlAmendment
        })
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(response.statusCode).toBe(200)
      expect(quote).toMatchObject({
        developerFullName: 'Pat Developer',
        address: {
          addressLine1: '2 Test Road',
          addressLine2: 'Floor 3',
          townOrCity: 'Leeds',
          county: 'West Yorkshire',
          postcode: 'LS1 1AA'
        },
        amendment: {
          isAmendment: true,
          isOriginalNrl: true,
          originalNrlReference: 'NRL-000042'
        }
      })
    })

    it('should save no original permission answers when the development is not an amendment', async () => {
      const reference = await createQuoteWithResults()

      await complete({
        reference,
        payload: buildCommitmentCertificatePayload()
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.amendment).toEqual({
        isAmendment: false,
        isOriginalNrl: null,
        originalNrlReference: null
      })
    })

    it('should save the postcode normalised', async () => {
      const reference = await createQuoteWithResults()

      await complete({
        reference,
        payload: buildCommitmentCertificatePayload({
          address: { ...commitmentFullAddress, postcode: ' ls1-1aa ' }
        })
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.address.postcode).toBe('LS11AA')
    })

    it('should re-save a changed planning type and keep the boundary', async () => {
      const reference = await createQuoteWithResults()
      const before = await getQuote({ server: getServer(), reference })

      await complete({
        reference,
        payload: buildCommitmentCertificatePayload({
          quote: { planningType: 'outline-planning-permission' }
        })
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(quote).toMatchObject({
        planningType: 'outline-planning-permission',
        boundary: before.boundary
      })
    })

    it('should save the accepted levy units as the housing units', async () => {
      const reference = await createQuoteWithResults()
      const changedUnits = 25

      await complete({
        reference,
        payload: buildCommitmentCertificatePayload({
          levy: { ...commitmentLevy, units: changedUnits }
        })
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.housingUnits).toBe(changedUnits)
      expect(quote.edps[0].levyGbp.units).toBe(changedUnits)
    })

    it('should strip angle brackets from free text', async () => {
      const reference = await createQuoteWithResults()

      await complete({
        reference,
        payload: buildCommitmentCertificatePayload({
          developerFullName: '<script>Sam</script>'
        })
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.developerFullName).toBe('scriptSam/script')
    })

    it.each([
      ['the user is missing', { user: undefined }],
      ['the developer name is missing', { developerFullName: undefined }],
      ['the address is missing', { address: undefined }],
      ['the amendment is missing', { amendment: undefined }],
      ['the quote answers are missing', { quote: undefined }],
      [
        'the planning type is unknown',
        { quote: { planningType: 'other-type' } }
      ]
    ])(
      'should return 400 and record nothing when %s',
      async (_name, overrides) => {
        const reference = await createQuoteWithResults()

        const response = await complete({
          reference,
          payload: buildCommitmentCertificatePayload(overrides)
        })

        const quote = await getQuote({ server: getServer(), reference })
        expect(response.statusCode).toBe(400)
        expect(quote.commitmentCertificateCreatedAt).toBeNull()
      }
    )
  })

  describe('Defra ID user and organisation', () => {
    const complete = ({ reference, payload }) =>
      sendCommitmentCertificateRequest({
        server: getServer(),
        reference,
        payload
      })

    const completeInParallel = ({ references, users }) =>
      Promise.all(
        references.map((reference, index) =>
          complete({
            reference,
            payload: uniqueUserCommitmentCertificatePayload({
              user: users[index]
            })
          })
        )
      )

    const createQuoteWithResultsFor = async (email) => {
      const postResponse = await createQuote(getServer(), { email })
      const { reference } = JSON.parse(postResponse.payload)
      await sendImpactAssessment({ server: getServer(), reference })
      return reference
    }

    it('should return the saved user from the get quote endpoint', async () => {
      const reference = await createQuoteWithResults()
      const user = uniqueCommitmentUser()

      await complete({
        reference,
        payload: uniqueUserCommitmentCertificatePayload({ user })
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.userId).toBe(quote.user.id)
      expect(quote).toMatchObject({
        user: {
          defraId: user.defraId,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName
        },
        organisation: null
      })
    })

    it('should save the organisation and relationship when the user signed in under one', async () => {
      const reference = await createQuoteWithResults()
      const organisation = uniqueCommitmentOrganisation()

      await complete({
        reference,
        payload: uniqueUserCommitmentCertificatePayload({ organisation })
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.organisation).toEqual({
        defraId: organisation.defraId,
        name: organisation.name,
        relationshipType: organisation.relationshipType
      })
    })

    it('should rename an organisation and update the relationship on a later request to use', async () => {
      const user = uniqueCommitmentUser()
      const organisation = uniqueCommitmentOrganisation()
      const first = await createQuoteWithResults()
      const second = await createQuoteWithResults()
      await complete({
        reference: first,
        payload: uniqueUserCommitmentCertificatePayload({ user, organisation })
      })

      await complete({
        reference: second,
        payload: uniqueUserCommitmentCertificatePayload({
          user,
          organisation: {
            ...organisation,
            ...renamedCommitmentOrganisation
          }
        })
      })

      const quote = await getQuote({ server: getServer(), reference: second })
      const links = await getUserOrganisationRows({
        server: getServer(),
        organisationId: organisation.defraId
      })
      expect(quote.organisation).toMatchObject(renamedCommitmentOrganisation)
      expect(links).toHaveLength(1)
    })

    it('should use the user the quote journey created when the Defra ID email matches', async () => {
      const email = uniqueEmail()
      const reference = await createQuoteWithResultsFor(email)
      const user = { ...uniqueCommitmentUser(), email }

      await complete({
        reference,
        payload: uniqueUserCommitmentCertificatePayload({ user })
      })

      const rows = await getUserRowsByEmail({ server: getServer(), email })
      const quote = await getQuote({ server: getServer(), reference })
      expect(rows).toHaveLength(1)
      expect(quote.user).toMatchObject({
        id: rows[0].id,
        defraId: user.defraId
      })
      expect(quote.quoteCreatorUserId).toBe(rows[0].id)
    })

    it('should create a separate user when the Defra ID email differs from the quote email', async () => {
      const quoteEmail = uniqueEmail()
      const reference = await createQuoteWithResultsFor(quoteEmail)
      const user = uniqueCommitmentUser()

      await complete({
        reference,
        payload: uniqueUserCommitmentCertificatePayload({ user })
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(quote.userId).not.toBe(quote.quoteCreatorUserId)
      expect(quote.email.address).toBe(quoteEmail)
      expect(quote.user.email).toBe(user.email)
    })

    it('should update the email of a known Defra ID user whose email has changed', async () => {
      const user = uniqueCommitmentUser()
      const first = await createQuoteWithResults()
      const second = await createQuoteWithResults()
      await complete({
        reference: first,
        payload: uniqueUserCommitmentCertificatePayload({ user })
      })
      const changedEmail = uniqueEmail()

      const response = await complete({
        reference: second,
        payload: uniqueUserCommitmentCertificatePayload({
          user: { ...user, email: changedEmail }
        })
      })

      const rows = await getUserRowsByDefraId({
        server: getServer(),
        defraId: user.defraId
      })
      const quote = await getQuote({ server: getServer(), reference: second })
      expect(response.statusCode).toBe(200)
      expect(rows).toHaveLength(1)
      expect(quote.user.email).toBe(changedEmail)
      expect(rows[0].updated_at).not.toBeNull()
    })

    it('should merge the quote journey user into the known Defra ID user when their email changed and a quote was created with the new email', async () => {
      const user = uniqueCommitmentUser()
      const earlier = await createQuoteWithResults()
      await complete({
        reference: earlier,
        payload: uniqueUserCommitmentCertificatePayload({ user })
      })
      const newEmail = uniqueEmail()
      const reference = await createQuoteWithResultsFor(newEmail)

      const response = await complete({
        reference,
        payload: uniqueUserCommitmentCertificatePayload({
          user: { ...user, email: newEmail }
        })
      })

      const byDefraId = await getUserRowsByDefraId({
        server: getServer(),
        defraId: user.defraId
      })
      const byEmail = await getUserRowsByEmail({
        server: getServer(),
        email: newEmail
      })
      const quote = await getQuote({ server: getServer(), reference })
      expect(response.statusCode).toBe(200)
      expect(byDefraId).toHaveLength(1)
      expect(byEmail).toEqual(byDefraId)
      expect(quote.userId).toBe(byDefraId[0].id)
      expect(quote.quoteCreatorUserId).toBe(byDefraId[0].id)
      expect(quote.email.address).toBe(newEmail)
    })

    it('should return 500 and keep both users when the new email of a known Defra ID user belongs to a different Defra ID', async () => {
      const first = uniqueCommitmentUser()
      const second = uniqueCommitmentUser()
      const firstReference = await createQuoteWithResults()
      const secondReference = await createQuoteWithResults()
      await complete({
        reference: firstReference,
        payload: uniqueUserCommitmentCertificatePayload({ user: first })
      })
      await complete({
        reference: secondReference,
        payload: uniqueUserCommitmentCertificatePayload({ user: second })
      })
      const reference = await createQuoteWithResults()

      const response = await complete({
        reference,
        payload: uniqueUserCommitmentCertificatePayload({
          user: { ...second, email: first.email }
        })
      })

      const quote = await getQuote({ server: getServer(), reference })
      const firstQuote = await getQuote({
        server: getServer(),
        reference: firstReference
      })
      const secondQuote = await getQuote({
        server: getServer(),
        reference: secondReference
      })
      expect(response.statusCode).toBe(500)
      expect(quote.commitmentCertificateCreatedAt).toBeNull()
      expect(firstQuote.user.email).toBe(first.email)
      expect(secondQuote.user.email).toBe(second.email)
    })

    it('should save one user and complete both requests when the same new user completes two quotes at the same time', async () => {
      const user = uniqueCommitmentUser()
      const references = await Promise.all([
        createQuoteWithResults(),
        createQuoteWithResults()
      ])

      const responses = await Promise.all(
        references.map((reference) =>
          complete({
            reference,
            payload: uniqueUserCommitmentCertificatePayload({ user })
          })
        )
      )

      const rows = await getUserRowsByDefraId({
        server: getServer(),
        defraId: user.defraId
      })
      const quotes = await Promise.all(
        references.map((reference) =>
          getQuote({ server: getServer(), reference })
        )
      )
      expect(responses.map((response) => response.statusCode)).toEqual([
        200, 200
      ])
      expect(rows).toHaveLength(1)
      expect(quotes.map((quote) => quote.userId)).toEqual([
        rows[0].id,
        rows[0].id
      ])
    })

    it('should claim the quote journey user once and complete both requests when its Defra ID user completes two quotes at the same time', async () => {
      const email = uniqueEmail()
      const user = { ...uniqueCommitmentUser(), email }
      const references = await Promise.all([
        createQuoteWithResultsFor(email),
        createQuoteWithResultsFor(email)
      ])

      const responses = await Promise.all(
        references.map((reference) =>
          complete({
            reference,
            payload: uniqueUserCommitmentCertificatePayload({ user })
          })
        )
      )

      const rows = await getUserRowsByEmail({ server: getServer(), email })
      const quotes = await Promise.all(
        references.map((reference) =>
          getQuote({ server: getServer(), reference })
        )
      )
      expect(responses.map((response) => response.statusCode)).toEqual([
        200, 200
      ])
      expect(rows).toHaveLength(1)
      expect(quotes.map((quote) => quote.user)).toEqual([
        expect.objectContaining({ id: rows[0].id, defraId: user.defraId }),
        expect.objectContaining({ id: rows[0].id, defraId: user.defraId })
      ])
    })

    it('should merge the quote journey user once and complete both requests when a known Defra ID user with a changed email completes two quotes at the same time', async () => {
      const user = uniqueCommitmentUser()
      await complete({
        reference: await createQuoteWithResults(),
        payload: uniqueUserCommitmentCertificatePayload({ user })
      })
      const newEmail = uniqueEmail()
      const references = await Promise.all([
        createQuoteWithResultsFor(newEmail),
        createQuoteWithResults()
      ])

      const responses = await Promise.all(
        references.map((reference) =>
          complete({
            reference,
            payload: uniqueUserCommitmentCertificatePayload({
              user: { ...user, email: newEmail }
            })
          })
        )
      )

      const rows = await getUserRowsByEmail({
        server: getServer(),
        email: newEmail
      })
      const quotes = await Promise.all(
        references.map((reference) =>
          getQuote({ server: getServer(), reference })
        )
      )
      expect(responses.map((response) => response.statusCode)).toEqual([
        200, 200
      ])
      expect(rows).toHaveLength(1)
      expect(quotes.map((quote) => quote.user)).toEqual([
        expect.objectContaining({ id: rows[0].id, defraId: user.defraId }),
        expect.objectContaining({ id: rows[0].id, defraId: user.defraId })
      ])
      expect(quotes[0].quoteCreatorUserId).toBe(rows[0].id)
    })

    it('should save both of two new Defra ID users with the same email who complete at the same time onto one user row', async () => {
      const email = uniqueEmail()
      const users = [
        { ...uniqueCommitmentUser(), email },
        { ...uniqueCommitmentUser(), email }
      ]
      const references = await Promise.all([
        createQuoteWithResults(),
        createQuoteWithResults()
      ])

      const responses = await completeInParallel({ references, users })

      const rows = await getUserRowsByEmail({ server: getServer(), email })
      const quotes = await Promise.all(
        references.map((reference) =>
          getQuote({ server: getServer(), reference })
        )
      )
      expect(responses.map((r) => r.statusCode)).toEqual([200, 200])
      expect(rows).toHaveLength(1)
      expect(users.map((u) => u.defraId)).toContain(rows[0].defra_id)
      expect(quotes.map((quote) => quote.userId)).toEqual([
        rows[0].id,
        rows[0].id
      ])
    })

    it('should let two Defra ID users with the same email claim a quote journey user when both complete at the same time', async () => {
      const email = uniqueEmail()
      const users = [
        { ...uniqueCommitmentUser(), email },
        { ...uniqueCommitmentUser(), email }
      ]
      const references = await Promise.all([
        createQuoteWithResultsFor(email),
        createQuoteWithResultsFor(email)
      ])

      const responses = await completeInParallel({ references, users })

      const rows = await getUserRowsByEmail({ server: getServer(), email })
      const quotes = await Promise.all(
        references.map((reference) =>
          getQuote({ server: getServer(), reference })
        )
      )
      expect(responses.map((r) => r.statusCode)).toEqual([200, 200])
      expect(rows).toHaveLength(1)
      expect(users.map((u) => u.defraId)).toContain(rows[0].defra_id)
      expect(quotes.map((quote) => quote.userId)).toEqual([
        rows[0].id,
        rows[0].id
      ])
    })

    it('should give the user row to a new Defra ID that signs in with the email of a different Defra ID', async () => {
      const owner = uniqueCommitmentUser()
      const taken = await createQuoteWithResults()
      await complete({
        reference: taken,
        payload: uniqueUserCommitmentCertificatePayload({ user: owner })
      })
      const reference = await createQuoteWithResults()

      const { defraId } = uniqueCommitmentUser()

      const response = await complete({
        reference,
        payload: uniqueUserCommitmentCertificatePayload({
          user: { ...owner, defraId }
        })
      })

      const quote = await getQuote({ server: getServer(), reference })
      const takenQuote = await getQuote({
        server: getServer(),
        reference: taken
      })
      expect(response.statusCode).toBe(200)
      expect(quote.user.defraId).toBe(defraId)
      expect(takenQuote.userId).toBe(quote.userId)
      expect(takenQuote.user.defraId).toBe(defraId)
    })
  })

  describe('impact re-assessment', () => {
    const newBoundaryGeometry = {
      type: 'Polygon',
      coordinates: [
        [
          [582900, 328300],
          [582900, 328400],
          [583000, 328400],
          [582900, 328300]
        ]
      ],
      crs: boundaryGeojson.boundaryGeometryOriginal.crs
    }
    const newBoundary = {
      boundaryEntryType: 'upload',
      boundaryFilename: 'new-site.geojson',
      boundaryGeojson: {
        ...boundaryGeojson,
        boundaryGeometryOriginal: newBoundaryGeometry
      }
    }

    const getQuoteRow = (reference) =>
      getImpactRequestTimes({ server: getServer(), reference })

    /**
     * Completes request to use for the quote as a new Defra ID user.
     * @param {object} params
     * @param {string} params.reference
     * @param {import('../../services/db/quotes/create-commitment-certificate.js').ReassessImpact} [params.reassessImpact]
     * @param {import('../../services/db/quote_levy_history/queries.js').LevyCalculation} [params.levy]
     */
    const complete = ({ reference, reassessImpact, levy = commitmentLevy }) =>
      sendCommitmentCertificateRequest({
        server: getServer(),
        reference,
        payload: buildCommitmentCertificatePayload({
          levy,
          user: uniqueCommitmentUser(),
          reassessImpact
        })
      })

    const publishedMessage = () => vi.mocked(publishEvent).mock.calls[0][0].data

    beforeEach(() => {
      vi.mocked(publishEvent).mockResolvedValue(true)
    })

    it('should save the new boundary, its entry type and file name on the quote', async () => {
      const reference = await createReference()

      await complete({ reference, reassessImpact: { boundary: newBoundary } })

      const row = await getQuoteRow(reference)
      expect(row).toMatchObject({
        boundary_entry_type: 'upload',
        boundary_filename: 'new-site.geojson'
      })
      expect(row.geometry.coordinates).toEqual(newBoundaryGeometry.coordinates)
    })

    it('should return the new boundary from the get quote endpoint', async () => {
      const reference = await createReference()

      await complete({ reference, reassessImpact: { boundary: newBoundary } })

      const { boundary } = await getQuote({ server: getServer(), reference })
      // newBoundaryGeometry's first corner, in longitude and latitude
      const [[[longitude, latitude]]] = JSON.parse(
        boundary.geoJsonWgs84
      ).coordinates
      expect(longitude).toBeCloseTo(0.712912, 5)
      expect(latitude).toBeCloseTo(52.821197, 5)
    })

    it("should replace the old boundary's LPAs with the new boundary's", async () => {
      const reference = await createReference()
      const before = await getQuote({ server: getServer(), reference })
      mswServer.use(boundaryLpasHandler([LPA_BROADLAND]))

      await complete({ reference, reassessImpact: { boundary: newBoundary } })

      const after = await getQuote({ server: getServer(), reference })
      expect(before.lpaNames).toEqual(QUOTE_LPA_NAMES)
      expect(after.lpaNames).toEqual([LPA_BROADLAND])
    })

    it('should request the impact assessment for the new boundary and the accepted units after the commit', async () => {
      const reference = await createReference()
      vi.mocked(publishEvent).mockClear()

      await complete({ reference, reassessImpact: { boundary: newBoundary } })

      const { impact_requested_at: impactRequestedAt } =
        await getQuoteRow(reference)
      expect(publishEvent).toHaveBeenCalledTimes(1)
      expect(publishedMessage()).toEqual({
        reference,
        boundaryGeojson: newBoundary.boundaryGeojson,
        housingUnits: commitmentLevy.units,
        impactRequestedAt: impactRequestedAt.toISOString(),
        traceId: undefined
      })
    })

    it('should request the impact assessment for the saved boundary and the new units, leaving the boundary unchanged, when only the units changed', async () => {
      const reference = await createReference()
      const before = await getQuoteRow(reference)
      vi.mocked(publishEvent).mockClear()

      await complete({
        reference,
        reassessImpact: {},
        levy: { ...commitmentLevy, units: 25 }
      })

      const after = await getQuoteRow(reference)
      expect(after.geometry).toEqual(before.geometry)
      expect(after.impact_requested_at.getTime()).toBeGreaterThan(
        before.impact_requested_at.getTime()
      )
      const message = publishedMessage()
      expect(message.housingUnits).toBe(25)
      expect(message.impactRequestedAt).toBe(
        after.impact_requested_at.toISOString()
      )
      expect(message.boundaryGeojson.intersectingEdps).toEqual([
        { label: commitmentLevy.edpName, edpId: commitmentLevy.edpId }
      ])
      expect(
        message.boundaryGeojson.boundaryGeometryOriginal.coordinates[0]
      ).toHaveLength(
        boundaryGeojson.boundaryGeometryOriginal.coordinates[0].length
      )
    })

    it('should request no impact assessment and leave the request time unchanged when nothing changed', async () => {
      const reference = await createReference()
      const before = await getQuoteRow(reference)
      vi.mocked(publishEvent).mockClear()

      await complete({ reference })

      expect(publishEvent).not.toHaveBeenCalled()
      expect((await getQuoteRow(reference)).impact_requested_at).toEqual(
        before.impact_requested_at
      )
    })

    it('should still create the certificate when the impact assessment cannot be requested', async () => {
      const reference = await createReference()
      vi.mocked(publishEvent).mockRejectedValue(new Error('SNS is down'))

      const response = await complete({ reference, reassessImpact: {} })

      const quote = await getQuote({ server: getServer(), reference })
      expect(response.statusCode).toBe(200)
      expect(quote.commitmentCertificateCreatedAt).not.toBeNull()
    })

    it('should return no impact assessment while the re-assessment is pending', async () => {
      const reference = await createQuoteWithResults()

      await complete({ reference, reassessImpact: {} })

      const { edps } = await getQuote({ server: getServer(), reference })
      expect(edps[0]).toMatchObject({ impact: null, catchments: null })
    })

    it('should return the new impact assessment once the re-assessment arrives', async () => {
      const reference = await createQuoteWithResults()
      await complete({ reference, reassessImpact: {} })

      await sendImpactAssessment({ server: getServer(), reference })

      const { edps } = await getQuote({ server: getServer(), reference })
      expect(edps[0].impact).toEqual(validEdpsPayload.edps[0].impact)
    })

    it('should return 400 and save nothing when an uploaded boundary has no file name', async () => {
      const reference = await createReference()
      const { boundaryFilename: _, ...noFilename } = newBoundary

      const response = await complete({
        reference,
        reassessImpact: { boundary: noFilename }
      })

      const quote = await getQuote({ server: getServer(), reference })
      expect(response.statusCode).toBe(400)
      expect(quote.commitmentCertificateCreatedAt).toBeNull()
    })

    it('should return 400 when the boundary file name has unsafe characters', async () => {
      const reference = await createReference()

      const response = await complete({
        reference,
        reassessImpact: {
          boundary: { ...newBoundary, boundaryFilename: HOSTILE_FILENAMES[0] }
        }
      })

      expect(response.statusCode).toBe(400)
    })
  })
})
