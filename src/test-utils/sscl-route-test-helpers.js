import { fakeSsclKeysFor } from './fake-sscl.js'
import { createFakeSsclService } from './fake-sscl-service.js'
import { receiveAsFakeSscl } from './fake-sscl-test-helpers.js'
import { fakeSsclReplyTime } from './fixtures/sscl.js'
import {
  getFromSftpTestFolder,
  sftpTestTransportSettings
} from './sftp-test-server.js'
import { ssclTestLimits } from './sscl-test-helpers.js'

/**
 * @typedef {import('./pgp-test-keys.js').PgpTestKeys} PgpTestKeys
 * @typedef {import('./sftp-test-server.js').SftpContainerFolders} SftpContainerFolders
 * @typedef {{ keys: PgpTestKeys, folders: SftpContainerFolders }} SsclRouteTestParams
 */

/**
 * Puts the fake SSCL's startup reply in the SFTP container's pull folder.
 * @param {SsclRouteTestParams} params
 */
export const dropStartupReplyInSftpTestFolder = ({ keys, folders }) =>
  createFakeSsclService({
    sftp: sftpTestTransportSettings({ folders }),
    keys: fakeSsclKeysFor(keys),
    maxFileBytes: ssclTestLimits.maxFileBytes,
    now: () => fakeSsclReplyTime
  }).sendStartupReply()

/**
 * Reads a file NRF pushed to the SFTP container as the fake SSCL would.
 * @param {SsclRouteTestParams & { filename: string }} params
 * @returns {Promise<import('./fake-sscl.js').FakeSsclReceipt>}
 */
export const receivePushedFromSftpTestFolder = async ({
  keys,
  folders,
  filename
}) => {
  const data = await getFromSftpTestFolder({
    direction: 'push',
    folders,
    filename,
    maxBytes: ssclTestLimits.maxFileBytes
  })
  return receiveAsFakeSscl({
    filename,
    data,
    keys: fakeSsclKeysFor(keys),
    maxFileBytes: ssclTestLimits.maxFileBytes
  })
}
