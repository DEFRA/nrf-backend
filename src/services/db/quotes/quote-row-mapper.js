import { sumEdpLevyAmount } from '../../../common/helpers/sum-edp-levy-amount.js'
import { buildNotifyStatusUrl } from '../../../common/helpers/notify-status-url.js'
import { QUOTE_EMAIL_TYPES } from '../../../common/constants/email-type.js'
import { JOURNEY_REQUEST_TO_USE } from '../../../common/constants/journey.js'

// QUOTE_SELECT_SQL is a bare fragment that callers extend with their own
// placeholders, so the values it needs cannot be bound as parameters here.
// These are hardcoded constants in our own code (not user input), so inlining
// them as SQL literals is safe — the same approach the Notify status lists use.
const quoteEmailTypeLiterals = QUOTE_EMAIL_TYPES.map(
  (emailType) => `'${emailType}'`
).join(', ')

const committedJourneyLiteral = `'${JOURNEY_REQUEST_TO_USE}'`

/**
 * The select that gives a quote's earlier levy calculations as JSON, newest
 * first.
 * @param {string} earlier - the condition, over quote_levy_history rows aliased h, that picks them: a constant of this module
 * @returns {string}
 */
const previousCalculationsSql = (earlier) => `(SELECT COALESCE(
          json_agg(
            json_build_object(
              'edpId', h.edp_id,
              'journey', h.journey,
              'createdAt', h.created_at,
              'calculatedAt', h.levy_calculated_at,
              'provisionalAmount', h.levy_provisional_amount::text,
              'inflationAdjustedAmount', h.levy_inflation_adjusted::text,
              'baseChargePerUnit', h.levy_base_charge_per_unit::text,
              'units', h.levy_units,
              'modelVersion', h.levy_model_version,
              'originalBaseAmount', h.levy_original_base_amount::text,
              'originalBaseChargePerUnit', h.levy_original_base_charge_per_unit::text
            )
            ORDER BY h.created_at DESC, h.id DESC
          ),
          '[]'::json
        )
        FROM quote_levy_history h
        WHERE ${earlier})`

