/** The most file names one log message lists. */
const maxNamesListed = 20

/**
 * Names files and their sizes for a log message, as CDP keeps a log's message
 * but drops fields outside its ECS schema. Lists at most 20.
 * @param {Array<{ name: string, size: number }>} files
 * @returns {string} e.g. "2 files: a.pgp (12 bytes), b.pgp (34 bytes)"
 */
export const describeFiles = (files) => {
  if (files.length === 0) {
    return 'no files'
  }
  const listed = files
    .slice(0, maxNamesListed)
    .map(({ name, size }) => `${name} (${size} bytes)`)
  const more = files.length - listed.length
  const noun = files.length === 1 ? 'file' : 'files'
  const andMore = more > 0 ? ` and ${more} more` : ''
  return `${files.length} ${noun}: ${listed.join(', ')}` + andMore
}
