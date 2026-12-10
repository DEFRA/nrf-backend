import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'

import { createNotifyClient } from '../services/send-email/notify-client.js'

// A fresh UUID per send: the id is stored in a UNIQUE column, so a fixed one would collide across quotes
export const mockNotifyClient = () => {
  const sendEmail = vi
    .fn()
    .mockImplementation(async () => ({ data: { id: randomUUID() } }))
  vi.mocked(createNotifyClient).mockReturnValue({ sendEmail })
  return sendEmail
}

/**
 * The Notify id of a send made through the mocked client.
 * @param {ReturnType<typeof mockNotifyClient>} sendEmail - the mocked client's sendEmail
 * @param {number} [call=0] - which send, oldest first
 * @returns {Promise<string>} the notification id Notify returned for that send
 */
export const sentNotificationId = async (sendEmail, call = 0) => {
  const { data } = await sendEmail.mock.results[call].value
  return data.id
}
