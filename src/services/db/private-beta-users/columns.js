export const PRIVATE_BETA_USER_COLUMNS = `id,
  email,
  requestor,
  jira_ticket AS "jiraTicket",
  created_by_email AS "createdByEmail",
  created_by_name AS "createdByName",
  created_at AS "createdAt"`

/**
 * @typedef {object} PrivateBetaUser
 * @property {number} id
 * @property {string} email Email address of the invited developer
 * @property {string} requestor Name of the person who asked for them to be invited
 * @property {string} jiraTicket Jira ticket of the request, NRF2- followed by 1 to 10 digits
 * @property {string} createdByEmail Entra ID email of the admin who added them
 * @property {string} createdByName Entra ID name of the admin who added them
 * @property {Date} createdAt
 */

/**
 * The details that add a user to the list.
 * @typedef {Omit<PrivateBetaUser, 'id' | 'createdAt'>} NewPrivateBetaUser
 */
