import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'

import { createNotifyClient } from '../services/send-email/notify-client.js'
import { boundaryGeojson } from './fixtures/boundaryGeojson.js'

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

/**
 * The two ways a send fails, as [description, arrange] pairs for `it.each`.
 * Each arrange makes the mocked client returned by `mockNotifyClient` fail.
 * @type {Array<[string, (sendEmail: ReturnType<typeof mockNotifyClient>) => void]>}
 */
export const FAILED_NOTIFY_SENDS = [
  [
    'Notify rejects the send',
    (sendEmail) => sendEmail.mockRejectedValue(new Error('Rejected'))
  ],
  [
    'the Notify client cannot be created',
    () => {
      vi.mocked(createNotifyClient).mockImplementation(() => {
        throw new Error('Notify API key is not set')
      })
    }
  ]
]

export const INSERT_EMAIL_NOTIFICATION = 'INSERT INTO quote_email_notifications'

export const READ_QUOTE_BOUNDARY = 'ST_AsGeoJSON(boundary_geodata'
export const SAVE_QUOTE_LPAS = 'UPDATE quotes SET lpas'

/**
 * A db whose queries read back the given quote row, and accept the insert
 * that records the email notification. For a quote whose LPAs are looked up
 * again, it reads back the quote's boundary and saves the names found.
 * @param {Record<string, unknown>} quoteRow - the row the quote read returns
 * @param {object} [options]
 * @param {Error} [options.saveLpasError] - makes saving the LPAs fail
 * @param {boolean} [options.lpasAlreadySaved] - makes the save find LPAs saved already, so it saves none
 * @returns {{ query: import('vitest').Mock }}
 */
export const mockQuoteEmailDb = (
  quoteRow,
  { saveLpasError, lpasAlreadySaved = false } = {}
) => ({
  query: vi.fn((sql) => {
    if (sql.includes(INSERT_EMAIL_NOTIFICATION)) {
      return Promise.resolve({ rows: [] })
    }
    if (sql.includes(READ_QUOTE_BOUNDARY)) {
      return Promise.resolve({
        rows: [
          { boundary: JSON.stringify(boundaryGeojson.boundaryGeometryOriginal) }
        ]
      })
    }
    if (sql.includes(SAVE_QUOTE_LPAS)) {
      return saveLpasError
        ? Promise.reject(saveLpasError)
        : Promise.resolve({ rowCount: lpasAlreadySaved ? 0 : 1 })
    }
    return Promise.resolve({ rows: [quoteRow] })
  })
})