// ST_Transform looks up the geometry's SRID in spatial_ref_sys and throws if
// it's not a recognised one — since ST_SetSRID (used on insert) never
// validates the SRID it's given, a single row with a bad/legacy SRID would
// otherwise fail this query for every quote, not just that row.
//
// The impact columns are null while a reassessment is pending (the latest
// request has not been answered yet), so the new levy is never shown with the
// impact of the old boundary or units.
export const QUOTE_SELECT_SQL = `SELECT q.id, q.reference, q.user_id, q.planning_type, q.boundary_entry_type, q.boundary_filename, q.residential_building_count, q.disable_analytics_audit, q.created_at, q.commitment_certificate_created_at, q.lpas,
        q.developer_full_name, q.address_line1, q.address_line2, q.town_or_city, q.county, q.postcode,
        q.commitment_certificate_template_version, q.commitment_certificate_expires_on::text AS commitment_certificate_expires_on, q.developer_organisation_name,
        q.is_amendment, q.is_original_nrl, q.original_nrl_reference,
        q.quote_creator_user_id, q.organisation_defra_id,
        ru.defra_id AS user_defra_id, ru.email AS user_email, ru.first_name AS user_first_name, ru.last_name AS user_last_name,
        o.name AS organisation_name, uo.relationship_type,
        CASE
          WHEN EXISTS (SELECT 1 FROM spatial_ref_sys WHERE srid = ST_SRID(q.boundary_geodata))
          THEN ST_AsGeoJSON(ST_Transform(q.boundary_geodata, 4326))
          ELSE NULL
        END AS boundary_geodata,
        u.email AS email_address,
        en.notify_send_status, en.email_notification_id, en.email_requested_at, en.email_type, en.retry_count,
        (SELECT COALESCE(
          json_agg(
            json_build_object(
              'emailType', qen.email_type,
              'notifySendStatus', qen.notify_send_status,
              'sendRetryCount', qen.retry_count,
              'sendRequestAt', qen.created_at,
              'notificationId', qen.notification_id::text
            )
            ORDER BY qen.created_at ASC
          ),
          '[]'::json
        )
        FROM quote_email_notifications qen
        WHERE qen.quote_id = q.id) AS email_notifications,
        e.edp_id, COALESCE(i.edp_name, e.edp_name) AS edp_name, i.impact, i.catchments, e.levy_provisional_amount, e.levy_inflation_adjusted, e.levy_model_version,
        e.levy_calculated_at, e.levy_base_charge_per_unit, e.levy_units, e.levy_original_base_amount, e.levy_original_base_charge_per_unit, e.journey, e.created_at AS levy_created_at,
        ${previousCalculationsSql('h.quote_id = q.id AND h.id <> e.id')} AS levy_history,
        (SELECT COALESCE(
          json_agg(
            json_build_object(
              'edp_id', c.edp_id,
              'edp_name', c.edp_name,
              'levy_provisional_amount', c.levy_provisional_amount::text,
              'levy_inflation_adjusted', c.levy_inflation_adjusted::text,
              'levy_model_version', c.levy_model_version,
              'levy_calculated_at', c.levy_calculated_at,
              'levy_base_charge_per_unit', c.levy_base_charge_per_unit::text,
              'levy_units', c.levy_units,
              'levy_original_base_amount', c.levy_original_base_amount::text,
              'levy_original_base_charge_per_unit', c.levy_original_base_charge_per_unit::text,
              'journey', c.journey,
              'levy_created_at', c.created_at,
              'previous_levy_calculations', ${previousCalculationsSql('h.quote_id = c.quote_id AND (h.created_at, h.id) < (c.created_at, c.id)')}
            )
            ORDER BY c.created_at, c.id
          ),
          '[]'::json
        )
        FROM quote_levy_history c
        WHERE c.quote_id = q.id AND c.journey = ${committedJourneyLiteral}) AS committed_levy_rows
 FROM quotes q
 LEFT JOIN users u ON u.id = q.quote_creator_user_id
 LEFT JOIN users ru ON ru.id = q.user_id
 LEFT JOIN organisations o ON o.defra_id = q.organisation_defra_id
 LEFT JOIN user_organisations uo ON uo.user_id = q.user_id AND uo.organisation_defra_id = q.organisation_defra_id
 LEFT JOIN LATERAL (
   SELECT *
     FROM quote_levy_history
    WHERE quote_id = q.id
    ORDER BY created_at DESC, id DESC
    LIMIT 1
 ) e ON true
 LEFT JOIN quote_edp_impacts i ON i.quote_id = q.id AND i.edp_id = e.edp_id
       AND (q.impact_requested_at IS NULL OR q.impact_assessed_request_at >= q.impact_requested_at)
 LEFT JOIN LATERAL (
   SELECT notify_send_status, notification_id AS email_notification_id, created_at AS email_requested_at, email_type, retry_count
     FROM quote_email_notifications
    WHERE quote_id = q.id
      AND email_type IN (${quoteEmailTypeLiterals})
    ORDER BY created_at DESC
    LIMIT 1
 ) en ON true`

/**
 * @typedef {object} MappedEdpLevyGbp
 * @property {string} amountExcludingVat - NUMERIC(12,2); node-postgres returns NUMERIC as string (no custom type parser)
 * @property {string} amountInflationAdjusted - NUMERIC(12,2); same
 * @property {string} baseAmount - NUMERIC(12,2); same
 * @property {number} modelVersion
 * @property {string} journey - 'quote' or 'request_to_use': the journey the calculation was made in
 * @property {Date} createdAt - when this calculation was recorded
 * @property {Date} calculatedAt - when the levy was calculated
 * @property {string} originalBaseAmount - NUMERIC(12,2) as string
 * @property {string} baseChargePerUnit - NUMERIC(12,2) as string
 * @property {string} originalBaseChargePerUnit - NUMERIC(12,2) as string
 * @property {number} units
 */

