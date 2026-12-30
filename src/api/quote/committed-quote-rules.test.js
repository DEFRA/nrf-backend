import { dbSaveQuoteLpas } from '../../services/db/quotes/save-quote-lpas.js'
import {
  JOURNEY_QUOTE,
  JOURNEY_REQUEST_TO_USE
} from '../../common/constants/journey.js'
import {
  allowCommittedChanges,
  changeCommittedQuote
} from '../../test-utils/allow-committed-changes.js'
import { QUOTE_LPA_NAMES } from '../../test-utils/fixtures/lpas.js'
import {
  anotherEdp,
  changedImpact,
  commitmentLevy,
  commitmentLevyStoredAmounts,
  validEdpsPayload
} from '../../test-utils/fixtures/quotePayloads.js'
import {
  boundaryLpasHandler,
  setupImpactAssessorMswServer
} from '../../test-utils/impact-assessor-handlers.js'
import { mockNotifyClient } from '../../test-utils/mock-notify-client.js'
import {
  addLevyCalculation,
  completeRequestToUse,
  createQuoteWithEdps,
  getQuote,
  getQuoteId,
  sendCommitmentCertificateRequest,
  sendImpactAssessment,
  uniqueCommitmentOrganisation,
  uniqueCommitmentUser,
  uniqueEmail,
  uniqueUserCommitmentCertificatePayload
} from '../../test-utils/quote-request-helpers.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'

vi.mock('@defra/cdp-auditing')
vi.mock('../../services/send-email/notify-client.js')
vi.mock('../../services/sns/publish-event.js')

const mswServer = setupImpactAssessorMswServer()

const CHANGE_COMMITTED_LEVY = `UPDATE quote_levy_history
    SET levy_provisional_amount = 999
  WHERE journey = 'request_to_use'
    AND quote_id = (SELECT id FROM quotes WHERE reference = $1)`

// Makes the row that priced the quote its latest, and so its levy
const MAKE_EARLIER_LEVY_LATEST = `UPDATE quote_levy_history
    SET created_at = now() + interval '1 day'
  WHERE journey = 'quote'
    AND quote_id = (SELECT id FROM quotes WHERE reference = $1)`

const DELETE_COMMITTED_LEVY = `DELETE FROM quote_levy_history
  WHERE journey = 'request_to_use'
    AND quote_id = (SELECT id FROM quotes WHERE reference = $1)`

// SQL for a value none of the quote's text columns hold
const CHANGED_TEXT = "'Changed'"

const committedLevyRefusal = {
  code: '23001',
  constraint: 'tr_quote_levy_history_committed'
}

const committedQuoteRefusal = {
  code: '23001',
  constraint: 'tr_quotes_committed'
}

