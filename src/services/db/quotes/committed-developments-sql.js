import { currentLevyEdpIdSql } from '../quote_levy_history/queries.js'

/**
 * A WITH clause that groups the commitment certificates in the EDP given as
 * $1 into developments. Its `development` table has one row per certificate,
 * with the `reference` and `units` of the certificate and the
 * `first_reference` of the development it belongs to.
 *
 * An original and all its amendments are one development, whichever of its
 * certificates each amendment names. An amendment belongs to its original's
 * development only when the original relied on the levy and has a certificate
 * in the same EDP; otherwise it starts a development of its own.
 */
export const COMMITTED_DEVELOPMENTS_SQL = `WITH RECURSIVE committed AS (
       SELECT q.reference,
              COALESCE(q.residential_building_count, 0) AS units,
              CASE WHEN q.is_amendment AND q.is_original_nrl AND q.original_nrl_reference <> q.reference
                   THEN q.original_nrl_reference
              END AS original_reference
         FROM quotes q
        WHERE q.commitment_certificate_created_at IS NOT NULL
          AND ${currentLevyEdpIdSql('q')} = $1
     ), development AS (
       SELECT c.reference AS first_reference, c.reference, c.units
         FROM committed c
        WHERE NOT EXISTS (SELECT 1 FROM committed original WHERE original.reference = c.original_reference)
       UNION ALL
       SELECT d.first_reference, amendment.reference, amendment.units
         FROM development d
         JOIN committed amendment ON amendment.original_reference = d.reference
     )`