/**
 * The levy columns of one calculation row of QUOTE_SELECT_SQL, which
 * mapLevyGbp reads: a latest row, or a committed row once its two dates are
 * parsed.
 * @typedef {Pick<QuoteRow, 'journey' | 'levy_created_at' | 'levy_calculated_at' | 'levy_provisional_amount' | 'levy_inflation_adjusted' | 'levy_model_version' | 'levy_base_charge_per_unit' | 'levy_units' | 'levy_original_base_amount' | 'levy_original_base_charge_per_unit'>} LevyRow
 */

/**
 * A row the commitment certificate committed to, as the select returns it in
 * JSON: the EDP and the levy columns under their names, the dates as text.
 * @typedef {Omit<LevyRow, 'levy_created_at' | 'levy_calculated_at'> & { edp_id: number, edp_name: string, levy_created_at: string, levy_calculated_at: string, previous_levy_calculations?: MappedPreviousLevyCalculation[] }} CommittedLevyRow
 */

/**
 * @typedef {object} MappedPreviousLevyCalculation
 * @property {number} edpId - the EDP this calculation priced, which differs from the current one when request to use moved the quote
 * @property {string} journey
 * @property {string} createdAt
 * @property {string} calculatedAt
 * @property {string} provisionalAmount
 * @property {string} inflationAdjustedAmount
 * @property {string} originalBaseAmount
 * @property {string} baseChargePerUnit
 * @property {string} originalBaseChargePerUnit
 * @property {number} units
 * @property {number} modelVersion
 */

/**
 * The EDP the quote's current levy is priced for, with its current impact
 * assessment.
 * @typedef {object} MappedEdp
 * @property {number} edpId
 * @property {string} edpName - the name the current impact assessment gives the EDP, or the levy's until there is one
 * @property {import('../quote_edp_impacts/queries.js').EdpImpact|null} impact - null until the impact assessment arrives, and while a reassessment is pending
 * @property {import('../quote_edp_impacts/queries.js').EdpCatchment[]|null} catchments
 * @property {MappedEdpLevyGbp} levyGbp - the quote's current (latest) calculation
 * @property {MappedPreviousLevyCalculation[]} previousLevyCalculations - the quote's earlier calculations, for any EDP, newest first
 */

/**
 * The EDP a commitment certificate committed to, with the levy calculation it
 * committed to as it was saved.
 * @typedef {object} MappedCommittedEdp
 * @property {number} edpId
 * @property {string} edpName - the EDP's name when the certificate was created
 * @property {MappedEdpLevyGbp} levyGbp - the committed calculation, in the shape of a current one
 * @property {MappedPreviousLevyCalculation[]} previousLevyCalculations - the calculations made before the committed one, for any EDP, newest first
 */

/**
 * What a quote's commitment certificate committed to, which no later change to
 * the quote can reach. A certificate always has a version and an expiry date:
 * the database refuses a stamp without them.
 * @typedef {object} MappedCommitmentCertificate
 * @property {Date} createdAt - when the certificate was created
 * @property {number} templateVersion - the number of the certificate's wording the frontend rendered
 * @property {string} expiresOn - YYYY-MM-DD, six months after the UK calendar day of issue
 * @property {string|null} organisationName - the organisation's name when the certificate was created; null for an individual
 * @property {MappedCommittedEdp[]} edps - one per EDP, oldest first
 */

/**
 * @typedef {object} MappedEmail
 * @property {string} address
 * @property {Date|null} sendRequestAt
 * @property {string|null} notifySendStatus
 * @property {string|null} emailType
 * @property {number|null} sendRetryCount
 * @property {string|null} notifyStatusUrl
 */

/**
 * @typedef {object} MappedRequestToUseUser
 * @property {string} id
 * @property {string|null} defraId
 * @property {string} email - the Defra ID email, which can differ from the email the quote journey used
 * @property {string|null} firstName
 * @property {string|null} lastName
 */

/**
 * @typedef {object} MappedOrganisation
 * @property {string} defraId
 * @property {string|null} name
 * @property {'employee'|'agent'|null} relationshipType
 */

