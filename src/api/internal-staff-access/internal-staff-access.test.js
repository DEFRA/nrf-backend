import { INVALID_EMAIL } from '../../test-utils/fixtures/emails.js'
import {
  INVALID_IDS,
  ONLY_ANGLE_BRACKETS,
  UNEXPECTED_FIELD
} from '../../test-utils/fixtures/invalid-inputs.js'
import { setupTestServer } from '../../test-utils/setup-test-server.js'
import {
  sendAddRequest,
  sendCheckRequest,
  sendDeleteRequest,
  sendListRequest
} from '../../test-utils/internal-staff-access-request-helpers.js'
import {
  adminUser,
  COMMITMENT_CERTIFICATE_ACCESS,
  uniqueStaffEmail,
  validAddPayload
} from '../../test-utils/fixtures/internalStaffAccess.js'

describe('Internal staff access endpoints', () => {
  const getServer = setupTestServer()

  const add = (overrides) =>
    sendAddRequest({ server: getServer(), payload: validAddPayload(overrides) })

  const listEmails = async () => {
    const response = await sendListRequest({
      server: getServer(),
      accessType: COMMITMENT_CERTIFICATE_ACCESS
    })
    return JSON.parse(response.payload).map(({ email }) => email)
  }

  describe('POST', () => {
    it('adds a person and records who added them', async () => {
      const email = uniqueStaffEmail()

      const response = await add({ email })

      expect(response.statusCode).toBe(201)
      expect(JSON.parse(response.payload)).toEqual({
        id: expect.any(Number),
        email,
        accessType: COMMITMENT_CERTIFICATE_ACCESS,
        ...adminUser,
        createdAt: expect.any(String)
      })
      expect(await listEmails()).toContain(email)
    })

    it('rejects an email already on the list, whatever its case', async () => {
      const email = uniqueStaffEmail()
      await add({ email })

      const response = await add({ email: email.toUpperCase() })

      expect(response.statusCode).toBe(409)
      const matches = (await listEmails()).filter(
        (listed) => listed.toLowerCase() === email.toLowerCase()
      )
      expect(matches).toHaveLength(1)
    })

    it('saves exactly one row when the same email is added at once', async () => {
      const email = uniqueStaffEmail()

      const responses = await Promise.all(
        [email, email.toUpperCase(), email, email.toUpperCase()].map((value) =>
          add({ email: value })
        )
      )

      expect(
        responses.map(({ statusCode }) => statusCode).sort((a, b) => a - b)
      ).toEqual([201, 409, 409, 409])
    })

    it.each([
      ['no email', { email: undefined }],
      ['an invalid email', { email: INVALID_EMAIL }],
      ['an unknown access type', { accessType: 'admin' }],
      ['no access type', { accessType: undefined }],
      ['no adding admin email', { createdByEmail: undefined }],
      [
        'an adding admin name of only angle brackets',
        { createdByName: ONLY_ANGLE_BRACKETS }
      ],
      ['an unexpected field', UNEXPECTED_FIELD],
      [
        'an email over 254 characters',
        { email: `${'a'.repeat(250)}@defra.gov.uk` }
      ],
      [
        'an adding admin name over 255 characters',
        { createdByName: 'a'.repeat(256) }
      ],
      ['an adding admin name of only spaces', { createdByName: '   ' }]
    ])('rejects %s and saves nothing', async (_title, overrides) => {
      const email = uniqueStaffEmail()

      const response = await add({ email, ...overrides })

      expect(response.statusCode).toBe(400)
      expect(await listEmails()).not.toContain(email)
    })
  })

  describe('GET', () => {
    it('lists the newest first', async () => {
      const first = uniqueStaffEmail()
      const second = uniqueStaffEmail()
      await add({ email: first })
      await add({ email: second })

      const emails = await listEmails()

      expect(emails.indexOf(second)).toBeLessThan(emails.indexOf(first))
    })

    it('requires a known access type', async () => {
      const missing = await sendListRequest({ server: getServer() })
      const unknown = await sendListRequest({
        server: getServer(),
        accessType: 'admin'
      })

      expect(missing.statusCode).toBe(400)
      expect(unknown.statusCode).toBe(400)
    })
  })

  describe('POST /check', () => {
    const check = async (payload) => {
      const response = await sendCheckRequest({ server: getServer(), payload })
      return { response, body: JSON.parse(response.payload) }
    }

    it('says a listed email has access, whatever its case', async () => {
      const email = uniqueStaffEmail()
      await add({ email })

      const exact = await check({
        accessType: COMMITMENT_CERTIFICATE_ACCESS,
        email
      })
      const upper = await check({
        accessType: COMMITMENT_CERTIFICATE_ACCESS,
        email: email.toUpperCase()
      })

      expect(exact.body).toEqual({ hasAccess: true })
      expect(upper.body).toEqual({ hasAccess: true })
    })

    it('says an email that is not listed has no access', async () => {
      const { response, body } = await check({
        accessType: COMMITMENT_CERTIFICATE_ACCESS,
        email: uniqueStaffEmail()
      })

      expect(response.statusCode).toBe(200)
      expect(body).toEqual({ hasAccess: false })
    })

    it('says an email has no access once it is removed', async () => {
      const email = uniqueStaffEmail()
      const { id } = JSON.parse((await add({ email })).payload)
      await sendDeleteRequest({ server: getServer(), id })

      const { body } = await check({
        accessType: COMMITMENT_CERTIFICATE_ACCESS,
        email
      })

      expect(body).toEqual({ hasAccess: false })
    })

    it.each([
      ['no email', { email: undefined }],
      ['an invalid email', { email: INVALID_EMAIL }],
      ['an unknown access type', { accessType: 'admin' }],
      ['an unexpected field', UNEXPECTED_FIELD]
    ])('rejects %s', async (_title, overrides) => {
      const { response } = await check({
        accessType: COMMITMENT_CERTIFICATE_ACCESS,
        email: uniqueStaffEmail(),
        ...overrides
      })

      expect(response.statusCode).toBe(400)
    })
  })

  describe('DELETE', () => {
    it('removes the person and returns the removed row', async () => {
      const email = uniqueStaffEmail()
      const { id } = JSON.parse((await add({ email })).payload)

      const response = await sendDeleteRequest({ server: getServer(), id })

      expect(response.statusCode).toBe(200)
      expect(JSON.parse(response.payload)).toMatchObject({ id, email })
      expect(await listEmails()).not.toContain(email)
    })

    it('can add a person again after removing them', async () => {
      const email = uniqueStaffEmail()
      const { id } = JSON.parse((await add({ email })).payload)
      await sendDeleteRequest({ server: getServer(), id })

      const response = await add({ email })

      expect(response.statusCode).toBe(201)
    })

    it('returns not found for an id that is not on the list', async () => {
      const { id } = JSON.parse((await add()).payload)
      await sendDeleteRequest({ server: getServer(), id })

      const response = await sendDeleteRequest({ server: getServer(), id })

      expect(response.statusCode).toBe(404)
    })

    it.each(INVALID_IDS)('rejects the id %s', async (id) => {
      const response = await sendDeleteRequest({ server: getServer(), id })

      expect(response.statusCode).toBe(400)
    })
  })

  it('rejects calls without the API key', async () => {
    const response = await getServer().injectWithoutApiKey({
      method: 'GET',
      url: `/internal-staff-access?accessType=${COMMITMENT_CERTIFICATE_ACCESS}`
    })

    expect(response.statusCode).toBe(401)
  })
})
