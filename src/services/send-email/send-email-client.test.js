import { sendEmail } from './send-email-client.js'
import { createNotifyClient } from './notify-client.js'
import { createLogger } from '../../common/helpers/logging/logger.js'
vi.mock('./notify-client.js')
vi.mock('../../common/helpers/logging/logger.js')

/**
 * The error the Notify client throws for an API error, as axios shapes it.
 * @param {number} [status] - the HTTP status Notify answered with
 * @param {Array<{ error: string, message: string }>} [errors] - the errors Notify sent
 * @returns {Error}
 */
const notifyApiError = (status, errors) =>
  Object.assign(new Error('notify error'), {
    response: { status, data: { errors } }
  })

describe('sendEmail', () => {
  let notifySendEmail
  let logger
  const recipientEmailAddress = 'barry@builders.com'
  const estimateReference = 'AN2191'
  const templateId = 'test-template-id'
  const emailBodyVariables = {
    estimateReference,
    levyAmount: '£3500',
    monitoringAmount: '£250',
    maintenanceAmount: '£560',
    adminAmount: '£80'
  }
  const notificationId = '201b576e-c09b-467b-9dfa-9c3b689ee730'

  beforeEach(() => {
    notifySendEmail = vi.fn().mockResolvedValue({
      data: { id: notificationId }
    })
    logger = {
      info: vi.fn(),
      error: vi.fn()
    }
    vi.mocked(createLogger).mockReturnValue(logger)
    vi.mocked(createNotifyClient).mockReturnValue({
      sendEmail: notifySendEmail
    })
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('calls the notify sendEmail function', async () => {
    await sendEmail({
      recipientEmailAddress,
      emailReference: estimateReference,
      emailBodyVariables,
      templateId
    })
    expect(notifySendEmail).toHaveBeenCalledWith(
      templateId,
      recipientEmailAddress,
      {
        personalisation: {
          adminAmount: '£80',
          estimateReference: 'AN2191',
          levyAmount: '£3500',
          maintenanceAmount: '£560',
          monitoringAmount: '£250'
        },
        reference: 'AN2191'
      }
    )
  })

  it('returns a sent date & time and the notification ID, and logs, if successful', async () => {
    const result = await sendEmail({
      recipientEmailAddress,
      emailReference: estimateReference,
      emailBodyVariables,
      templateId
    })
    expect(result).toEqual({
      notificationId,
      sentDateTime: expect.any(String)
    })
    expect(logger.info).toHaveBeenCalledWith(
      {
        templateId,
        notificationId
      },
      'Notify sendEmail responded'
    )
  })

  it('retries and succeeds after a transient failure', async () => {
    const error = new Error('transient error')
    notifySendEmail
      .mockRejectedValueOnce(error)
      .mockResolvedValue({ data: { id: notificationId } })

    const resultPromise = sendEmail({
      recipientEmailAddress,
      emailReference: estimateReference,
      emailBodyVariables,
      templateId
    })

    await vi.runAllTimersAsync()
    const result = await resultPromise

    expect(notifySendEmail).toHaveBeenCalledTimes(2)
    expect(result).toEqual({
      notificationId,
      sentDateTime: expect.any(String)
    })
  })

  // No timer is run: a refusal is not retried, so nothing waits before
  // another attempt and the request that sends is answered straight away
  it.each([
    [
      'a recipient its key cannot deliver to',
      notifyApiError(400, [
        { error: 'BadRequestError', message: 'Can’t send to this recipient' }
      ])
    ],
    [
      'the day, whose send limit does not clear in time to retry',
      notifyApiError(429, [
        {
          error: 'TooManyRequestsError',
          message: 'Exceeded send limits (email: 50) for today'
        }
      ])
    ]
  ])(
    'returns null without retrying when Notify refuses the send for %s',
    async (_refusal, error) => {
      notifySendEmail.mockRejectedValue(error)

      const result = await sendEmail({
        recipientEmailAddress,
        emailReference: estimateReference,
        emailBodyVariables,
        templateId
      })

      expect(notifySendEmail).toHaveBeenCalledTimes(1)
      expect(result).toBeNull()
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ message: error.message }),
        `Notify client sendEmail failed: ${JSON.stringify(
          error.response.data.errors
        )}`
      )
      // Not the error itself: it carries the request, with the recipient's
      // address and the Notify key in its headers
      const [logged] = logger.error.mock.calls[0]
      expect(logged).not.toBe(error)
      expect(logged).not.toHaveProperty('response')
      expect(logged).not.toHaveProperty('config')
    }
  )

  it('retries when Notify rate limits the send', async () => {
    notifySendEmail
      .mockRejectedValueOnce(
        notifyApiError(429, [
          { error: 'RateLimitError', message: 'Exceeded rate limit' }
        ])
      )
      .mockResolvedValue({ data: { id: notificationId } })

    const resultPromise = sendEmail({
      recipientEmailAddress,
      emailReference: estimateReference,
      emailBodyVariables,
      templateId
    })

    await vi.runAllTimersAsync()
    const result = await resultPromise

    expect(notifySendEmail).toHaveBeenCalledTimes(2)
    expect(result).toEqual({
      notificationId,
      sentDateTime: expect.any(String)
    })
  })

  it('returns null and logs the error message, if all retries fail', async () => {
    const error = new Error('something went wrong')
    notifySendEmail.mockRejectedValue(error)

    const resultPromise = sendEmail({
      recipientEmailAddress,
      emailReference: estimateReference,
      emailBodyVariables,
      templateId
    })

    await vi.runAllTimersAsync()
    const result = await resultPromise

    expect(result).toBeNull()
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ message: error.message }),
      `Error thrown in sendEmail: ${error.message}`
    )
  })

  it('returns null and logs the errors array, if the notify client returns errors', async () => {
    const errors = [
      { error: 'BadRequestError', message: 'Invalid email address' }
    ]
    const error = notifyApiError(undefined, errors)
    notifySendEmail.mockRejectedValue(error)

    const resultPromise = sendEmail({
      recipientEmailAddress,
      emailReference: estimateReference,
      emailBodyVariables,
      templateId
    })

    await vi.runAllTimersAsync()
    const result = await resultPromise

    expect(result).toBeNull()
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ message: error.message }),
      `Notify client sendEmail failed: ${JSON.stringify(errors)}`
    )
  })

  it("returns null and logs, if a notification ID isn't returned", async () => {
    notifySendEmail.mockResolvedValue({ data: { id: null } })

    const resultPromise = sendEmail({
      recipientEmailAddress,
      emailReference: estimateReference,
      emailBodyVariables,
      templateId
    })

    await vi.runAllTimersAsync()
    const result = await resultPromise

    expect(result).toBeNull()
    expect(logger.error).toHaveBeenCalledWith(
      expect.any(Error),
      `Error thrown in sendEmail: No notification ID returned`
    )
  })
})
