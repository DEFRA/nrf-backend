import { config } from '../../../config.js'

/**
 * Builds the link in the request to use confirmation email that starts the
 * request to use journey again. It goes to the service start page rather than
 * to the enter NRL reference page with this quote's reference filled in: a
 * quote that already has a commitment certificate is turned away there.
 *
 * @returns {string} the full frontend URL of the start page
 */
export const buildStartPageLink = () =>
  `${config.get('frontEndBaseUrl')}/manage/start-page`
