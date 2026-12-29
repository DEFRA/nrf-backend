import { audit } from '@defra/cdp-auditing'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import { publishEvent } from '../../services/sns/publish-event.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'
import {
  mockEdpLookup,
  uniqueEdpId
} from '../../test-utils/capacity-test-helpers.js'
import {
  amendedUnits,
  betweenOriginalAndAmendedUnits,
  capacityOutcome,
  heldUnits,
  levyAmendment,
  originalUnits,
  remainingUnits,
  secondAmendedUnits,
  testEdpCapacity,
  unheldUnits
} from '../../test-utils/fixtures/capacity.js'
import { commitmentLevy } from '../../test-utils/fixtures/quotePayloads.js'
import {
  commitAmendedDevelopment,
  commitUnits,
  createCommittedQuote,
  createQuoteWithEdps,
  createQuoteWithEdpsPastItsEmail,
  getCapacityHeld,
  getLevyRows,
  getQuote,
  getUserRowsByDefraId,
  sendCommitmentCertificateRequest,
  submitNewQuote,
  uniqueUserCommitmentCertificatePayload
} from '../../test-utils/quote-request-helpers.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

describe('Commitment certificate capacity', () => {
  const getServer = setupTestServer()
  const mswServer = setupImpactAssessorMswServer()
  let server
  let notifySendEmail
  let edpId

  beforeEach(() => {
    server = getServer()
    notifySendEmail = mockNotifyClient()
    edpId = uniqueEdpId()
  })

  /** @param {number} capacity the units the test's EDP can commit to in total */
  const setCapacity = (capacity) => mockEdpLookup({ mswServer, capacity })

  const unitsHeld = async () =>
    (await getCapacityHeld({ server, edpId })).body.capacityHeld

  /** @param {import('../../test-utils/quote-request-helpers.js').CommitmentAnswers} answers */
  const submit = (answers) => submitNewQuote({ server, edpId, ...answers })

  /**
   * @param {import('../../test-utils/quote-request-helpers.js').CommitmentAnswers} answers
   * @returns {Promise<string>} the committed quote's reference
   */
  const commit = (answers) =>
    createCommittedQuote({ server, edpId, ...answers })

  const accepted = expect.objectContaining({ statusCode: 200 })
  const refused = { statusCode: 422, outcome: capacityOutcome.notEnough }

  it.each([
    ['accept units equal to', unheldUnits, accepted, 0],
    ['refuse more units than', unheldUnits + 1, refused, unheldUnits]
  ])(
    'should %s the remaining capacity',
    async (_, units, expected, remaining) => {
      setCapacity(testEdpCapacity)
      await commit({ units: heldUnits })

      expect(await submit({ units })).toEqual(expected)
      expect(testEdpCapacity - (await unitsHeld())).toBe(remaining)
    }
  )

  describe('for an amendment when some units remain', () => {
    const capacity = originalUnits + remainingUnits
    let amendment

    beforeEach(async () => {
      setCapacity(capacity)
      const originalNrlReference = await commit({ units: originalUnits })
      amendment = { ...levyAmendment, originalNrlReference }
    })

    it.each([
      [
        'accept added units that fit',
        amendedUnits,
        accepted,
        capacity - amendedUnits
      ],
      [
        'refuse added units that do not fit',
        capacity + 1,
        refused,
        remainingUnits
      ],
      ['accept no added units', originalUnits, accepted, remainingUnits]
    ])('should %s', async (_, units, expected, remaining) => {
      expect(await submit({ units, amendment })).toEqual(expected)
      expect(capacity - (await unitsHeld())).toBe(remaining)
    })

    it('should compare all the units when the request is no longer an amendment', async () => {
      expect(await submit({ units: amendedUnits })).toEqual(refused)
      expect(capacity - (await unitsHeld())).toBe(remainingUnits)
    })
  })

  describe('for a development that has already been amended', () => {
    const addedUnits = secondAmendedUnits - amendedUnits
    let references

    beforeEach(async () => {
      references = await commitAmendedDevelopment({ server, edpId })
    })

    it.each([
      ['accept', 'original', addedUnits, accepted, secondAmendedUnits],
      ['accept', 'firstAmendment', addedUnits, accepted, secondAmendedUnits],
      ['refuse', 'original', addedUnits - 1, refused, amendedUnits],
      ['refuse', 'firstAmendment', addedUnits - 1, refused, amendedUnits]
    ])(
      'should %s a second amendment that names the %s when %i units remain',
      async (_, named, remaining, expected, held) => {
        setCapacity(amendedUnits + remaining)

        expect(
          await submit({
            units: secondAmendedUnits,
            amendment: {
              ...levyAmendment,
              originalNrlReference: references[named]
            }
          })
        ).toEqual(expected)
        expect(await unitsHeld()).toBe(held)
      }
    )

    it("should save the original's reference when a second amendment names the first", async () => {
      const reference = await commit({
        units: secondAmendedUnits,
        amendment: {
          ...levyAmendment,
          originalNrlReference: references.firstAmendment
        }
      })

      const { amendment } = await getQuote({ server, reference })
      expect(amendment.originalNrlReference).toBe(references.original)
    })

    it('should accept fewer units than the first amendment with no capacity left and hold no more', async () => {
      setCapacity(amendedUnits)

      expect(
        await submit({
          units: betweenOriginalAndAmendedUnits,
          amendment: {
            ...levyAmendment,
            originalNrlReference: references.original
          }
        })
      ).toEqual(accepted)
      expect(await unitsHeld()).toBe(amendedUnits)
    })
  })

  describe('when users compete for the last 100 units', () => {
    const capacity = 100

    beforeEach(() => {
      setCapacity(capacity)
    })

    it('should accept the first request and refuse the second', async () => {
      expect(await submit({ units: 80 })).toEqual(accepted)
      expect(await submit({ units: 50 })).toEqual(refused)
      expect(capacity - (await unitsHeld())).toBe(20)
    })

    // Two requests alone rarely overlap enough to need the EDP's lock
    it('should accept exactly one of several requests that arrive together', async () => {
      const competing = await Promise.all(
        [80, 70, 60, 55].map(async (units) => ({
          reference: await createQuoteWithEdps(server),
          units
        }))
      )

      const responses = await Promise.all(
        competing.map((answers) => commitUnits({ server, edpId, ...answers }))
      )

      const winners = competing.filter(
        (_, index) => responses[index].statusCode === 200
      )
      const refusals = responses.filter(({ statusCode }) => statusCode === 422)
      expect(winners).toHaveLength(1)
      expect(refusals).toHaveLength(competing.length - 1)
      expect(await unitsHeld()).toBe(winners[0].units)
    })

    it('should answer a repeat of the request that took the last units with 409', async () => {
      const reference = await commit({ units: capacity })

      const response = await commitUnits({
        server,
        reference,
        units: capacity,
        edpId
      })

      expect(response.statusCode).toBe(409)
      expect(await unitsHeld()).toBe(capacity)
    })
  })

  it('should save and send nothing when there is not enough capacity', async () => {
    setCapacity(1)
    const reference = await createQuoteWithEdpsPastItsEmail({
      server,
      notifySendEmail
    })
    const before = await getQuote({ server, reference })
    publishEvent.mockClear()
    audit.mockClear()
    const payload = uniqueUserCommitmentCertificatePayload({
      levy: { ...commitmentLevy, edpId },
      reassessImpact: {}
    })

    const response = await sendCommitmentCertificateRequest({
      server,
      reference,
      payload
    })

    expect(response.statusCode).toBe(422)
    expect(await getQuote({ server, reference })).toEqual(before)
    expect(await getLevyRows({ server, reference })).toHaveLength(1)
    expect(
      await getUserRowsByDefraId({ server, defraId: payload.user.defraId })
    ).toEqual([])
    expect(notifySendEmail).not.toHaveBeenCalled()
    expect(publishEvent).not.toHaveBeenCalled()
    expect(audit).not.toHaveBeenCalled()
  })

  it.each([
    [404, 404],
    [502, 500]
  ])(
    'should return %i and create no certificate when the EDP lookup returns %i',
    async (expectedStatus, lookupStatus) => {
      mockEdpLookup({ mswServer, status: lookupStatus })
      const reference = await createQuoteWithEdps(server)

      const response = await commitUnits({
        server,
        reference,
        units: 1,
        edpId
      })

      const quote = await getQuote({ server, reference })
      expect(response.statusCode).toBe(expectedStatus)
      expect(quote.commitmentCertificateCreatedAt).toBeNull()
    }
  )
})
