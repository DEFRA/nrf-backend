import { audit } from '@defra/cdp-auditing'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { statusCodes } from '../../common/constants/status-codes.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import {
  validEdpsPayload,
  levyCalculationHistory,
  underMinimumLevyEdpsPayload,
  unknownReference
} from '../../test-utils/fixtures/quotePayloads.js'
import {
  createQuote,
  getAccessTokenRowsForReference,
  getEmailNotificationRowsForReference,
  getQuote,
  linkUrlsFromEmailContent,
  sendPatchRequest
} from '../../test-utils/quote-request-helpers.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

setupImpactAssessorMswServer()

describe('Patch quote endpoint', () => {
  const getServer = setupTestServer()
  let notifySendEmail

  beforeEach(() => {
    notifySendEmail = mockNotifyClient()
  })

  it('should return 200 when EDP results are saved successfully', async () => {
    const postResponse = await createQuote(getServer())
    const { reference } = JSON.parse(postResponse.payload)

    const response = await sendPatchRequest({
      server: getServer(),
      reference,
      payload: validEdpsPayload
    })

    expect(response.statusCode).toBe(statusCodes.ok)
  })

  it('should send a quote email', async () => {
    const postResponse = await createQuote(getServer())
    const { reference } = JSON.parse(postResponse.payload)

    await sendPatchRequest({
      server: getServer(),
      reference,
      payload: validEdpsPayload
    })

    expect(notifySendEmail).toHaveBeenCalled()
  })

  it('should email the provisional amount and a £0 inflation-adjusted amount when the levy is under £50', async () => {
    const { reference } = JSON.parse((await createQuote(getServer())).payload)

    await sendPatchRequest({
      server: getServer(),
      reference,
      payload: underMinimumLevyEdpsPayload
    })

    const { content } = notifySendEmail.mock.calls[0][2].personalisation
    expect(content).toContain(
      '### Provisional nature restoration levy amount: £49.99 (plus VAT)'
    )
    expect(content).toContain(
      '### Inflation-adjusted nature restoration levy amount: £0 (plus VAT)'
    )
  })

  it('should link to the request to use journey in the email, without a token', async () => {
    const postResponse = await createQuote(getServer())
    const { reference } = JSON.parse(postResponse.payload)

    await sendPatchRequest({
      server: getServer(),
      reference,
      payload: validEdpsPayload
    })

    const emailOptions = notifySendEmail.mock.calls[0][2]
    const requestToUseLink = linkUrlsFromEmailContent(
      emailOptions.personalisation.content
    ).find((url) => url.includes('/request-to-use/enter-nrl-reference'))
    expect(requestToUseLink).toMatch(
      new RegExp(
        `/request-to-use/enter-nrl-reference\\?nrlReference=${reference}$`
      )
    )
    const tokenRows = await getAccessTokenRowsForReference({
      server: getServer(),
      reference
    })
    expect(tokenRows).toHaveLength(0)
  })

  it('should expose the email send date from the recorded notification', async () => {
    const postResponse = await createQuote(getServer())
    const { reference } = JSON.parse(postResponse.payload)

    await sendPatchRequest({
      server: getServer(),
      reference,
      payload: validEdpsPayload
    })

    const { email } = await getQuote({ server: getServer(), reference })

    expect(email.sendRequestAt).not.toBeNull()
    expect(new Date(email.sendRequestAt).getTime()).not.toBeNaN()
  })

  it('should record the Notify notification id so its status can be polled', async () => {
    const postResponse = await createQuote(getServer())
    const { reference } = JSON.parse(postResponse.payload)

    await sendPatchRequest({
      server: getServer(),
      reference,
      payload: validEdpsPayload
    })

    const rows = await getEmailNotificationRowsForReference({
      server: getServer(),
      reference
    })

    expect(rows).toHaveLength(1)
    expect(rows[0].email_type).toBe('quote_results')
    expect(rows[0].notification_id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    )
    expect(rows[0].notify_send_status).toBeNull()
  })

  it('should return the saved EDPs when the quote is retrieved after patching', async () => {
    const postResponse = await createQuote(getServer())
    const { reference } = JSON.parse(postResponse.payload)

    await sendPatchRequest({
      server: getServer(),
      reference,
      payload: validEdpsPayload
    })

    const { edps, levyGbp } = await getQuote({ server: getServer(), reference })

    expect(edps).toEqual([
      {
        edpId: 123,
        edpName: 'Norfolk Fens east',
        edpStartDate: '2026-01-01',
        impact: {
          nitrogenTotal: {
            amount: 80,
            unit: 'mg/I TP',
            band: { min: 1, max: 3 }
          },
          phosphorusTotal: {
            amount: 60,
            unit: 'mg/I TP',
            band: { min: 1, max: 4 }
          }
        },
        catchments: [
          {
            label: 'Broads SAC',
            catchmentId: '27',
            catchmentOverlapPercentage: 67.4
          },
          {
            label: 'River Wensum SAC',
            catchmentId: '29',
            catchmentOverlapPercentage: 32.6
          }
        ],
        levyGbp: {
          amountExcludingVat: '1000.00',
          amountInflationAdjusted: '1122.00',
          baseAmount: '1000.00',
          modelVersion: 1,
          journey: 'quote',
          createdAt: expect.any(String),
          calculatedAt: '2026-09-14T10:30:15.000Z',
          originalBaseAmount: '26750.00',
          baseChargePerUnit: '2675.00',
          originalBaseChargePerUnit: '2675.00',
          units: 10
        },
        previousLevyCalculations: []
      }
    ])
    expect(levyGbp).toEqual({
      levyAmountExcludingVat: 1000,
      levyAmountInflationAdjusted: 1122
    })
  })

  it('should return 404 when the quote reference does not exist', async () => {
    const response = await sendPatchRequest({
      server: getServer(),
      reference: unknownReference,
      payload: validEdpsPayload
    })

    expect(response.statusCode).toBe(statusCodes.notFound)
  })

  it('should audit the update-quote event with the fully updated quote', async () => {
    const postResponse = await createQuote(getServer())
    const { reference } = JSON.parse(postResponse.payload)

    await sendPatchRequest({
      server: getServer(),
      reference,
      payload: validEdpsPayload
    })

    expect(vi.mocked(audit)).toHaveBeenCalledWith(
      expect.objectContaining({
        event: {
          category: 'quote',
          action: 'update-quote',
          actor: { type: 'impact-assessor' }
        },
        context: {
          quote: expect.objectContaining({
            reference,
            edps: expect.arrayContaining([
              expect.objectContaining({
                edpId: validEdpsPayload.edps[0].edpId,
                catchments: validEdpsPayload.edps[0].catchments
              })
            ])
          })
        }
      })
    )
  })

  it('should return 400 when edps is missing', async () => {
    const postResponse = await createQuote(getServer())
    const { reference } = JSON.parse(postResponse.payload)

    const response = await sendPatchRequest({
      server: getServer(),
      reference,
      payload: {}
    })

    expect(response.statusCode).toBe(statusCodes.badRequest)
  })

  it('should return 400 when the reference format is invalid', async () => {
    const response = await sendPatchRequest({
      server: getServer(),
      reference: 'INVALID',
      payload: validEdpsPayload
    })

    expect(response.statusCode).toBe(statusCodes.badRequest)
  })

  describe('when duplicate PATCH callbacks race for the same reference', () => {
    it('sends only one email', async () => {
      const postResponse = await createQuote(getServer())
      const { reference } = JSON.parse(postResponse.payload)

      await Promise.all([
        sendPatchRequest({
          server: getServer(),
          reference,
          payload: validEdpsPayload
        }),
        sendPatchRequest({
          server: getServer(),
          reference,
          payload: validEdpsPayload
        })
      ])

      expect(notifySendEmail).toHaveBeenCalledTimes(1)
    })
  })

  describe('when a second PATCH request is sent for the same reference', () => {
    it('should not send an email when no EDP fields have changed', async () => {
      const postResponse = await createQuote(getServer())
      const { reference } = JSON.parse(postResponse.payload)

      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: validEdpsPayload
      })
      notifySendEmail.mockClear()

      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: validEdpsPayload
      })

      expect(notifySendEmail).not.toHaveBeenCalled()
    })

    it('should send an email when an EDP field has changed', async () => {
      const postResponse = await createQuote(getServer())
      const { reference } = JSON.parse(postResponse.payload)

      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: validEdpsPayload
      })
      notifySendEmail.mockClear()

      const updatedPayload = {
        edps: [
          {
            ...validEdpsPayload.edps[0],
            levyGbp: {
              ...validEdpsPayload.edps[0].levyGbp,
              amountInflationAdjusted: 150
            }
          }
        ]
      }

      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: updatedPayload
      })

      expect(notifySendEmail).toHaveBeenCalled()
    })

    it('should update the email sent date when an EDP field has changed', async () => {
      const postResponse = await createQuote(getServer())
      const { reference } = JSON.parse(postResponse.payload)

      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: validEdpsPayload
      })

      const firstSentAt = (await getQuote({ server: getServer(), reference }))
        .email.sendRequestAt

      const updatedPayload = {
        edps: [
          {
            ...validEdpsPayload.edps[0],
            levyGbp: {
              ...validEdpsPayload.edps[0].levyGbp,
              amountInflationAdjusted: 150
            }
          }
        ]
      }

      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: updatedPayload
      })

      const secondSentAt = (await getQuote({ server: getServer(), reference }))
        .email.sendRequestAt

      expect(secondSentAt).not.toBeNull()
      expect(new Date(secondSentAt).getTime()).not.toBeNaN()
      expect(secondSentAt).not.toBe(firstSentAt)
    })

    it('should not update the email sent date when no EDP fields have changed', async () => {
      const postResponse = await createQuote(getServer())
      const { reference } = JSON.parse(postResponse.payload)

      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: validEdpsPayload
      })

      const firstSentAt = (await getQuote({ server: getServer(), reference }))
        .email.sendRequestAt

      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: validEdpsPayload
      })

      const secondSentAt = (await getQuote({ server: getServer(), reference }))
        .email.sendRequestAt

      expect(secondSentAt).toBe(firstSentAt)
    })
  })

  describe('levy calculation history', () => {
    const payloadWithHistory = (levyGbp = {}) => ({
      edps: [
        {
          ...validEdpsPayload.edps[0],
          levyGbp: {
            ...validEdpsPayload.edps[0].levyGbp,
            ...levyCalculationHistory,
            ...levyGbp
          }
        }
      ]
    })

    it('should record the calculation fields and the journey with the first results', async () => {
      const { reference } = JSON.parse((await createQuote(getServer())).payload)

      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: payloadWithHistory()
      })

      const { edps } = await getQuote({ server: getServer(), reference })
      expect(edps[0].levyGbp).toMatchObject({
        journey: 'quote',
        calculatedAt: '2026-09-14T10:30:15.000Z',
        amountExcludingVat: '1000.00',
        amountInflationAdjusted: '1122.00',
        originalBaseAmount: '26750.00',
        baseChargePerUnit: '2675.00',
        units: 10
      })
      expect(edps[0].previousLevyCalculations).toEqual([])
    })

    it('should keep the earlier calculation when the levy changes', async () => {
      const { reference } = JSON.parse((await createQuote(getServer())).payload)
      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: payloadWithHistory()
      })

      await sendPatchRequest({
        server: getServer(),
        reference,
        payload: payloadWithHistory({
          amountExcludingVat: 2000,
          amountInflationAdjusted: 2000,
          baseAmount: 2000
        })
      })

      const { edps } = await getQuote({ server: getServer(), reference })
      expect(edps[0].levyGbp.amountExcludingVat).toBe('2000.00')
      expect(edps[0].previousLevyCalculations).toEqual([
        expect.objectContaining({
          journey: 'quote',
          provisionalAmount: '1000.00',
          baseChargePerUnit: '2675.00',
          units: 10
        })
      ])
    })

    it('should reject a malformed calculation field', async () => {
      const { reference } = JSON.parse((await createQuote(getServer())).payload)

      const response = await sendPatchRequest({
        server: getServer(),
        reference,
        payload: payloadWithHistory({ units: 0 })
      })

      expect(response.statusCode).toBe(400)
    })
  })
})