/**
 * The request to use address, as it is saved and read back.
 * @typedef {object} RequestToUseAddress
 * @property {string} addressLine1
 * @property {string} [addressLine2] - saved as '' when not given, so always a string when read back
 * @property {string} townOrCity
 * @property {string} [county] - saved as '' when not given, so always a string when read back
 * @property {string} postcode
 */

/**
 * The request to use planning amendment answers, as they are saved and read
 * back.
 * @typedef {object} RequestToUseAmendment
 * @property {boolean} isAmendment
 * @property {boolean|null} [isOriginalNrl] - only for an amendment; null when read back otherwise
 * @property {string|null} [originalNrlReference] - only when the original permission was committed to the levy; null when read back otherwise
 */

/**
 * @typedef {object} MappedEmailNotification
 * @property {string} emailType
 * @property {string | null} notifySendStatus
 * @property {number | null} sendRetryCount
 * @property {Date | null} sendRequestAt
 * @property {string | null} notificationId
 * @property {string | null} notifyStatusUrl
 */

/**
 * One row of QUOTE_SELECT_SQL: the quote with its users, organisation and
 * headline email, joined to its current (latest) levy and that EDP's impact
 * (the EDP columns are null when it has no levy, and the impact columns until
 * its impact assessment arrives).
 * @typedef {object} QuoteRow
 * @property {number} id
 * @property {string} reference
 * @property {string | null} user_id
 * @property {string | null} quote_creator_user_id
 * @property {string | null} planning_type
 * @property {string} boundary_entry_type
 * @property {string | null} boundary_filename
 * @property {number | null} residential_building_count
 * @property {string[] | null} lpas
 * @property {boolean | null} disable_analytics_audit
 * @property {Date} created_at
 * @property {Date | null} commitment_certificate_created_at
 * @property {number | null} commitment_certificate_template_version
 * @property {string | null} commitment_certificate_expires_on - YYYY-MM-DD
 * @property {string | null} developer_organisation_name
 * @property {CommittedLevyRow[] | null} committed_levy_rows
 * @property {string | null} developer_full_name
 * @property {string | null} address_line1
 * @property {string | null} address_line2
 * @property {string | null} town_or_city
 * @property {string | null} county
 * @property {string | null} postcode
 * @property {boolean | null} is_amendment
 * @property {boolean | null} is_original_nrl
 * @property {string | null} original_nrl_reference
 * @property {string | null} organisation_defra_id
 * @property {string | null} user_defra_id
 * @property {string | null} user_email
 * @property {string | null} user_first_name
 * @property {string | null} user_last_name
 * @property {string | null} organisation_name
 * @property {'employee' | 'agent' | null} relationship_type
 * @property {string | null} boundary_geodata GeoJSON text in WGS84
 * @property {string} email_address
 * @property {string | null} notify_send_status
 * @property {string | null} email_notification_id
 * @property {Date | null} email_requested_at
 * @property {string | null} email_type
 * @property {number | null} retry_count
 * @property {Array<{ emailType: string, notifySendStatus: string | null, sendRetryCount: number | null, sendRequestAt: Date | null, notificationId?: string | null }>} email_notifications
 * @property {number | null} edp_id
 * @property {string | null} edp_name
 * @property {import('../quote_edp_impacts/queries.js').EdpImpact | null} impact
 * @property {import('../quote_edp_impacts/queries.js').EdpCatchment[] | null} catchments
 * @property {string | null} levy_provisional_amount
 * @property {string | null} levy_inflation_adjusted
 * @property {number | null} levy_model_version
 * @property {Date | null} levy_calculated_at
 * @property {string | null} levy_base_charge_per_unit
 * @property {number | null} levy_units
 * @property {string | null} levy_original_base_amount
 * @property {string | null} levy_original_base_charge_per_unit
 * @property {string | null} journey
 * @property {Date | null} levy_created_at
 * @property {MappedPreviousLevyCalculation[] | null} levy_history
 */

