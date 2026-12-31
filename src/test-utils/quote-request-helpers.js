import { randomUUID } from 'node:crypto'

import { statusCodes } from '../common/constants/status-codes.js'
import { routePath } from '../routes/quote.js'
import { generateToken } from '../common/helpers/token/generate-token.js'
import { dbSaveLevyCalculation } from '../services/db/quote_levy_history/queries.js'
import {
  amendedUnits,
  levyAmendment,
  originalUnits
} from './fixtures/capacity.js'
import {
  commitmentLevy,
  commitmentOrganisation,
  commitmentRequestToUse,
  commitmentUser,
  validQuotePayload,
  validEdpsPayload
} from './fixtures/quotePayloads.js'
import { approvedEmailDomain } from './fixtures/quoteDelete.js'

const MS_PER_MINUTE = 60_000

/**
 * Creates a quote, throwing with the response when creation fails, so a test
 * that relies on the quote reports why it wasn't created rather than failing
 * later on a missing reference.
 * @param {import('@hapi/hapi').Server} server - test server
 * @param {Partial<typeof validQuotePayload>} [overrides] - payload fields to override, e.g. an
 *   approved internal email or `disableAnalyticsAudit: true`
 */
export const createQuote = async (server, overrides = {}) => {
  const response = await server.inject({
    method: 'POST',
    url: routePath,
    payload: { ...validQuotePayload, ...overrides }
  })
  if (response.statusCode !== statusCodes.created) {
    throw new Error(
      `POST ${routePath} failed with ${response.statusCode}: ${response.payload}`
    )
  }
  return response
}

/**
 * Creates a quote and forgets the quote results email creating it sends, so a
 * test sees only the emails sent after it.
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server - test server
 * @param {import('vitest').Mock} params.notifySendEmail - the mocked Notify client's sendEmail
 * @param {Partial<typeof validQuotePayload>} [params.overrides] - payload fields to override
 * @returns {Promise<string>} the quote's reference
 */
export const createQuotePastItsEmail = async ({
  server,
  notifySendEmail,
  overrides
}) => {
  const { reference } = JSON.parse(
    (await createQuote(server, overrides)).payload
  )
  notifySendEmail.mockClear()
  return reference
}

/**
 * Creates a quote and saves its levy results, as the impact assessor would.
 * @param {import('@hapi/hapi').Server} server - test server
 * @param {Partial<typeof validQuotePayload>} [overrides] - payload fields to override
 * @returns {Promise<string>} the quote's reference
 */
export const createQuoteWithEdps = async (server, overrides) => {
  const postResponse = await createQuote(server, overrides)
  const { reference } = JSON.parse(postResponse.payload)
  await sendImpactAssessment({ server, reference })
  return reference
}

/**
 * Creates a quote with levy results and forgets the quote results email that
 * creating the quote sends, so a test sees only the emails sent after it.
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server - test server
 * @param {import('vitest').Mock} params.notifySendEmail - the mocked Notify client's sendEmail
 * @param {Partial<typeof validQuotePayload>} [params.overrides] - payload fields to override
 * @returns {Promise<string>} the quote's reference
 */
export const createQuoteWithEdpsPastItsEmail = async ({
  server,
  notifySendEmail,
  overrides
}) => {
  const reference = await createQuoteWithEdps(server, overrides)
  notifySendEmail.mockClear()
  return reference
}

export const sendGetRequest = ({ server, reference }) =>
  server.inject({
    method: 'GET',
    url: `${routePath}/${reference}`
  })

/**
 * Reads a quote back through the get quote endpoint.
 * @param {{ server: import('@hapi/hapi').Server, reference: string }} params
 * @returns {Promise<import('../services/db/quotes/quote-row-mapper.js').MappedQuote>} the parsed quote, with its dates as ISO strings
 */
export const getQuote = async ({ server, reference }) =>
  JSON.parse((await sendGetRequest({ server, reference })).payload)

export const sendRedeemTokenRequest = ({ server, reference, token }) =>
  server.inject({
    method: 'POST',
    url: `${routePath}/${reference}/redeem-token`,
    payload: { token }
  })

