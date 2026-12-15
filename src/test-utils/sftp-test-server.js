import { config } from '../config.js'
import { resetSsclClient } from '../services/sftp/get-sscl-client.js'
import { withSftpSession } from '../services/sftp/sftp-client.js'
import { toBase64 } from './base64.js'
import { generatePgpTestKeys } from './pgp-test-keys.js'
import { emptySftpFolder, withPlainSftpClient } from './plain-sftp-client.js'
import { readSftpTestKey, sftpTestKeyFiles } from './sftp-test-keys.js'
import { pgpConfigFor } from './sscl-test-helpers.js'

/**
 * @typedef {import('../services/sftp/sftp-client.js').SftpConnectionSettings} SftpConnectionSettings
 * @typedef {import('../services/sftp/sftp-client.js').SftpSession} SftpSession
 * @typedef {import('./pgp-test-keys.js').PgpTestKeys} PgpTestKeys
 * @typedef {{ push: string, pull: string }} SftpContainerFolders
 * @typedef {'push' | 'pull'} SftpTestDirection
 * @typedef {Partial<Pick<SftpConnectionSettings, 'hostKey' | 'proxyUrl'>>} SftpTestOverrides
 * @typedef {{ folders?: SftpContainerFolders }} SftpContainerFoldersParam
 * @typedef {{ direction: SftpTestDirection } & SftpContainerFoldersParam} SftpContainerFolderParams
 */

export const sftpContainerFolders = {
  push: '/Interfaces/DEF/Test/NRLIn',
  pull: '/Interfaces/DEF/Test/NRLOut'
}

/**
 * Separate folders for the SSCL client integration tests, so they run
 * alongside the SFTP session ones.
 */
export const sftpClientTestFolders = {
  push: '/Interfaces/DEF/ClientTest/NRLIn',
  pull: '/Interfaces/DEF/ClientTest/NRLOut'
}

/**
 * Separate folders for the route tests, which run alongside the SFTP
 * integration tests.
 */
export const sftpRouteTestFolders = {
  push: '/Interfaces/DEF/RouteTest/NRLIn',
  pull: '/Interfaces/DEF/RouteTest/NRLOut'
}

/** Separate folders for the fake SSCL service tests. */
export const sftpFakeSsclTestFolders = {
  push: '/Interfaces/DEF/FakeSsclTest/NRLIn',
  pull: '/Interfaces/DEF/FakeSsclTest/NRLOut'
}

/** @type {{ push: 'push', pull: 'pull' }} */
export const sftpTestDirections = { push: 'push', pull: 'pull' }

/**
 * Time limit for test hooks that connect to the SFTP container: the first SSH
 * handshake can take over vitest's 10 second default while other test files
 * compete for the CPU, more so where the amd64-only image is emulated.
 */
export const sftpTestHookTimeoutMs = 30000

/**
 * Time limit for each test against the SFTP container: a test makes several
 * SSH connections, each of which can be slow for the same reason.
 */
export const sftpTestTimeoutMs = 20000

export const sftpTestUsers = {
  push: 'CDDEFTNRLIn',
  pull: 'CDDEFTNRLOut'
}

/**
 * Connection settings for the local atmoz/sftp test container without a
 * username, for code that logs in as both the push and pull users. Uses the
 * throwaway keys written by the vitest global setup.
 * @param {SftpTestOverrides} [overrides]
 */
export const sftpTestConnection = ({ hostKey, proxyUrl } = {}) => ({
  host: '127.0.0.1',
  port: 2223,
  privateKey: readSftpTestKey({ keyFileName: sftpTestKeyFiles.clientPrivate }),
  hostKey:
    hostKey ?? readSftpTestKey({ keyFileName: sftpTestKeyFiles.hostPublic }),
  timeoutMs: 10000,
  proxyUrl
})

/**
 * SFTP transport settings for the local SFTP test container, as the push and
 * pull users on the folders given.
 * @param {{ folders: { push: string, pull: string } }} params
 * @returns {import('../services/sftp/sftp-transport.js').SftpTransportSettings}
 */
export const sftpTestTransportSettings = ({ folders }) => ({
  connection: sftpTestConnection(),
  pushUser: sftpTestUsers.push,
  pushFolder: folders.push,
  pullUser: sftpTestUsers.pull,
  pullFolder: folders.pull
})

/**
 * Connection settings for the local SFTP test container, logging in as one
 * user.
 * @param {{ username: string } & SftpTestOverrides} params
 */
export const sftpTestSettings = ({ username, ...overrides }) => ({
  ...sftpTestConnection(overrides),
  username
})

/**
 * Runs work in an SFTP session as the push or pull user.
 * @template T
 * @param {{ direction: SftpTestDirection, work: (session: SftpSession) => Promise<T> } & SftpTestOverrides} params
 * @returns {Promise<T>}
 */
export const asSftpTestUser = ({ direction, work, ...overrides }) =>
  withSftpSession({
    settings: sftpTestSettings({
      username: sftpTestUsers[direction],
      ...overrides
    }),
    work
  })

