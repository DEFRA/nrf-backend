import { createLogger } from '../common/helpers/logging/logger.js'
import { partialSuffix } from '../services/sftp/partial-suffix.js'
import {
  checkPushedFilename,
  receivePushedFile,
  ssclPushFilenamePattern
} from './fake-sscl.js'

const logger = createLogger()

/**
 * @typedef {import('../services/sftp/sftp-client.js').SftpFile} SftpFile
 * @typedef {{ session: import('../services/sftp/sftp-client.js').SftpSession, file: SftpFile }} PushedFile
 */

/**
 * @typedef {{
 *   filename: string,
 *   receivedAt: string,
 *   size: number,
 *   accepted: boolean,
 *   problems: string[],
 *   replyFilename?: string
 * }} FakeSsclRecord
 */

/**
 * What the inbox takes files from and checks them with.
 * @typedef {object} FakeSsclInboxParams
 * @property {ReturnType<typeof import('./fake-sscl-folders.js').createFakeSsclFolders>} folders
 * @property {string} pushFolder
 * @property {import('./fake-sscl.js').FakeSsclKeys} keys
 * @property {number} maxFileBytes
 * @property {() => Date} now
 */

/**
 * Takes files out of the push folder, checking each with the fake SSCL rules.
 * @param {FakeSsclInboxParams} params
 */
export function createFakeSsclInbox({
  folders,
  pushFolder,
  keys,
  maxFileBytes,
  now
}) {
  /** @type {FakeSsclRecord[]} */
  const records = []
  const archivedNames = new Set()

  /**
   * Checks a file, without downloading one too large to accept or one with a
   * bad name, which may not be safe to download.
   * @param {PushedFile} params
   * @returns {Promise<Pick<FakeSsclRecord, 'accepted' | 'problems'>>}
   */
  const checkFile = async ({ session, file }) => {
    const problems = checkPushedFilename({ filename: file.name, archivedNames })
    if (file.size > maxFileBytes) {
      problems.push(`File is over ${maxFileBytes} bytes`)
      return { accepted: false, problems }
    }
    if (!ssclPushFilenamePattern.test(file.name)) {
      return { accepted: false, problems }
    }
    const data = await session.download({
      folder: pushFolder,
      filename: file.name,
      maxBytes: maxFileBytes,
      size: file.size
    })
    return receivePushedFile({
      filename: file.name,
      data,
      keys,
      maxFileBytes,
      archivedNames
    })
  }

  /**
   * Takes a pushed file out of the push folder, then records it, so a file
   * that could not be removed is checked again and recorded only once.
   * @param {PushedFile} params
   * @returns {Promise<FakeSsclRecord>}
   */
  const takeFile = async ({ session, file }) => {
    const { accepted, problems } = await checkFile({ session, file })
    await (ssclPushFilenamePattern.test(file.name)
      ? session.remove({ folder: pushFolder, filename: file.name })
      : folders.removePushedFileWithAnyName(file.name))
    archivedNames.add(file.name)
    const entry = {
      filename: file.name,
      receivedAt: now().toISOString(),
      size: file.size,
      accepted,
      problems
    }
    records.push(entry)
    return entry
  }

  /**
   * A file that cannot be taken is left, and the others are still taken.
   * @param {PushedFile['session']} session
   * @returns {Promise<FakeSsclRecord[]>}
   */
  const takePushedFiles = async (session) => {
    const files = (await session.list(pushFolder)).filter(
      (file) => !file.name.endsWith(partialSuffix)
    )
    const taken = []
    for (const file of files) {
      try {
        taken.push(await takeFile({ session, file }))
      } catch (error) {
        logger.error(
          error,
          `Fake SSCL could not take ${JSON.stringify(file.name)}`
        )
      }
    }
    return taken
  }

  return {
    records: () => [...records],

    /**
     * Takes every complete file, skipping `.part` files, which NRF is still
     * uploading.
     * @returns {Promise<FakeSsclRecord[]>} what was received this time
     */
    takePushedFiles: () => folders.inPushFolder(takePushedFiles)
  }
}