export const sendResendLinkRequest = ({ server, reference, token }) =>
  server.inject({
    method: 'POST',
    url: `${routePath}/${reference}/resend-link`,
    payload: { token }
  })

export const sendPatchRequest = ({ server, reference, payload }) =>
  server.inject({
    method: 'PATCH',
    url: `${routePath}/${reference}`,
    payload
  })

/**
 * Sends the impact assessment callback for the quote's latest request,
 * echoing its impact_requested_at as the impact assessor does.
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @param {string} params.reference
 * @param {import('../services/db/quote_edp_impacts/queries.js').EdpImpactAssessment[]} [params.edps]
 * @returns {Promise<import('@hapi/hapi').ServerInjectResponse>}
 */
export const sendImpactAssessment = async ({
  server,
  reference,
  edps = validEdpsPayload.edps
}) => {
  const { impact_requested_at: impactRequestedAt } =
    await getImpactRequestTimes({ server, reference })
  return sendPatchRequest({
    server,
    reference,
    payload: { edps, impactRequestedAt: impactRequestedAt.toISOString() }
  })
}

/**
 * A valid commitment certificate payload, with any fields overridden; an
 * undefined override leaves that field out of the request.
 * @param {Record<string, unknown>} [overrides]
 * @returns {Record<string, unknown>} the payload for PATCH /quotes/{reference}/commitment-certificate
 */
export const buildCommitmentCertificatePayload = (overrides = {}) => ({
  createCommitmentCertificate: true,
  levy: commitmentLevy,
  user: commitmentUser,
  ...commitmentRequestToUse,
  ...overrides
})

export const sendCommitmentCertificateRequest = ({
  server,
  reference,
  payload = buildCommitmentCertificatePayload()
}) =>
  server.inject({
    method: 'PATCH',
    url: `${routePath}/${reference}/commitment-certificate`,
    payload
  })

export const sendDeleteRequest = ({ server, reference }) =>
  server.inject({
    method: 'DELETE',
    url: `${routePath}/${reference}`
  })

export const sendEmailQuoteLinkRequest = ({ server, reference, email }) =>
  server.inject({
    method: 'POST',
    url: `${routePath}/email-quote-link`,
    payload: { reference, email }
  })

export const getQuoteId = async ({ server, reference }) => {
  const { rows } = await server.pg.query(
    'SELECT id FROM quotes WHERE reference = $1',
    [reference]
  )
  return rows[0].id
}

/**
 * Inserts an access token row directly for a quote and returns the raw token.
 * Pass expiresAt to create an expired token, or createdAt to create one issued
 * in the past, which expires 24 hours after that unless expiresAt is given.
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server - test server
 * @param {string} params.reference
 * @param {Date|string} [params.createdAt] - defaults to now()
 * @param {Date|string} [params.expiresAt]
 * @param {Date|string} [params.redeemedAt] - not redeemed when not given
 * @returns {Promise<string>} the raw token
 */
export const issueAccessToken = async ({
  server,
  reference,
  createdAt,
  expiresAt,
  redeemedAt
}) => {
  const quoteId = await getQuoteId({ server, reference })
  const { raw, hash } = generateToken()

  await server.pg.query(
    `INSERT INTO quote_access_tokens
       (token_hash, quote_id, created_at, expires_at, redeemed_at)
     VALUES ($1, $2, COALESCE($3, now()),
       COALESCE($4, COALESCE($3, now()) + interval '24 hours'), $5)`,
    [hash, quoteId, createdAt ?? null, expiresAt ?? null, redeemedAt ?? null]
  )

  return raw
}

export const minutesAgo = (minutes) =>
  new Date(Date.now() - minutes * MS_PER_MINUTE)

export const hoursAgo = (hours) => minutesAgo(hours * 60)

/**
 * Asks for a new magic link for a quote created with the shared quote payload,
 * which replaces any link it already has.
 * @param {{ server: import('@hapi/hapi').Server, reference: string }} params
 * @returns {Promise<void>}
 */
