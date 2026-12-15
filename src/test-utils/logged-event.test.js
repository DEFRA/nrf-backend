import { findLoggedEvent } from './logged-event.js'

describe('findLoggedEvent', () => {
  it('finds the first call logged with the event action given', () => {
    const log = vi.fn()
    log('a message with no context')
    log({ event: { action: 'other' } }, 'other event')
    log({ event: { action: 'wanted' } }, 'first')
    log({ event: { action: 'wanted' } }, 'second')

    expect(findLoggedEvent({ log, action: 'wanted' })).toEqual([
      { event: { action: 'wanted' } },
      'first'
    ])
  })

  it('finds nothing when no call has the event action', () => {
    const log = vi.fn()
    log({ event: { action: 'other' } }, 'other event')

    expect(findLoggedEvent({ log, action: 'wanted' })).toBeUndefined()
  })
})
