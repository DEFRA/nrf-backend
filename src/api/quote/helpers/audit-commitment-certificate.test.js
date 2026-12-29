import { audit } from '@defra/cdp-auditing'

import { auditCommitmentCertificate } from './audit-commitment-certificate.js'
import {
  commitmentLevy,
  commitmentOrganisation,
  commitmentUser,
  savedUserId,
  testCertificateCreatedAt,
  testCreatedCertificate,
  testReference
} from '../../../test-utils/fixtures/quotePayloads.js'
import { auditActions } from '../../../test-utils/fixtures/auditActions.js'
import { QUOTE_LPA_NAMES } from '../../../test-utils/fixtures/lpas.js'
import { buildCommitmentCertificatePayload } from '../../../test-utils/quote-request-helpers.js'
import { mockLogger } from '../../../test-utils/mock-logger.js'
import { auditUnavailableError } from '../../../test-utils/fixtures/service-errors.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../../common/helpers/logging/logger.js', async () =>
  (await import('../../../test-utils/mock-logger.js')).mockLoggerModule()
)

describe('auditCommitmentCertificate', () => {
  /**
   * Audits the fixture certificate created from the payload given.
   * @param {object} [params]
   * @param {Partial<ReturnType<typeof buildCommitmentCertificatePayload>>} [params.payload] - payload fields to override
   * @param {Partial<typeof testCreatedCertificate>} [params.saved] - certificate fields to override
   * @param {string[] | null} [params.lpaNames]
   * @returns {Parameters<typeof audit>[0]} the event sent
   */
  const auditCertificate = ({
    payload = {},
    saved = {},
    lpaNames = QUOTE_LPA_NAMES
  } = {}) => {
    auditCommitmentCertificate({
      reference: testReference,
      payload: buildCommitmentCertificatePayload(payload),
      certificate: { ...testCreatedCertificate, ...saved },
      lpaNames
    })
    return vi.mocked(audit).mock.calls[0][0]
  }

  it('sends the event as the user who completed request to use, with the stored certificate time', () => {
    const { event, context } = auditCertificate()

    expect(event).toEqual({
      category: 'commitment',
      action: auditActions.createCommitmentCertificate,
      actor: { type: 'user', id: savedUserId }
    })
    expect(context.commitmentCertificate).toEqual({
      createdAt: testCertificateCreatedAt
    })
    expect(context.user).toEqual(commitmentUser)
  })

  it('records only the terms of the accepted levy', () => {
    const { edpId: _edpId, edpName: _edpName, ...terms } = commitmentLevy

    const { context } = auditCertificate()

    expect(context.levy).toEqual(terms)
  })

  it.each([
    ['the LPAs saved with the certificate', QUOTE_LPA_NAMES, QUOTE_LPA_NAMES],
    ['no LPAs when they are not known', null, []]
  ])('records %s', (_case, lpaNames, recorded) => {
    const { context } = auditCertificate({ lpaNames })

    expect(context.quote.lpaNames).toEqual(recorded)
  })

  it('leaves the organisation out for an individual', () => {
    const { context } = auditCertificate()

    expect(context).not.toHaveProperty('organisation')
  })

  it('records the organisation request to use was completed for', () => {
    const { context } = auditCertificate({
      payload: { organisation: commitmentOrganisation }
    })

    expect(context.organisation).toEqual(commitmentOrganisation)
  })

  it.each([true, false])(
    "flags the event internal (%s) from the quote's audit opt-out",
    (disableAnalyticsAudit) => {
      const { context } = auditCertificate({ saved: { disableAnalyticsAudit } })

      expect(context.internal).toBe(disableAnalyticsAudit)
    }
  )

  it('logs a failure to audit by reference only, and does not throw', () => {
    vi.mocked(audit).mockImplementation(() => {
      throw auditUnavailableError()
    })

    expect(() => auditCertificate()).not.toThrow()

    const [[error, message]] = mockLogger.error.mock.calls
    expect(error).toEqual(auditUnavailableError())
    expect(message).toContain(testReference)
    expect(message).not.toContain(commitmentUser.email)
  })
})
