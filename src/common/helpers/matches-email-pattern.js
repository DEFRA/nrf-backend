/**
 * @param {object} params
 * @param {string} params.email
 * @param {string[]} params.patterns - email addresses, matched exactly, or @domain suffixes
 * @returns {boolean} whether the email matches any pattern, ignoring case
 */
export const matchesEmailPattern = ({ email, patterns }) => {
  const normalisedEmail = email.toLowerCase()

  return patterns.some((pattern) => {
    const normalisedPattern = pattern.trim().toLowerCase()

    return normalisedPattern.startsWith('@')
      ? normalisedEmail.endsWith(normalisedPattern)
      : normalisedEmail === normalisedPattern
  })
}
