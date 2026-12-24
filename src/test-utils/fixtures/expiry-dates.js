/**
 * An instant a commitment certificate was created at, the expiry date six
 * months after its UK calendar day, and what makes the case. For the UK date
 * worked out in tests, and for the date the database generates.
 * @type {Array<[string, string, string]>}
 */
export const EXPIRY_CASES = [
  ['2026-11-18T10:00:00Z', '2027-05-18', 'six calendar months on'],
  [
    '2026-08-31T23:30:00Z',
    '2027-03-01',
    'from the UK day, when UTC is still on the day before'
  ],
  [
    '2026-10-24T23:30:00Z',
    '2027-04-25',
    'after midnight UK time on the night the clocks go back'
  ],
  ['2026-08-29T23:30:00Z', '2027-02-28', 'a day with no match six months on'],
  ['2027-08-31T12:00:00Z', '2028-02-29', 'a leap day six months on']
]