/**
 * @typedef {object} MappedQuote
 * @property {number} id
 * @property {string} reference
 * @property {string|null} userId - the user who completed request to use; null until then
 * @property {string|null} quoteCreatorUserId - the user for the email entered in the quote journey
 * @property {Date} createdAt
 * @property {MappedCommitmentCertificate|null} commitmentCertificate - what the certificate committed to; null until it is created
 * @property {string|null} planningType
 * @property {number|null} housingUnits - maps quotes.residential_building_count
 * @property {string[]} lpaNames - the LPAs the boundary overlaps, distinct and sorted; empty when not recorded
 * @property {{ geoJsonWgs84: string|null, userInputType: string, filename: string|null }} boundary
 * @property {MappedRequestToUseUser|null} user - who completed request to use; null until then
 * @property {MappedOrganisation|null} organisation - the organisation request to use was completed for; null for an individual or before then
 * @property {string|null} developerFullName
 * @property {RequestToUseAddress|null} address - the address given in request to use, a snapshot per quote
 * @property {RequestToUseAmendment|null} amendment
 * @property {MappedEmail} email - the quote's headline email status: the latest email of a type in QUOTE_EMAIL_TYPES, so another kind of email cannot displace it
 * @property {MappedEmailNotification[]} emailNotifications - every email sent for the quote, whatever its type
 * @property {boolean} disableAnalyticsAudit
 * @property {MappedEdp[]} edps
 * @property {{ levyAmountExcludingVat: number, levyAmountInflationAdjusted: number }|null} levyGbp - summed across all EDPs; null when edps is empty
 */

/**
 * @param {QuoteRow} row - raw DB row carrying the quote's headline email columns
 * @returns {MappedEmail}
 */
const mapEmail = (row) => ({
  address: row.email_address,
  sendRequestAt: row.email_requested_at ?? null,
  notifySendStatus: row.notify_send_status ?? null,
  emailType: row.email_type ?? null,
  sendRetryCount: row.retry_count ?? null,
  notifyStatusUrl: row.email_notification_id
    ? buildNotifyStatusUrl(row.email_notification_id)
    : null
})

/**
 * @param {{ user_id: string|null, user_defra_id: string|null, user_email: string|null, user_first_name: string|null, user_last_name: string|null }} row - raw DB row
 * @returns {MappedRequestToUseUser|null}
 */
const mapUser = (row) =>
  row.user_id
    ? {
        id: row.user_id,
        defraId: row.user_defra_id,
        email: row.user_email,
        firstName: row.user_first_name,
        lastName: row.user_last_name
      }
    : null

/**
 * @param {{ organisation_defra_id: string|null, organisation_name: string|null, relationship_type: 'employee'|'agent'|null }} row - raw DB row
 * @returns {MappedOrganisation|null}
 */
const mapOrganisation = (row) =>
  row.organisation_defra_id
    ? {
        defraId: row.organisation_defra_id,
        name: row.organisation_name,
        relationshipType: row.relationship_type
      }
    : null

/**
 * @param {{ address_line1: string|null, address_line2: string|null, town_or_city: string|null, county: string|null, postcode: string|null }} row - raw DB row
 * @returns {RequestToUseAddress|null}
 */
const mapAddress = (row) =>
  row.address_line1
    ? {
        addressLine1: row.address_line1,
        addressLine2: row.address_line2,
        townOrCity: row.town_or_city,
        county: row.county,
        postcode: row.postcode
      }
    : null

/**
 * @param {{ is_amendment: boolean|null, is_original_nrl: boolean|null, original_nrl_reference: string|null }} row - raw DB row
 * @returns {RequestToUseAmendment|null}
 */
const mapAmendment = (row) =>
  (row.is_amendment ?? null) === null
    ? null
    : {
        isAmendment: row.is_amendment,
        isOriginalNrl: row.is_original_nrl,
        originalNrlReference: row.original_nrl_reference
      }

/**
 * @param {{ emailType: string, notifySendStatus: string|null, sendRetryCount: number|null, sendRequestAt: Date|null, notificationId?: string|null }} n - an email notification record
 * @returns {MappedEmailNotification}
 */
const mapEmailNotification = (n) => ({
  emailType: n.emailType,
  notifySendStatus: n.notifySendStatus,
  sendRetryCount: n.sendRetryCount,
  sendRequestAt: n.sendRequestAt,
  notificationId: n.notificationId ?? null,
  notifyStatusUrl: n.notificationId
    ? buildNotifyStatusUrl(n.notificationId)
    : null
})

