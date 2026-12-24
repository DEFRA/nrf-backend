const UK_DAY = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric'
})

/**
 * The date six months after the UK calendar day of an instant, as YYYY-MM-DD.
 * Worked out without the database, so the two can be checked against each
 * other. A day beyond the end of the month six months on is that month's last
 * day.
 * @param {string} instant - an ISO 8601 instant
 * @returns {string}
 */
export const sixMonthsAfterUkDay = (instant) => {
  const day = Object.fromEntries(
    UK_DAY.formatToParts(new Date(instant))
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value }) => [type, Number(value)])
  )
  const lastDayOfTargetMonth = new Date(
    Date.UTC(day.year, day.month + 6, 0)
  ).getUTCDate()
  const expires = new Date(
    Date.UTC(day.year, day.month + 5, Math.min(day.day, lastDayOfTargetMonth))
  )
  return expires.toISOString().slice(0, 10)
}
