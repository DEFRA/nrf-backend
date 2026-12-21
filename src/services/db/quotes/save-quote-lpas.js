import { toLpasColumn } from './lpas-column.js'

/**
 * Saves the LPA names on a quote that has none, leaving any that something
 * else has saved in the meantime.
 *
 * @param {object} params
 * @param {import('../../../common/helpers/postgres.js').Db} params.db
 * @param {number} params.quoteId
 * @param {string[]} params.lpaNames - not empty
 * @returns {Promise<boolean>} true when the names were saved
 */
export const dbSaveQuoteLpas = async ({ db, quoteId, lpaNames }) => {
  const { rowCount } = await db.query(
    'UPDATE quotes SET lpas = $2 WHERE id = $1 AND lpas IS NULL',
    [quoteId, toLpasColumn(lpaNames)]
  )
  return rowCount > 0
}
