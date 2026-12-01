import { createFakeSsclService } from './fake-sscl-service.js'
import { fakeSsclKeysFor } from './fake-sscl.js'
import { generatePgpTestKeys } from './pgp-test-keys.js'
import {
  collectPulledFiles,
  nrfPgpKeysFor,
  ssclTestLimits
} from './sscl-test-helpers.js'
import { fakeSsclReplyTime } from './fixtures/sscl.js'
import {
  clearSftpTestFolders,
  namesInSftpTestFolder,
  sftpTestHookTimeoutMs,
  sftpTestConnection,
  sftpTestUsers
} from './sftp-test-server.js'
import { createSftpTransport } from '../services/sftp/sftp-transport.js'
import { createSsclClient } from '../services/sftp/sscl-client.js'

/**
 * Sets up tests of the fake SSCL service against the local SFTP server: new
 * PGP test keys, an NRF SSCL client using the same folders, and empty folders
 * before each test.
 * @param {{ folders: import('./sftp-test-server.js').SftpTestFolders }} params
 */
export const setupFakeSsclService = ({ folders }) => {
  let keys
  let client
  let sftp

  beforeAll(async () => {
    keys = await generatePgpTestKeys()
    sftp = {
      connection: sftpTestConnection(),
      pushUser: sftpTestUsers.push,
      pushFolder: folders.push,
      pullUser: sftpTestUsers.pull,
      pullFolder: folders.pull
    }
    client = createSsclClient({
      transport: createSftpTransport(sftp),
      keys: nrfPgpKeysFor(keys),
      limits: ssclTestLimits
    })
  })

  beforeEach(async () => {
    await clearSftpTestFolders({ folders })
  }, sftpTestHookTimeoutMs)

  return {
    /** NRF's SSCL client, pushing to and pulling from the same folders. */
    getClient: () => client,

    getPgpKeys: () => keys,

    /**
     * A fake SSCL service on the test folders, with its clock fixed at
     * fakeSsclReplyTime.
     * @param {Partial<Parameters<typeof createFakeSsclService>[0]>} [overrides]
     */
    createService: (overrides) =>
      createFakeSsclService({
        sftp,
        keys: fakeSsclKeysFor(keys),
        maxFileBytes: ssclTestLimits.maxFileBytes,
        now: () => fakeSsclReplyTime,
        ...overrides
      }),

    /**
     * The names of the files in one of the test folders.
     * @param {import('./sftp-test-server.js').SftpTestDirection} direction
     */
    namesIn: (direction) => namesInSftpTestFolder({ direction, folders }),

    /** Pulls with NRF's client and returns each file's name and status. */
    pullStatuses: async () =>
      (await client.pullFiles(collectPulledFiles())).files.map(
        ({ filename, status }) => ({ filename, status })
      )
  }
}
