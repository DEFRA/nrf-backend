import joi from 'joi'
import {
  boundaryEntryTypeSchema,
  boundaryGeojsonSchema,
  emailSchema,
  maxBoundaryFilenameLength,
  planningTypeSchema
} from '@defra/nrf-library'

import { safeBoundaryFilename } from './safe-boundary-filename.js'

const MAX_RESIDENTIAL_UNITS = 999999

export const quoteSchema = joi.object({
  planningType: planningTypeSchema,
  boundaryEntryType: boundaryEntryTypeSchema,
  // The boundary check result. The levy is priced for one EDP, and the
  // impact assessor assesses a boundary in one EDP only.
  boundaryGeojson: boundaryGeojsonSchema.fork('intersectingEdps', (edps) =>
    edps.length(1)
  ),
  // Required for 'upload' entries (the inner .shp for zips, or the uploaded
  // filename for standalone geojson/kml); absent or null for 'draw' entries.
  // Every character is re-validated against the shared safe-filename allowlist
  // to stop hostile names reaching the DB even if the client bypasses the
  // upload flow.
  boundaryFilename: joi
    .string()
    .trim()
    .max(maxBoundaryFilenameLength)
    .custom(safeBoundaryFilename, 'safe boundary filename')
    .when('boundaryEntryType', {
      is: 'upload',
      then: joi.required(),
      otherwise: joi.optional().allow(null)
    }),
  housingUnits: joi
    .number()
    .integer()
    .min(1)
    .max(MAX_RESIDENTIAL_UNITS)
    .required(),
  email: emailSchema,
  disableAnalyticsAudit: joi.boolean().optional()
})
