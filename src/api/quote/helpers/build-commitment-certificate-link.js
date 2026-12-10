import { config } from '../../../config.js'

/**
 * Builds the link in the request to use confirmation email that opens the
 * quote's commitment certificate. It carries the reference and nothing else,
 * so unlike the magic link it never expires.
 *
 * @param {object} params
 * @param {string} params.reference - the quote reference (e.g. NRL-000001)
 * @returns {string} the full frontend URL
 */
export const buildCommitmentCertificateLink = ({ reference }) =>
  `${config.get('frontEndBaseUrl')}/request-to-use/commitment-certificate/${reference}`