export const requestNewLink = async ({ server, reference }) => {
  const response = await sendEmailQuoteLinkRequest({
    server,
    reference,
    email: validQuotePayload.email
  })
  if (!JSON.parse(response.payload).matched) {
    throw new Error(`No new link for ${reference}: ${response.payload}`)
  }
}

/**
 * Inserts a quote_email_notifications row directly with an explicit status,
 * retry_count and created_at, letting tests stage delivery failures and prior
 * retry attempts that the API only produces asynchronously (via the Notify
 * poller / retry worker).
 *
 * @param {object} params
 * @param {import('@hapi/hapi').Server} [params.server] - test server with a real pg pool; required unless db is given
 * @param {import('../common/helpers/postgres.js').Db} [params.db] - defaults to the server's pool; pass a client to stage the row inside a transaction
 * @param {number} params.quoteId
 * @param {import('../common/constants/email-type.js').EmailType} params.emailType
 * @param {string|null} [params.notificationId] - GOV.UK Notify id; defaults to a random one, null for a send Notify rejected
 * @param {string|null} [params.status] - Notify delivery status, null while still in flight
 * @param {number} [params.retryCount=0] - number of retry attempts already made against this row
 * @param {Date|null} [params.createdAt] - defaults to now()
 * @returns {Promise<number>} the new row's id
 */
export const insertEmailNotification = async ({
  server,
  db = server.pg,
  quoteId,
  emailType,
  notificationId = randomUUID(),
  status = null,
  retryCount = 0,
  createdAt = null
}) => {
  const { rows } = await db.query(
    `INSERT INTO quote_email_notifications
       (quote_id, notification_id, email_type, notify_send_status, retry_count, created_at)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6, now()))
     RETURNING id`,
    [quoteId, notificationId, emailType, status, retryCount, createdAt]
  )
  return rows[0].id
}

/**
 * Creates a quote with an access token, inserted as issueAccessToken does.
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server - test server
 * @param {Date|string} [params.createdAt]
 * @param {Date|string} [params.expiresAt]
 * @param {Date|string} [params.redeemedAt]
 * @returns {Promise<{ reference: string, token: string }>}
 */
export const createQuoteWithToken = async ({ server, ...overrides }) => {
  const postResponse = await createQuote(server)
  const { reference } = JSON.parse(postResponse.payload)
  const token = await issueAccessToken({ server, reference, ...overrides })
  return { reference, token }
}

export const redeemToken = async (params) => {
  const response = await sendRedeemTokenRequest(params)
  return JSON.parse(response.payload)
}

export const createUsedToken = async ({ server }) => {
  const quote = await createQuoteWithToken({ server })
  await redeemToken({ server, ...quote })
  return quote
}

export const createTimedOutToken = ({ server }) =>
  createQuoteWithToken({
    server,
    expiresAt: new Date(Date.now() - 1000).toISOString()
  })

export const resendLink = async (params) => {
  const response = await sendResendLinkRequest(params)
  return {
    statusCode: response.statusCode,
    body: JSON.parse(response.payload)
  }
}

const MARKDOWN_LINK_PATTERN = /\]\(([^()\s]+)\)/g

/**
 * The URL of every Markdown link in the content of an email sent to Notify.
 * @param {string} content
 * @returns {string[]}
 */
export const linkUrlsFromEmailContent = (content) =>
  [...content.matchAll(MARKDOWN_LINK_PATTERN)].map(([, url]) => url)

/**
 * The retrieve-quote magic link in the content of an email sent to Notify.
 * @param {string} content
 * @returns {string | undefined}
 */
export const retrieveQuoteUrlFromEmailContent = (content) =>
  linkUrlsFromEmailContent(content).find((url) =>
    url.includes('/request-to-use/retrieve/')
  )

/**
 * The raw token in the magic link of the most recent mocked Notify email.
 * @param {import('vitest').Mock} notifySendEmail
 */
