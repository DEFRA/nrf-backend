import { INVALID_EMAIL } from '../../test-utils/fixtures/emails.js'
import {
  INVALID_IDS,
  ONLY_ANGLE_BRACKETS,
  UNEXPECTED_FIELD
} from '../../test-utils/fixtures/invalid-inputs.js'
import { adminUser } from '../../test-utils/fixtures/internalStaffAccess.js'
import {
  requestDetails,
  uniqueDeveloperEmail
} from '../../test-utils/fixtures/privateBetaUsers.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import {
  addPrivateBetaUser,
  listPrivateBetaUserEmails,
  sendListRequest,
  sendRemovePrivateBetaUserRequest
} from '../../test-utils/private-beta-users-request-helpers.js'

describe('Private beta users endpoints', () => {
  const getServer = setupTestServer()

  /**
   * Adds a valid user and gives its id and email address back.
   * @param {import('../../test-utils/fixtures/privateBetaUsers.js').PrivateBetaUserOverrides} [user] Replaces the defaults
   */
  const addUser = async (user) => {
    const response = await addPrivateBetaUser({
      server: getServer(),
      overrides: user
    })
    const { id, email } = JSON.parse(response.payload)
    return { id, email }
  }

  describe('POST', () => {
    it('adds a user, and the list then shows who requested them, who added them and when', async () => {
      const server = getServer()
      const email = uniqueDeveloperEmail()

      const response = await addPrivateBetaUser({
        server,
        overrides: { email }
      })

      expect(response.statusCode).toBe(201)
      expect(JSON.parse(response.payload)).toEqual({
        id: expect.any(Number),
        email,
        ...requestDetails,
        ...adminUser,
        createdAt: expect.any(String)
      })
      const [newestUser] = JSON.parse(
        (await sendListRequest({ server })).payload
      )
      expect(newestUser).toMatchObject({
        email,
        ...requestDetails,
        ...adminUser,
        createdAt: expect.any(String)
      })
    })

    it('rejects an email address already on the list, whatever its case', async () => {
      const server = getServer()
      const { email } = await addUser()

      const response = await addPrivateBetaUser({
        server,
        overrides: { email: email.toUpperCase() }
      })

      expect(response.statusCode).toBe(409)
      const matches = (await listPrivateBetaUserEmails({ server })).filter(
        (listed) => listed.toLowerCase() === email.toLowerCase()
      )
      expect(matches).toHaveLength(1)
    })

    it('saves exactly one row when the same email address is added at once', async () => {
      const server = getServer()
      const email = uniqueDeveloperEmail()

      const responses = await Promise.all(
        [email, email.toUpperCase(), email, email.toUpperCase()].map((value) =>
          addPrivateBetaUser({ server, overrides: { email: value } })
        )
      )

      expect(
        responses.map(({ statusCode }) => statusCode).sort((a, b) => a - b)
      ).toEqual([201, 409, 409, 409])
    })

    // One failing value per shared field schema: its own test covers its rules
    it.each([
      ['no email address', { email: undefined }],
      ['no requestor', { requestor: undefined }],
      ['no Jira ticket', { jiraTicket: undefined }],
      ['no adding admin email', { createdByEmail: undefined }],
      ['no adding admin name', { createdByName: undefined }],
      ['an invalid email address', { email: INVALID_EMAIL }],
      [
        'a requestor of only angle brackets',
        { requestor: ONLY_ANGLE_BRACKETS }
      ],
      ['a Jira ticket in the wrong format', { jiraTicket: 'nrf2-1234' }],
      ['an unexpected field', UNEXPECTED_FIELD]
    ])('rejects %s and saves nothing', async (_title, overrides) => {
      const server = getServer()
      const before = await listPrivateBetaUserEmails({ server })

      const response = await addPrivateBetaUser({ server, overrides })

      expect(response.statusCode).toBe(400)
      expect(await listPrivateBetaUserEmails({ server })).toEqual(before)
    })
  })

  describe('GET', () => {
    it('lists the newest first', async () => {
      const server = getServer()
      const first = await addUser()
      const second = await addUser()

      const emails = await listPrivateBetaUserEmails({ server })

      expect(emails.indexOf(second.email)).toBeLessThan(
        emails.indexOf(first.email)
      )
    })
  })

  describe('DELETE', () => {
    it('removes the user and returns the removed row', async () => {
      const server = getServer()
      const { id, email } = await addUser()

      const response = await sendRemovePrivateBetaUserRequest({ server, id })

      expect(response.statusCode).toBe(200)
      expect(JSON.parse(response.payload)).toMatchObject({ id, email })
      expect(await listPrivateBetaUserEmails({ server })).not.toContain(email)
    })

    it('can add a user again after removing them', async () => {
      const server = getServer()
      const { id, email } = await addUser()
      await sendRemovePrivateBetaUserRequest({ server, id })

      const response = await addPrivateBetaUser({
        server,
        overrides: { email }
      })

      expect(response.statusCode).toBe(201)
    })

    it('returns not found for an id that is not on the list', async () => {
      const server = getServer()
      const { id } = await addUser()
      await sendRemovePrivateBetaUserRequest({ server, id })

      const response = await sendRemovePrivateBetaUserRequest({ server, id })

      expect(response.statusCode).toBe(404)
    })

    it.each(INVALID_IDS)('rejects the id %s', async (id) => {
      const response = await sendRemovePrivateBetaUserRequest({
        server: getServer(),
        id
      })

      expect(response.statusCode).toBe(400)
    })
  })

  it('rejects calls without the API key', async () => {
    const response = await getServer().injectWithoutApiKey({
      method: 'GET',
      url: '/private-beta-users'
    })

    expect(response.statusCode).toBe(401)
  })
})
