import { validateSafeFilename } from '../../../common/helpers/safe-filename.js'

/**
 * Re-runs the shared safe-filename rule as a joi custom validator, so a
 * boundary file name saved on a quote meets exactly the same allowlist as the
 * upload path, even when a client posts straight to the endpoint with a
 * hostile name that never went through zip or upload validation.
 * @type {import('joi').CustomValidator<string>}
 */
export const safeBoundaryFilename = (value, helpers) => {
  const result = validateSafeFilename(value)
  if (!result.ok) {
    return helpers.error('any.invalid')
  }
  return result.filename
}
