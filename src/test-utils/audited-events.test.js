import { audit } from '@defra/cdp-auditing'

import { auditedEvents, failAuditOf } from './audited-events.js'
import { auditUnavailableError } from './fixtures/service-errors.js'

vi.mock('@defra/cdp-auditing')

const wanted = (id) => ({ event: { action: 'wanted', actor: { id } } })
const other = { event: { action: 'other' } }

describe('auditedEvents', () => {
  beforeEach(() => {
    vi.mocked(audit).mockReset()
  })

  it('finds every event audited with the action given, in the order sent', () => {
    audit(wanted(1))
    audit(other)
    audit(wanted(2))

    expect(auditedEvents('wanted')).toEqual([wanted(1), wanted(2)])
  })

  it('finds nothing when no event has the action', () => {
    audit(other)

    expect(auditedEvents('wanted')).toEqual([])
  })
})

describe('failAuditOf', () => {
  beforeEach(() => {
    vi.mocked(audit).mockReset()
  })

  it('makes auditing an event with the action given throw', () => {
    failAuditOf('wanted')

    expect(() => audit(wanted(1))).toThrow(auditUnavailableError())
  })

  it('still accepts events with any other action', () => {
    failAuditOf('wanted')

    expect(() => audit(other)).not.toThrow()
  })
})
