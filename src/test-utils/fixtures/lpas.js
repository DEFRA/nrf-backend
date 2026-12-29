export const LPA_BROADLAND = 'Broadland District'
export const LPA_NORTH_NORFOLK = 'North Norfolk District'

/**
 * The LPAs the impact assessor reports for a quote boundary in tests, as it
 * returns them: distinct and sorted.
 */
export const QUOTE_LPA_NAMES = Object.freeze([LPA_BROADLAND, LPA_NORTH_NORFOLK])

/**
 * What the Natural England operations email shows when the lookup of a quote's
 * LPAs failed or found none.
 */
export const LPA_LOOKUP_FAILED =
  'An error occurred fetching the local planning authorities'
