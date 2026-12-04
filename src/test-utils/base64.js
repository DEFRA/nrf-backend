/**
 * @param {string} text
 */
export const toBase64 = (text) => Buffer.from(text).toString('base64')

/**
 * @param {string} base64
 */
export const fromBase64 = (base64) => Buffer.from(base64, 'base64').toString()
