import { audit } from '@defra/cdp-auditing'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { auditActions } from '../../test-utils/fixtures/auditActions.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import {
  anotherEdp,
  changedImpact,
  legacyEdpsPayload,
  quoteLevyStoredAmounts,
  unknownReference,
  validEdpsPayload,
  validImpactCallback
} from '../../test-utils/fixtures/quotePayloads.js'
import {
  createQuotePastItsEmail,
  getImpactRequestTimes,
  getImpactRows,
  getLevyRows,
  getQuote,
  sendCommitmentCertificateRequest,
  sendImpactAssessment,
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

  /**
   * Creates a quote and forgets the quote results email it sends.
   * @param {Partial<typeof import('../../test-utils/fixtures/quotePayloads.js').validQuotePayload>} [overrides] - quote payload fields to override
   * @returns {Promise<string>} the quote's reference
   */
  const createQuoteReference = (overrides) =>
    createQuotePastItsEmail({ server: getServer(), notifySendEmail, overrides })

  const patch = ({ reference, payload }) =>
    sendPatchRequest({ server: getServer(), reference, payload })

  it('should save one impact assessment row per EDP with the full output, and return it from the get quote endpoint', async () => {
    const reference = await createQuoteReference()

    const response = await sendImpactAssessment({
      server: getServer(),
      reference
    })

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

    await sendImpactAssessment({ server: getServer(), reference })

    expect(await getLevyRows({ server: getServer(), reference })).toEqual([
      expect.objectContaining({ journey: 'quote' })
    ])
  })

  it('should send no email', async () => {
    const reference = await createQuoteReference()

    await sendImpactAssessment({ server: getServer(), reference })

    expect(notifySendEmail).not.toHaveBeenCalled()
  })

  it('should replace the totals of an EDP that is assessed again, keeping one row for it', async () => {
    const reference = await createQuoteReference()
    await sendImpactAssessment({ server: getServer(), reference })

    await sendImpactAssessment({
      server: getServer(),
      reference,
      edps: [{ ...validEdp, impact: changedImpact }]
    })

    const rows = await getImpactRows({ server: getServer(), reference })
    expect(rows).toHaveLength(1)
    expect(rows[0].impact).toEqual(changedImpact)
  })

  it('should delete the row of an EDP the assessment no longer returns', async () => {
    const reference = await createQuoteReference()
    await sendImpactAssessment({ server: getServer(), reference })
    await sendImpactAssessment({
      server: getServer(),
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

    await sendImpactAssessment({ server: getServer(), reference })

    const times = await getImpactRequestTimes({
      server: getServer(),
      reference
    })
    expect(times.impact_assessed_request_at).toEqual(times.impact_requested_at)
  })

  it('should save the impact for a quote with no request time, as one created before the time was kept', async () => {
    const reference = await createQuoteReference()
    await getServer().pg.query(
      'UPDATE quotes SET impact_requested_at = NULL WHERE reference = $1',
      [reference]
    )

    const response = await patch({ reference, payload: validImpactCallback })

    expect(response.statusCode).toBe(200)
    expect(await getImpactRows({ server: getServer(), reference })).toEqual([
      expect.objectContaining({ edp_id: validEdp.edpId })
    ])
    expect(
      await getImpactRequestTimes({ server: getServer(), reference })
    ).toEqual(
      expect.objectContaining({
        impact_requested_at: null,
        impact_assessed_request_at: new Date(
          validImpactCallback.impactRequestedAt
        )
      })
    )
  })

  it('should return 400 and change nothing for a callback with no echoed time', async () => {
    const reference = await createQuoteReference()

    const response = await patch({ reference, payload: validEdpsPayload })

    expect(response.statusCode).toBe(400)
    expect(
      await getImpactRows({ server: getServer(), reference })
    ).toHaveLength(0)
  })

  it('should change nothing and still return 200 for a callback a later request has overtaken', async () => {
    const reference = await createQuoteReference()
    await sendImpactAssessment({ server: getServer(), reference })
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

  it('should return 400 and keep the saved levy for a callback that still sends the levy and the EDP start date', async () => {
    const reference = await createQuoteReference()
    const { impact_requested_at: impactRequestedAt } =
      await getImpactRequestTimes({ server: getServer(), reference })

    const response = await patch({
      reference,
      payload: { ...legacyEdpsPayload, impactRequestedAt }
    })

    expect(response.statusCode).toBe(400)
    const { edps } = await getQuote({ server: getServer(), reference })
    expect(edps[0].levyGbp.amountExcludingVat).toBe(
      quoteLevyStoredAmounts.provisionalAmount
    )
    expect(await getLevyRows({ server: getServer(), reference })).toHaveLength(
      1
    )
  })

  describe('after the commitment certificate', () => {
    it('should keep the agreed levy as the latest levy and send no email', async () => {
      const reference = await createQuoteReference()
      await sendCommitmentCertificateRequest({ server: getServer(), reference })
      notifySendEmail.mockClear()

      await sendImpactAssessment({ server: getServer(), reference })

      expect(notifySendEmail).not.toHaveBeenCalled()
      const levyRows = await getLevyRows({ server: getServer(), reference })
      expect(levyRows.at(-1)).toEqual(
        expect.objectContaining({ journey: 'request_to_use' })
      )
      expect(levyRows).toHaveLength(2)
    })
  })

  it('should return 404 when the quote reference does not exist', async () => {
    const response = await patch({
      reference: unknownReference,
      payload: validImpactCallback
    })

    expect(response.statusCode).toBe(404)
  })

  it('should audit the update-quote event with only the reference and the assessed EDPs', async () => {
    const reference = await createQuoteReference()

    await sendImpactAssessment({ server: getServer(), reference })

    expect(vi.mocked(audit)).toHaveBeenCalledWith({
      event: {
        category: 'quote',
        action: auditActions.updateQuote,
        actor: { type: 'impact-assessor' }
      },
      context: { internal: false, quote: { reference, edps: [auditedEdp] } }
    })
  })

  it('should audit the update-quote event flagged internal when the quote has analytics and audit turned off', async () => {
    const reference = await createQuoteReference({
      disableAnalyticsAudit: true
    })

    await sendImpactAssessment({ server: getServer(), reference })

    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({
        event: expect.objectContaining({ action: auditActions.updateQuote }),
        context: expect.objectContaining({ internal: true })
      })
    )
  })

  it("should not audit the developer's personal details for a callback after the commitment certificate", async () => {
    const reference = await createQuoteReference()
    await sendCommitmentCertificateRequest({ server: getServer(), reference })
    vi.mocked(audit).mockClear()

    await sendImpactAssessment({ server: getServer(), reference })

    expect(vi.mocked(audit)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(audit).mock.calls[0][0].context).toEqual({
      internal: false,
      quote: { reference, edps: [auditedEdp] }
    })
  })

  it('should return 400 when edps is missing', async () => {
    const reference = await createQuoteReference()
    const { impact_requested_at: impactRequestedAt } =
      await getImpactRequestTimes({ server: getServer(), reference })

    const response = await patch({ reference, payload: { impactRequestedAt } })

    expect(response.statusCode).toBe(400)
    expect(response.result.message).toBe('"edps" is required')
  })

  it('should return 400 and keep the saved impact when edps is empty', async () => {
    const reference = await createQuoteReference()
    await sendImpactAssessment({ server: getServer(), reference })
    const { impact_requested_at: impactRequestedAt } =
      await getImpactRequestTimes({ server: getServer(), reference })

    const response = await patch({
      reference,
      payload: { edps: [], impactRequestedAt }
    })

    expect(response.statusCode).toBe(400)
    expect(response.result.message).toBe('"edps" must contain at least 1 items')
    expect(
      await getImpactRows({ server: getServer(), reference })
    ).toHaveLength(1)
  })

  it('should return 400 when the reference format is invalid', async () => {
    const response = await patch({
      reference: 'INVALID',
      payload: validImpactCallback
    })

    expect(response.statusCode).toBe(400)
  })

  it('should keep one row per EDP when duplicate callbacks race for the same quote', async () => {
    const reference = await createQuoteReference()

    await Promise.all([
      sendImpactAssessment({ server: getServer(), reference }),
      sendImpactAssessment({ server: getServer(), reference })
    ])

    expect(
      await getImpactRows({ server: getServer(), reference })
    ).toHaveLength(1)
  })
})
