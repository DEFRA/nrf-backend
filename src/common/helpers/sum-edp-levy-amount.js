/**
 * Sums one levy amount across a quote's EDPs. Each amount is a number from
 * the PATCH payload or a string from the database (NUMERIC columns).
 * @param {object} params
 * @param {Array<{ levyGbp: Record<string, number | string> }>} params.edps
 * @param {string} params.amount - the levyGbp field to sum
 * @returns {number}
 */
export const sumEdpLevyAmount = ({ edps, amount }) =>
  edps.reduce((total, { levyGbp }) => total + Number(levyGbp[amount]), 0)