export const tokenFromLastEmail = (notifySendEmail) => {
  const [, , options] = notifySendEmail.mock.calls.at(-1)
  return retrieveQuoteUrlFromEmailContent(options.personalisation.content)
    .split('/')
    .pop()
}

export const getAccessTokenRowsForReference = async ({ server, reference }) => {
  const { rows } = await server.pg.query(
    `SELECT t.* FROM quote_access_tokens t
       JOIN quotes q ON q.id = t.quote_id
      WHERE q.reference = $1
      ORDER BY t.created_at`,
    [reference]
  )
  return rows
}

export const getEmailNotificationRowsForReference = async ({
  server,
  reference
}) => {
  const { rows } = await server.pg.query(
    `SELECT n.* FROM quote_email_notifications n
       JOIN quotes q ON q.id = n.quote_id
      WHERE q.reference = $1
      ORDER BY n.created_at`,
    [reference]
  )
  return rows
}

export const uniqueEmail = () => `${randomUUID()}@housebuilder.com`

export const uniqueApprovedEmail = () => `${randomUUID()}${approvedEmailDomain}`

/**
 * A Defra ID user nobody else in the shared test database has used, so tests
 * can complete request to use without matching another test's user.
 */
export const uniqueCommitmentUser = () => ({
  ...commitmentUser,
  defraId: `defra-${randomUUID()}`,
  email: uniqueEmail()
})

/**
 * A valid commitment certificate payload for a user no other test has used,
 * with any fields overridden.
 * @param {Record<string, unknown>} [overrides]
 * @returns {Record<string, unknown>} the payload for PATCH /quotes/{reference}/commitment-certificate
 */
export const uniqueUserCommitmentCertificatePayload = (overrides = {}) =>
  buildCommitmentCertificatePayload({
    user: uniqueCommitmentUser(),
    ...overrides
  })

export const uniqueCommitmentOrganisation = () => ({
  ...commitmentOrganisation,
  defraId: `org-${randomUUID()}`
})

export const getUserRowsByEmail = async ({ server, email }) => {
  const { rows } = await server.pg.query(
    'SELECT * FROM users WHERE email = $1',
    [email]
  )
  return rows
}

export const getUserRowsByDefraId = async ({ server, defraId }) => {
  const { rows } = await server.pg.query(
    'SELECT * FROM users WHERE defra_id = $1',
    [defraId]
  )
  return rows
}

export const getUserOrganisationRows = async ({ server, organisationId }) => {
  const { rows } = await server.pg.query(
    'SELECT * FROM user_organisations WHERE organisation_defra_id = $1',
    [organisationId]
  )
  return rows
}

/**
 * What a request to use commits to.
 * @typedef {object} CommitmentAnswers
 * @property {number} [units] the certificate's housing units, the shared commitment levy's when not given
 * @property {number} [edpId] the EDP of the accepted levy, the quote's own when not given
 * @property {import('../services/db/quotes/quote-row-mapper.js').RequestToUseAmendment} [amendment] not an amendment when not given
 * @property {string} [certificateEmail] the Defra ID address the certificate is created with, one nobody else has used when not given
 */

/**
 * Sends the request that completes request to use for the given housing units,
 * as a user no other test has used.
 * @param {{ server: import('@hapi/hapi').Server, reference: string } & CommitmentAnswers} params
 * @returns {Promise<import('@hapi/hapi').ServerInjectResponse>}
 */
export const commitUnits = ({
  server,
  reference,
  units = commitmentLevy.units,
  edpId = commitmentLevy.edpId,
  amendment = commitmentRequestToUse.amendment,
  certificateEmail
}) =>
  sendCommitmentCertificateRequest({
    server,
    reference,
    payload: uniqueUserCommitmentCertificatePayload({
      levy: { ...commitmentLevy, units, edpId },
      amendment,
      ...(certificateEmail && {
        user: { ...uniqueCommitmentUser(), email: certificateEmail }
      })
    })
  })

/**
 * The reference of a quote whose certificate request was accepted. Throws with
 * the response when it was refused, so a test reports why instead of failing
 * later on a quote that has no certificate.
 * @param {object} params
 * @param {string} params.reference
 * @param {import('@hapi/hapi').ServerInjectResponse} params.response
 * @returns {string}
 */
