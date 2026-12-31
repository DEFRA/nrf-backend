import { setupTestServer } from '../../test-utils/setup-test-server.js'
import {
  createQuoteWithToken,
  hoursAgo,
  redeemToken,
  requestNewLink,
  sendRedeemTokenRequest
} from '../../test-utils/quote-request-helpers.js'
import { unknownReference } from '../../test-utils/fixtures/quotePayloads.js'
import { setupImpactAssessorMswServer } from '../../test-utils/impact-assessor-handlers.js'
import { mockPutMetric } from '../../test-utils/mock-aws-embedded-metrics.js'
import { enableMetrics } from '../../test-utils/enable-metrics.js'
import { countUnitAndResolution } from '../../test-utils/fixtures/metrics.js'

vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')
vi.mock(import('aws-embedded-metrics'), async (importOriginal) =>
  (
    await import('../../test-utils/mock-aws-embedded-metrics.js')
  ).mockAwsEmbeddedMetrics(importOriginal)
)

setupImpactAssessorMswServer()

const validStatus = 'valid'
const expiredStatus = 'expired'
const invalidStatus = 'invalid'
const unissuedToken = 'a-token-that-was-never-issued'

describe('Redeem quote token endpoint', () => {
  const getServer = setupTestServer()

  it('should accept a live token', async () => {
    const { reference, token } = await createQuoteWithToken({
      server: getServer()
    })

    expect(
      await redeemToken({ server: getServer(), reference, token })
    ).toEqual({ accessStatus: validStatus })
  })

  it('should only allow the token to be used once', async () => {
    const { reference, token } = await createQuoteWithToken({
      server: getServer()
    })

    const first = await redeemToken({ server: getServer(), reference, token })
    const second = await redeemToken({ server: getServer(), reference, token })

    expect(first.accessStatus).toBe(validStatus)
    expect(second.accessStatus).toBe(expiredStatus)
  })

  it('should accept the token only once when redeemed concurrently', async () => {
    const { reference, token } = await createQuoteWithToken({
      server: getServer()
    })

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        redeemToken({ server: getServer(), reference, token })
      )
    )

    const accepted = results.filter((r) => r.accessStatus === validStatus)
    expect(accepted).toHaveLength(1)
  })

  it('should report an expired token as expired', async () => {
    const { reference, token } = await createQuoteWithToken({
      server: getServer(),
      expiresAt: new Date(Date.now() - 1000).toISOString()
    })

    expect(
      await redeemToken({ server: getServer(), reference, token })
    ).toEqual({ accessStatus: expiredStatus })
  })

  it('should report a token that was never issued as invalid', async () => {
    const { reference } = await createQuoteWithToken({ server: getServer() })

    expect(
      await redeemToken({
        server: getServer(),
        reference,
        token: unissuedToken
      })
    ).toEqual({ accessStatus: invalidStatus })
  })

  it('should report a token for a different quote as invalid', async () => {
    const first = await createQuoteWithToken({ server: getServer() })
    const second = await createQuoteWithToken({ server: getServer() })

    expect(
      await redeemToken({
        server: getServer(),
        reference: second.reference,
        token: first.token
      })
    ).toEqual({ accessStatus: invalidStatus })
  })

  it('should report not_found for an unknown reference', async () => {
    expect(
      await redeemToken({
        server: getServer(),
        reference: unknownReference,
        token: 'any-token'
      })
    ).toEqual({ accessStatus: 'not_found' })
  })

  describe('counting clicks on links', () => {
    enableMetrics()

    const usedAt = (hours) => ({
      createdAt: hoursAgo(hours),
      redeemedAt: hoursAgo(hours)
    })
    const expiredClick = 'expiredLinkClicked'
    const usedClick = 'alreadyUsedLinkClicked'
    const staleClick = 'staleLinkClicked'

    it.each([
      ['a live link', {}, false, validStatus, []],
      [
        'an unused link sent 25 hours ago',
        { createdAt: hoursAgo(25) },
        false,
        expiredStatus,
        [expiredClick]
      ],
      [
        'a link used 23 hours ago',
        usedAt(23),
        false,
        expiredStatus,
        [usedClick]
      ],
      [
        'a link used 25 hours ago',
        usedAt(25),
        false,
        expiredStatus,
        [expiredClick, usedClick]
      ],
      ['a replaced link', {}, true, expiredStatus, [staleClick]],
      [
        'a replaced link sent 25 hours ago',
        { createdAt: hoursAgo(25) },
        true,
        expiredStatus,
        [expiredClick, staleClick]
      ],
      [
        'a used, replaced link',
        usedAt(1),
        true,
        expiredStatus,
        [usedClick, staleClick]
      ]
    ])(
      'should record the right status and counts for %s',
      async (_name, token, replaced, accessStatus, metricNames) => {
        const link = await createQuoteWithToken({
          server: getServer(),
          ...token
        })
        if (replaced) {
          await requestNewLink({
            server: getServer(),
            reference: link.reference
          })
        }

        expect(await redeemToken({ server: getServer(), ...link })).toEqual({
          accessStatus
        })
        expect(mockPutMetric.mock.calls).toEqual(
          metricNames.map((name) => [name, 1, ...countUnitAndResolution])
        )
      }
    )

    it('should count nothing for a token that was never issued', async () => {
      const { reference } = await createQuoteWithToken({ server: getServer() })

      expect(
        await redeemToken({
          server: getServer(),
          reference,
          token: unissuedToken
        })
      ).toEqual({ accessStatus: invalidStatus })
      expect(mockPutMetric).not.toHaveBeenCalled()
    })
  })

  it.each([
    ['the reference format is invalid', 'INVALID', 'any-token'],
    ['the token is missing', unknownReference, undefined]
  ])('should return 400 when %s', async (_name, reference, token) => {
    const response = await sendRedeemTokenRequest({
      server: getServer(),
      reference,
      token
    })

    expect(response.statusCode).toBe(400)
  })
})