/**
 * @param {Required<SftpContainerFolderParams>} params
 */
const clearSftpTestFolder = ({ direction, folders }) =>
  withPlainSftpClient({
    settings: sftpTestSettings({ username: sftpTestUsers[direction] }),
    work: (client) => emptySftpFolder({ client, folder: folders[direction] })
  })

/**
 * Empties the push and pull folders on the local SFTP server, so files left by
 * earlier runs don't build up. Removes files with unsafe names too. Clears
 * both at once, as each needs its own SSH connection, which is slow where the
 * SFTP image runs emulated.
 * @param {SftpContainerFoldersParam} [params]
 */
export const clearSftpTestFolders = async ({
  folders = sftpContainerFolders
} = {}) => {
  await Promise.all(
    Object.values(sftpTestDirections).map((direction) =>
      clearSftpTestFolder({ direction, folders })
    )
  )
}

/**
 * @param {SftpContainerFolderParams & { filename: string, data: Buffer }} params
 */
export const putInSftpTestFolder = ({
  direction,
  filename,
  data,
  folders = sftpContainerFolders
}) =>
  asSftpTestUser({
    direction,
    work: (session) =>
      session.upload({ folder: folders[direction], filename, data })
  })

/**
 * @param {SftpContainerFolderParams & { filename: string, maxBytes: number }} params
 * @returns {Promise<Buffer>}
 */
export const getFromSftpTestFolder = ({
  direction,
  filename,
  maxBytes,
  folders = sftpContainerFolders
}) =>
  asSftpTestUser({
    direction,
    work: (session) =>
      session.download({ folder: folders[direction], filename, maxBytes })
  })

/**
 * @param {SftpContainerFolderParams} params
 */
export const namesInSftpTestFolder = async ({
  direction,
  folders = sftpContainerFolders
}) =>
  (
    await asSftpTestUser({
      direction,
      work: (session) => session.list(folders[direction])
    })
  ).map((file) => file.name)

/**
 * Loads SSCL config pointing at the local SFTP server, with the given PGP test
 * keys, as the backend would read it from the environment.
 * @param {{ keys: PgpTestKeys } & SftpContainerFoldersParam} params
 */
export const loadSftpTestServerConfig = ({
  keys,
  folders = sftpContainerFolders
}) => {
  const { host, port, privateKey, hostKey } = sftpTestConnection()
  config.load({
    sscl: {
      sftp: {
        host,
        port,
        hostKey: toBase64(hostKey),
        privateKey: toBase64(privateKey),
        pushUser: sftpTestUsers.push,
        pushFolder: folders.push,
        pullUser: sftpTestUsers.pull,
        pullFolder: folders.pull
      },
      pgp: pgpConfigFor(keys)
    }
  })
}

/**
 * Time limit for each route test: a request opens a push and a pull session,
 * which is slow where the SFTP image runs emulated.
 */
export const sftpRouteTestTimeoutMs = 30000

/**
 * A request to the SSCL test route, for `server.inject`.
 * @param {Partial<import('@hapi/hapi').ServerInjectOptions>} [options] - other
 *   inject options, such as headers or payload
 */
export const sftpTestFileRequest = (options) => ({
  method: 'POST',
  url: '/sftp/test-file',
  ...options
})

/**
 * A request to the SSCL route that only pulls, for `server.inject`.
 * @param {Partial<import('@hapi/hapi').ServerInjectOptions>} [options] - other
 *   inject options, such as headers or payload
 */
export const sftpTestPullRequest = (options) => ({
  method: 'POST',
  url: '/sftp/test-pull',
  ...options
})

/**
 * Sets up a describe block of route tests against the SFTP container: makes
 * PGP keys and points the MOVEit settings at the route test folders with the
 * test routes on, empties the folders before each test, and puts the settings
 * back afterwards.
 * @returns {{ keys?: PgpTestKeys }} holds the keys once the tests start
 */
export const useSftpRouteTestConfig = () => {
  const original = config.get('sscl')
  /** @type {{ keys?: PgpTestKeys }} */
  const context = {}

  beforeAll(async () => {
    context.keys = await generatePgpTestKeys()
    loadSftpRouteTestConfig({
      keys: context.keys,
      folders: sftpRouteTestFolders
    })
  })

  afterAll(() => {
    config.load({ sscl: original })
    resetSsclClient()
  })

  beforeEach(async () => {
    await clearSftpTestFolders({ folders: sftpRouteTestFolders })
  }, sftpTestHookTimeoutMs)

  return context
}

/**
 * Points the MOVEit settings at the SFTP container with the test route on,
 * and drops any SSCL client built from earlier settings.
 * @param {{ keys: PgpTestKeys } & SftpContainerFoldersParam} params
 */
export const loadSftpRouteTestConfig = ({ keys, folders }) => {
  loadSftpTestServerConfig({ keys, folders })
  config.set('sscl.testEnabled', true)
  resetSsclClient()
}
