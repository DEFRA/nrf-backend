import path from 'node:path'

import { createFakeSsclService } from './fake-sscl-service.js'
import { fakeSsclKeysFor } from './fake-sscl.js'
import { generatePgpTestKeys } from './pgp-test-keys.js'
import {
  collectPulledFiles,
  nrfPgpKeysFor,
  ssclTestLimits
} from './sscl-test-helpers.js'
import { fakeSsclReplyTime } from './fixtures/sscl.js'
import { withPlainSftpClient } from './plain-sftp-client.js'
import {
  clearSftpTestFolders,
  namesInSftpTestFolder,
  sftpTestHookTimeoutMs,
  sftpTestConnection,
  sftpTestSettings,
  sftpTestUsers
} from './sftp-test-server.js'
import { createSftpTransport } from '../services/sftp/sftp-transport.js'
import { createSsclClient } from '../services/sftp/sscl-client.js'

/**
 * Sets up tests of the fake SSCL service against the local SFTP server: new
 * PGP test keys, an NRF SSCL client using the same folders, and empty folders
 * before each test.
 * @param {Required<import('./sftp-test-server.js').SftpContainerFoldersParam>} params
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
     * @param {Partial<import('./fake-sscl-service.js').FakeSsclServiceParams>} [overrides]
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

    /**
     * Puts a file in the push folder under a name NRF's client would refuse.
     * @param {import('../services/sftp/sftp-transport.js').SsclFile} file
     */
    putPushedFileWithAnyName: ({ filename, data }) =>
      withPlainSftpClient({
        settings: sftpTestSettings({ username: sftpTestUsers.push }),
        work: (client) =>
          client.put(data, path.posix.join(folders.push, filename))
      }),

    /** Pulls with NRF's client and returns each file's name and status. */
    pullStatuses: async () =>
      (await client.pullFiles(collectPulledFiles())).files.map(
        ({ filename, status }) => ({ filename, status })
      )
  }
}