describe('What the database refuses once a quote has a commitment certificate', () => {
  const getServer = setupTestServer()
  let reference

  const readQuote = () => getQuote({ server: getServer(), reference })

  beforeEach(async () => {
    mockNotifyClient()
    reference = await completeRequestToUse({
      server: getServer(),
      payload: { organisation: uniqueCommitmentOrganisation() }
    })
  })

  it('still lets the request that creates the certificate save its levy', async () => {
    const { commitmentCertificate, edps } = await readQuote()

    expect(commitmentCertificate.templateVersion).toBe(1)
    expect(edps[0].levyGbp).toMatchObject({
      journey: 'request_to_use',
      amountExcludingVat: commitmentLevyStoredAmounts.provisionalAmount,
      amountInflationAdjusted:
        commitmentLevyStoredAmounts.inflationAdjustedAmount,
      units: commitmentLevy.units
    })
  })

  describe('the levy', () => {
    it.each([
      ['a change to the committed row', CHANGE_COMMITTED_LEVY],
      [
        'a change that makes an earlier row the latest',
        MAKE_EARLIER_LEVY_LATEST
      ],
      ['a delete of the committed row on its own', DELETE_COMMITTED_LEVY]
    ])('refuses %s', async (_change, sql) => {
      const before = await readQuote()

      await expect(
        getServer().pg.query(sql, [reference])
      ).rejects.toMatchObject(committedLevyRefusal)

      expect(await readQuote()).toEqual(before)
    })

    it.each([
      ['a later quote journey calculation', JOURNEY_QUOTE, commitmentLevy],
      [
        'a committed row for another EDP',
        JOURNEY_REQUEST_TO_USE,
        { ...commitmentLevy, ...anotherEdp }
      ]
    ])('refuses to add %s', async (_row, journey, levy) => {
      const before = await readQuote()

      await expect(
        addLevyCalculation({ server: getServer(), reference, journey, levy })
      ).rejects.toMatchObject(committedLevyRefusal)

      expect(await readQuote()).toEqual(before)
    })

    it("refuses to move another quote's levy row to the quote", async () => {
      const server = getServer()
      const other = await createQuoteWithEdps(server)
      const before = await readQuote()

      await expect(
        server.pg.query(
          `UPDATE quote_levy_history
              SET quote_id = (SELECT id FROM quotes WHERE reference = $1)
            WHERE quote_id = (SELECT id FROM quotes WHERE reference = $2)`,
          [reference, other]
        )
      ).rejects.toMatchObject(committedLevyRefusal)

      expect(await readQuote()).toEqual(before)
    })
  })

  describe('the saved details', () => {
    it.each([
      [
        'commitment_certificate_created_at',
        "commitment_certificate_created_at + interval '1 day'"
      ],
      ['commitment_certificate_template_version', '99'],
      ['developer_organisation_name', CHANGED_TEXT],
      ['developer_full_name', CHANGED_TEXT],
      ['address_line1', CHANGED_TEXT],
      ['address_line2', CHANGED_TEXT],
      ['town_or_city', CHANGED_TEXT],
      ['county', CHANGED_TEXT],
      ['postcode', CHANGED_TEXT],
      ['is_amendment', 'true'],
      ['is_original_nrl', 'true'],
      ['original_nrl_reference', CHANGED_TEXT],
      ['planning_type', CHANGED_TEXT],
      ['residential_building_count', '999'],
      ['boundary_entry_type', "'upload'"],
      ['boundary_geodata', 'ST_Translate(boundary_geodata, 100, 0)'],
      ['boundary_filename', "'changed.geojson'"],
      ['user_id', 'NULL'],
      ['organisation_defra_id', 'NULL']
    ])('refuses a change to %s', async (column, newValue) => {
      const before = await readQuote()

      await expect(
        getServer().pg.query(
          `UPDATE quotes SET ${column} = ${newValue} WHERE reference = $1`,
          [reference]
        )
      ).rejects.toMatchObject(committedQuoteRefusal)

      expect(await readQuote()).toEqual(before)
    })
  })

  describe('what is written later', () => {
    it('saves an impact assessment that arrives after the certificate', async () => {
      const server = getServer()

      await sendImpactAssessment({
        server,
        reference,
        edps: [{ ...validEdpsPayload.edps[0], impact: changedImpact }]
      })

      expect((await readQuote()).edps[0].impact).toEqual(changedImpact)
    })

    it('saves the LPAs a retry finds when the lookup for the certificate found none', async () => {
      const server = getServer()
      mswServer.use(boundaryLpasHandler([]))
      const committed = await completeRequestToUse({ server })
      const before = await getQuote({ server, reference: committed })

      await dbSaveQuoteLpas({
        db: server.pg,
        quoteId: await getQuoteId({ server, reference: committed }),
        lpaNames: QUOTE_LPA_NAMES
      })

      const after = await getQuote({ server, reference: committed })
      expect(before.lpaNames).toEqual([])
      expect(after.lpaNames).toEqual(QUOTE_LPA_NAMES)
    })

    it("moves a committed quote to its creator's Defra ID user when their users are merged", async () => {
      const server = getServer()
      const newEmail = uniqueEmail()
      const committed = await createQuoteWithEdps(server, { email: newEmail })
      await sendCommitmentCertificateRequest({
        server,
        reference: committed,
        payload: uniqueUserCommitmentCertificatePayload()
      })
      const user = uniqueCommitmentUser()
      await completeRequestToUse({ server, payload: { user } })

      const later = await completeRequestToUse({
        server,
        payload: { user: { ...user, email: newEmail } }
      })

      const { userId } = await getQuote({ server, reference: later })
      const quote = await getQuote({ server, reference: committed })
      expect(quote.commitmentCertificate).not.toBeNull()
      expect(quote.quoteCreatorUserId).toBe(userId)
    })
  })

  describe('the switch for migrations', () => {
    it('accepts a change to the committed row', async () => {
      await changeCommittedQuote({
        db: getServer().pg,
        sql: CHANGE_COMMITTED_LEVY,
        values: [reference]
      })

      const { edps } = await readQuote()
      expect(edps[0].levyGbp.amountExcludingVat).toBe('999.00')
    })

    it('accepts a change to the saved details', async () => {
      await changeCommittedQuote({
        db: getServer().pg,
        sql: 'UPDATE quotes SET developer_full_name = $2 WHERE reference = $1',
        values: [reference, 'Corrected Name']
      })

      expect((await readQuote()).developerFullName).toBe('Corrected Name')
    })

    it('ends with its transaction, even on the same connection', async () => {
      const client = await getServer().pg.connect()
      try {
        await client.query('BEGIN')
        await allowCommittedChanges(client)
        await client.query(CHANGE_COMMITTED_LEVY, [reference])
        await client.query('COMMIT')

        await expect(
          client.query(CHANGE_COMMITTED_LEVY, [reference])
        ).rejects.toMatchObject(committedLevyRefusal)
      } finally {
        client.release()
      }
    })
  })
})