/**
 * @param {MappedEdp[]} edps
 * @returns {{ levyAmountExcludingVat: number, levyAmountInflationAdjusted: number }}
 */
const sumEdpLevies = (edps) => ({
  levyAmountExcludingVat: sumEdpLevyAmount({
    edps,
    amount: 'amountExcludingVat'
  }),
  levyAmountInflationAdjusted: sumEdpLevyAmount({
    edps,
    amount: 'amountInflationAdjusted'
  })
})

/**
 * @param {LevyRow} row - a quote's latest calculation, or one its certificate committed to
 * @returns {MappedEdpLevyGbp}
 */
const mapLevyGbp = (row) => ({
  amountExcludingVat: row.levy_provisional_amount,
  amountInflationAdjusted: row.levy_inflation_adjusted,
  baseAmount: row.levy_provisional_amount,
  modelVersion: row.levy_model_version,
  journey: row.journey,
  createdAt: row.levy_created_at,
  calculatedAt: row.levy_calculated_at,
  baseChargePerUnit: row.levy_base_charge_per_unit,
  units: row.levy_units,
  originalBaseAmount: row.levy_original_base_amount,
  originalBaseChargePerUnit: row.levy_original_base_charge_per_unit
})

/**
 * The JSON a committed row comes back in holds its dates as text, which are
 * parsed here so the row maps exactly as a latest one does.
 * @param {CommittedLevyRow} row
 * @returns {MappedCommittedEdp}
 */
const mapCommittedEdp = (row) => ({
  edpId: row.edp_id,
  edpName: row.edp_name,
  levyGbp: mapLevyGbp({
    ...row,
    levy_created_at: new Date(row.levy_created_at),
    levy_calculated_at: new Date(row.levy_calculated_at)
  }),
  previousLevyCalculations: row.previous_levy_calculations ?? []
})

/**
 * @param {QuoteRow} row
 * @returns {MappedCommitmentCertificate|null} null while the quote has no certificate
 */
const mapCommitmentCertificate = (row) =>
  row.commitment_certificate_created_at
    ? {
        createdAt: row.commitment_certificate_created_at,
        templateVersion: row.commitment_certificate_template_version,
        expiresOn: row.commitment_certificate_expires_on,
        organisationName: row.developer_organisation_name,
        edps: (row.committed_levy_rows ?? []).map(mapCommittedEdp)
      }
    : null

/**
 * @param {QuoteRow[]} rows - raw DB rows for a single quote (multiple rows due to EDP join)
 * @returns {MappedQuote|null}
 */
export const mapQuoteRows = (rows) => {
  if (!rows.length) {
    return null
  }

  const row = rows[0]
  const edps = rows
    .filter((r) => r.edp_id !== null)
    .map((r) => ({
      edpId: r.edp_id,
      edpName: r.edp_name,
      impact: r.impact ?? null,
      catchments: r.catchments ?? null,
      levyGbp: mapLevyGbp(r),
      previousLevyCalculations: r.levy_history ?? []
    }))

  return {
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    quoteCreatorUserId: row.quote_creator_user_id,
    createdAt: row.created_at,
    commitmentCertificate: mapCommitmentCertificate(row),
    planningType: row.planning_type,
    housingUnits: row.residential_building_count,
    lpaNames: row.lpas ?? [],
    boundary: {
      geoJsonWgs84: row.boundary_geodata,
      userInputType: row.boundary_entry_type,
      filename: row.boundary_filename
    },
    user: mapUser(row),
    organisation: mapOrganisation(row),
    developerFullName: row.developer_full_name,
    address: mapAddress(row),
    amendment: mapAmendment(row),
    email: mapEmail(row),
    emailNotifications: (row.email_notifications ?? []).map(
      mapEmailNotification
    ),
    disableAnalyticsAudit: row.disable_analytics_audit ?? false,
    edps,
    levyGbp: edps.length ? sumEdpLevies(edps) : null
  }
}