const committedReference = ({ reference, response }) => {
  if (response.statusCode !== statusCodes.ok) {
    throw new Error(
      `Committing ${reference} failed with ${response.statusCode}: ${response.payload}`
    )
  }
  return reference
}

/**
 * Creates a quote and its commitment certificate, throwing with the response
 * when the certificate is refused.
 * @param {{ server: import('@hapi/hapi').Server, email?: string } & CommitmentAnswers} params - email is
 *   the address the quote is created with, the shared quote payload's when not given
 * @returns {Promise<string>} the committed quote's reference
 */
export const createCommittedQuote = async ({ server, email, ...answers }) => {
  const reference = await createQuoteWithEdps(server, email ? { email } : {})
  const response = await commitUnits({ server, reference, ...answers })
  return committedReference({ reference, response })
}

/**
 * Creates a quote with its levy results and completes request to use for it as
 * a user no other test has used, throwing with the response when the
 * certificate is refused.
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @param {Record<string, unknown>} [params.payload] - fields of the certificate request to add or override
 * @returns {Promise<string>} the committed quote's reference
 */
export const completeRequestToUse = async ({ server, payload }) => {
  const reference = await createQuoteWithEdps(server)
  const response = await sendCommitmentCertificateRequest({
    server,
    reference,
    payload: uniqueUserCommitmentCertificatePayload(payload)
  })
  return committedReference({ reference, response })
}

/**
 * Creates a quote and submits its request to use, which may be refused.
 * @param {{ server: import('@hapi/hapi').Server } & CommitmentAnswers} params
 * @returns {Promise<{ statusCode: number, outcome?: string }>}
 */
export const submitNewQuote = async ({ server, ...answers }) => {
  const reference = await createQuoteWithEdps(server)
  const response = await commitUnits({ server, reference, ...answers })
  return {
    statusCode: response.statusCode,
    outcome: response.payload && JSON.parse(response.payload).outcome
  }
}

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 */
export const sendGetAllRequest = ({ server }) =>
  server.inject({ method: 'GET', url: routePath })

/**
 * What the quotes list says about deleting a committed quote, a committed
 * quote with an approved internal email, and a quote without a certificate.
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @returns {Promise<{ committed: boolean, internal: boolean, uncommitted: boolean }>} each quote's deleteEligible
 */
export const getDeleteEligibility = async ({ server }) => {
  const committedReference = await createCommittedQuote({ server })
  const internalReference = await createCommittedQuote({
    server,
    email: uniqueApprovedEmail()
  })
  const { reference } = JSON.parse((await createQuote(server)).payload)

  const listResponse = await sendGetAllRequest({ server })
  const deleteEligible = new Map(
    JSON.parse(listResponse.payload).map((quote) => [
      quote.reference,
      quote.deleteEligible
    ])
  )

  return {
    committed: deleteEligible.get(committedReference),
    internal: deleteEligible.get(internalReference),
    uncommitted: deleteEligible.get(reference)
  }
}

/**
 * Commits an original for originalUnits, then its amendment for amendedUnits.
 * @param {{ server: import('@hapi/hapi').Server, edpId: number }} params
 * @returns {Promise<{ original: string, firstAmendment: string }>} their references
 */
export const commitAmendedDevelopment = async ({ server, edpId }) => {
  const original = await createCommittedQuote({
    server,
    edpId,
    units: originalUnits
  })
  const firstAmendment = await createCommittedQuote({
    server,
    edpId,
    units: amendedUnits,
    amendment: { ...levyAmendment, originalNrlReference: original }
  })
  return { original, firstAmendment }
}

/**
 * A response's status and its body parsed from JSON.
 * @template T
 * @typedef {{ statusCode: number, body: T }} ParsedResponse
 */

/**
 * @param {import('@hapi/hapi').ServerInjectResponse} response
 * @returns {ParsedResponse<any>}
 */
