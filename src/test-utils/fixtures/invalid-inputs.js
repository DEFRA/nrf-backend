/** Path ids that are not a positive integer, so a route rejects each with a 400 */
export const INVALID_IDS = ['abc', '0', '-1', '99999999999']

/** Free text that sanitises to nothing, so a required field rejects it */
export const ONLY_ANGLE_BRACKETS = '<>'

/** Free text that is blank once trimmed, so a required field rejects it */
export const ONLY_SPACES = '   '

/** A field no endpoint accepts, to prove unknown fields are rejected */
export const UNEXPECTED_FIELD = { extra: 'x' }

/**
 * Letters only, of the given length, for testing a maximum length.
 * @param {number} length
 */
export const textOfLength = (length) => 'a'.repeat(length)
