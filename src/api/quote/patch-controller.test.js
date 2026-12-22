import { audit } from '@defra/cdp-auditing'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import {
  anotherEdp,
  changedImpact,
  legacyEdpsPayload,
  quoteLevyStoredAmounts,
  unknownReference,
  validEdpsPayload
} from '../../test-utils/fixtures/quotePayloads.js'
import {
  createQuotePastItsEmail,
  getImpactRequestTimes,
  getImpactRows,
  getLevyRows,
  getQuote,
  sendCommitmentCertificateRequest,
  sendPatchRequest
} from '../../test-utils/quote-request-helpers.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

const ONE_MINUTE_MS = 60_000

const [validEdp] = validEdpsPayload.edps
const { fullOutput: _, ...auditedEdp } = validEdp

setupImpactAssessorMswServer()

describe('Patch quote endpoint', () => {
  const getServer = setupTestServer()
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
  })

  const createQuoteReference = () =>
    createQuotePastItsEmail({ server: getServer(), notifySendEmail })

  /**
   * @param {object} params
   * @param {string} params.reference
   * @param {Record<string, unknown>} [params.payload] - the callback body; by default a valid assessment
   */
  const patch = ({ reference, payload = validEdpsPayload }) =>
    sendPatchRequest({ server: getServer(), reference, payload })

  /**
   * The callback for the quote's latest impact assessment request, echoing
   * its time as the impact assessor does.
   * @param {object} params
   * @param {string} params.reference
   * @param {import('../../services/db/quote_edp_impacts/queries.js').EdpImpactAssessment[]} [params.edps]
   */
  const patchEchoingRequest = async ({ reference, edps = [validEdp] }) => {
    const { impact_requested_at: impactRequestedAt } =
      await getImpactRequestTimes({ server: getServer(), reference })
    return patch({
      reference,
      payload: { edps, impactRequestedAt: impactRequestedAt.toISOString() }
    })
  }

  it('should save one impact assessment row per EDP with the full output, and return it from the get quote endpoint', async () => {
    const reference = await createQuoteReference()

    const response = await patchEchoingRequest({ reference })

    expect(response.statusCode).toBe(200)
    expect(await getImpactRows({ server: getServer(), reference })).toEqual([
      {
        edp_id: validEdp.edpId,
        edp_name: validEdp.edpName,
        impact: validEdp.impact,
        catchments: validEdp.catchments,
        full_output: validEdp.fullOutput,
        assessed_at: expect.any(Date)
      }
    ])
    const { edps } = await getQuote({ server: getServer(), reference })
    expect(edps).toEqual([
      expect.objectContaining({
        edpId: validEdp.edpId,
        impact: validEdp.impact,
        catchments: validEdp.catchments
      })
    ])
  })

  it('should add no levy history row', async () => {
    const reference = await createQuoteReference()

    await patchEchoingRequest({ reference })

    expect(await getLevyRows({ server: getServer(), reference })).toEqual([
      expect.objectContaining({ journey: 'quote' })
    ])
  })

  it('should send no email', async () => {
    const reference = await createQuoteReference()

    await patchEchoingRequest({ reference })

    expect(notifySendEmail).not.toHaveBeenCalled()
  })

  it('should replace the totals of an EDP that is assessed again, keeping one row for it', async () => {
    const reference = await createQuoteReference()
    await patchEchoingRequest({ reference })

    await patchEchoingRequest({
      reference,
      edps: [{ ...validEdp, impact: changedImpact }]
    })

    const rows = await getImpactRows({ server: getServer(), reference })
    expect(rows).toHaveLength(1)
    expect(rows[0].impact).toEqual(changedImpact)
  })

  it('should delete the row of an EDP the assessment no longer returns', async () => {
    const reference = await createQuoteReference()
    await patchEchoingRequest({ reference })
    await patchEchoingRequest({
      reference,
      edps: [{ ...validEdp, ...anotherEdp }]
    })

    expect(
      (await getImpactRows({ server: getServer(), reference })).map(
        (row) => row.edp_id
      )
    ).toEqual([anotherEdp.edpId])
  })

  it('should record the echoed request time as the request the assessment answers', async () => {
    const reference = await createQuoteReference()

    await patchEchoingRequest({ reference })

    const times = await getImpactRequestTimes({
      server: getServer(),
      reference
    })
    expect(times.impact_assessed_request_at).toEqual(times.impact_requested_at)
  })

  it('should take a callback with no echoed time to answer the latest request', async () => {
    const reference = await createQuoteReference()

    await patch({ reference })

    const times = await getImpactRequestTimes({
      server: getServer(),
      reference
    })
    expect(times.impact_assessed_request_at).toEqual(times.impact_requested_at)
    expect(
      await getImpactRows({ server: getServer(), reference })
    ).toHaveLength(1)
  })

  it('should change nothing and still return 200 for a callback a later request has overtaken', async () => {
    const reference = await createQuoteReference()
    await patchEchoingRequest({ reference })
    const before = await getImpactRequestTimes({
      server: getServer(),
      reference
    })
    const earlier = new Date(
      before.impact_requested_at.getTime() - ONE_MINUTE_MS
    )

    const response = await patch({
      reference,
      payload: {
        edps: [{ ...validEdp, impact: changedImpact }],
        impactRequestedAt: earlier.toISOString()
      }
    })

    expect(response.statusCode).toBe(200)
    const [row] = await getImpactRows({ server: getServer(), reference })
    expect(row.impact).toEqual(validEdp.impact)
    expect(
      await getImpactRequestTimes({ server: getServer(), reference })
    ).toEqual(before)
  })

  it('should accept a callback that still sends the levy and the EDP start date, and ignore them', async () => {
    const reference = await createQuoteReference()

    const response = await patch({ reference, payload: legacyEdpsPayload })

    expect(response.statusCode).toBe(200)
    const { edps } = await getQuote({ server: getServer(), reference })
    expect(edps[0].levyGbp.amountExcludingVat).toBe(
      quoteLevyStoredAmounts.provisionalAmount
    )
    expect(edps[0]).not.toHaveProperty('edpStartDate')
    expect(await getLevyRows({ server: getServer(), reference })).toHaveLength(
      1
    )
  })

  describe('after the commitment certificate', () => {
    it('should keep the agreed levy as the latest levy and send no email', async () => {
      const reference = await createQuoteReference()
      await sendCommitmentCertificateRequest({ server: getServer(), reference })
      notifySendEmail.mockClear()

      await patch({ reference })

      expect(notifySendEmail).not.toHaveBeenCalled()
      const levyRows = await getLevyRows({ server: getServer(), reference })
      expect(levyRows.at(-1)).toEqual(
        expect.objectContaining({ journey: 'request_to_use' })
      )
      expect(levyRows).toHaveLength(2)
    })
  })

  it('should return 404 when the quote reference does not exist', async () => {
    const response = await patch({ reference: unknownReference })

    expect(response.statusCode).toBe(404)
  })

  it('should audit the update-quote event with only the reference and the assessed EDPs', async () => {
    const reference = await createQuoteReference()

    await patchEchoingRequest({ reference })

    expect(vi.mocked(audit)).toHaveBeenCalledWith({
      event: {
        category: 'quote',
        action: 'update-quote',
        actor: { type: 'impact-assessor' }
      },
      context: { quote: { reference, edps: [auditedEdp] } }
    })
  })

  it("should not audit the developer's personal details for a callback after the commitment certificate", async () => {
    const reference = await createQuoteReference()
    await sendCommitmentCertificateRequest({ server: getServer(), reference })
    vi.mocked(audit).mockClear()

    await patchEchoingRequest({ reference })

    expect(vi.mocked(audit)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(audit).mock.calls[0][0].context).toEqual({
      quote: { reference, edps: [auditedEdp] }
    })
  })

  it('should return 400 when edps is missing', async () => {
    const reference = await createQuoteReference()

    const response = await patch({ reference, payload: {} })

    expect(response.statusCode).toBe(400)
  })

  it('should return 400 when the reference format is invalid', async () => {
    const response = await patch({ reference: 'INVALID' })

    expect(response.statusCode).toBe(400)
  })

  it('should keep one row per EDP when duplicate callbacks race for the same quote', async () => {
    const reference = await createQuoteReference()

    await Promise.all([patch({ reference }), patch({ reference })])

    expect(
      await getImpactRows({ server: getServer(), reference })
    ).toHaveLength(1)
  })
})