const parseResponse = (response) => ({
  statusCode: response.statusCode,
  body: JSON.parse(response.payload)
})

/**
 * A capacity check payload, loosely typed so tests can send invalid values.
 * @typedef {object} CapacityCheckTestPayload
 * @property {unknown} [housingUnits]
 * @property {unknown} [originalNrlReference]
 * @property {unknown} [edpId]
 */

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @param {CapacityCheckTestPayload} params.payload
 * @returns {Promise<ParsedResponse<{ outcome?: string }>>}
 */
export const checkCapacity = async ({ server, payload }) => {
  const response = await server.inject({
    method: 'POST',
    url: '/capacity/check',
    payload
  })
  return parseResponse(response)
}

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @param {number | string} params.edpId a string only to send an invalid id
 * @returns {Promise<ParsedResponse<{ capacityHeld?: number }>>}
 */
export const getCapacityHeld = async ({ server, edpId }) => {
  const response = await server.inject({
    method: 'GET',
    url: `/edps/${edpId}/capacity-held`
  })
  return parseResponse(response)
}

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @param {string} params.reference
 * @returns {Promise<Array<Record<string, unknown>>>} the quote's impact assessment rows, by EDP id
 */
export const getImpactRows = async ({ server, reference }) => {
  const { rows } = await server.pg.query(
    `SELECT i.edp_id, i.edp_name, i.impact, i.catchments, i.full_output, i.assessed_at
       FROM quote_edp_impacts i
       JOIN quotes q ON q.id = i.quote_id
      WHERE q.reference = $1
      ORDER BY i.edp_id`,
    [reference]
  )
  return rows
}

/**
 * The quote's impact assessment request times, and the boundary they are for
 * as it is stored, in British National Grid.
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @param {string} params.reference
 * @returns {Promise<{ impact_requested_at: Date | null, impact_assessed_request_at: Date | null, boundary_entry_type: string, boundary_filename: string | null, geometry: import('../services/impact-assessor/impact-assessor.js').GeoJson }>}
 */
export const getImpactRequestTimes = async ({ server, reference }) => {
  const { rows } = await server.pg.query(
    `SELECT impact_requested_at, impact_assessed_request_at,
            boundary_entry_type, boundary_filename,
            ST_AsGeoJSON(ST_Transform(boundary_geodata, 27700))::json AS geometry
       FROM quotes WHERE reference = $1`,
    [reference]
  )
  return rows[0]
}

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @param {string} params.reference
 * @returns {Promise<Array<Record<string, unknown>>>} the quote's levy history rows, oldest first
 */
export const getLevyRows = async ({ server, reference }) => {
  const { rows } = await server.pg.query(
    `SELECT h.journey, h.levy_provisional_amount, h.levy_units
       FROM quote_levy_history h
       JOIN quotes q ON q.id = h.quote_id
      WHERE q.reference = $1
      ORDER BY h.id`,
    [reference]
  )
  return rows
}

/**
 * Adds a levy calculation to a quote's history, as only the pricing of a new
 * quote and the certificate request do, so a test can try to add a row the
 * database should refuse.
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server - test server with a real pg pool
 * @param {string} params.reference
 * @param {import('../common/constants/journey.js').Journey} params.journey
 * @param {import('../services/db/quote_levy_history/queries.js').LevyCalculation} params.levy
 * @returns {Promise<void>}
 */
export const addLevyCalculation = async ({
  server,
  reference,
  journey,
  levy
}) => {
  const quoteId = await getQuoteId({ server, reference })
  await dbSaveLevyCalculation({ db: server.pg, quoteId, journey, levy })
}

/**
 * @param {object} params
 * @param {import('@hapi/hapi').Server} params.server
 * @param {string} params.email
 * @returns {Promise<number>} how many quotes were created for the email
 */
export const countQuotesFor = async ({ server, email }) => {
  const { rows } = await server.pg.query(
    `SELECT count(*)::int AS n
       FROM quotes q
       JOIN users u ON u.id = q.quote_creator_user_id
      WHERE u.email = $1`,
    [email]
  )
  return rows[0].n
}
