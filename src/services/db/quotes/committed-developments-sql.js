import { currentLevyEdpIdSql } from '../quote_levy_history/queries.js'

/**
 * A WITH clause whose `certificate` table has one row per commitment
 * certificate in the EDP given as $1: its `reference`, its `units` and the
 * `development_reference` of the development it belongs to.
 *
 * An original and all its amendments are one development, under the original's
 * reference. An amendment belongs to its original's development only when the
 * original relied on the levy and has a certificate in the same EDP; otherwise
 * it is a development of its own. An amendment is saved with the reference of
 * its original, never of another amendment (see dbGetDevelopmentReference), so
 * there are no chains to follow.
 */
export const COMMITTED_DEVELOPMENTS_SQL = `WITH certificate AS (
       SELECT q.reference,
              COALESCE(q.residential_building_count, 0) AS units,
              COALESCE(original.reference, q.reference) AS development_reference
         FROM quotes q
         LEFT JOIN quotes original
                ON q.is_amendment AND q.is_original_nrl
               AND original.reference = q.original_nrl_reference
               AND original.commitment_certificate_created_at IS NOT NULL
               AND ${currentLevyEdpIdSql('original')} = $1
        WHERE q.commitment_certificate_created_at IS NOT NULL
          AND ${currentLevyEdpIdSql('q')} = $1
     )`
