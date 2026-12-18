/** Path ids that are not a positive integer, so a route rejects each with a 400 */
export const INVALID_IDS = ['abc', '0', '-1', '99999999999']

/** Free text that sanitises to nothing, so a required field rejects it */
export const ONLY_ANGLE_BRACKETS = '<>'

/** A field no endpoint accepts, to prove unknown fields are rejected */
export const UNEXPECTED_FIELD = { extra: 'x' }

/** File names carrying markup or injection payloads, which the safe-filename rule rejects */
export const HOSTILE_FILENAMES = [
  '<script>alert(1)</script>.shp',
  'boundary"><img src=x onerror=alert(1)>.shp',
  "boundary';DROP TABLE quotes;--.shp",
  'boundary`whoami`.shp'
]
