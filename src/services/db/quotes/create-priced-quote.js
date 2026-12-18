import { JOURNEY_QUOTE } from '../../../common/constants/journey.js'
import { dbSaveLevyCalculation } from '../quote_levy_history/queries.js'
import { withTransaction } from '../with-transaction.js'
import { dbCreateQuote } from './create-quote.js'
import { dbRecordImpactRequest } from './impact-assessment.js'

/**
 * Creates the quote with its first levy calculation, and records that its
 * impact assessment has been requested, all together or not at all.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Pool} params.db the connection pool
 * @param {Parameters<typeof dbCreateQuote>[0]['quoteData']} params.quoteData
 * @param {import('../quote_levy_history/queries.js').LevyCalculation} params.levy the levy priced for the quote
 * @returns {Promise<Awaited<ReturnType<typeof dbCreateQuote>> & { impactRequestedAt: Date }>}
 */
export const dbCreatePricedQuote = ({ db, quoteData, levy }) =>
  withTransaction({
    db,
    work: async (client) => {
      const quote = await dbCreateQuote({ db: client, quoteData })
      await dbSaveLevyCalculation({
        db: client,
        quoteId: quote.id,
        journey: JOURNEY_QUOTE,
        levy
      })
      const impactRequestedAt = await dbRecordImpactRequest({
        db: client,
        quoteId: quote.id
      })
      return { ...quote, impactRequestedAt }
    }
  })
