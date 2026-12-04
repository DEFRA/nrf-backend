import { config } from '../../config.js'
import { createSsclClient } from './sscl-client.js'
import { createSftpTransport } from './sftp-transport.js'
import { getSsclClient, resetSsclClient } from './get-sscl-client.js'
import { decryptAndVerify } from '../../common/helpers/sscl/pgp.js'
import { generatePgpTestKeys } from '../../test-utils/pgp-test-keys.js'
import {
  collectPulledFiles,
  nrfPgpKeysFor,
  runBeforeEachDownload,
  ssclTestLimits,
  uniqueTestFilename
} from '../../test-utils/sscl-test-helpers.js'
import { sentBySscl } from '../../test-utils/fake-sscl-test-helpers.js'
import {
  clearSftpTestFolders,
  getFromSftpTestFolder as getFromFolder,
  loadSftpTestServerConfig,
  namesInSftpTestFolder as namesInFolder,
  putInSftpTestFolder as putInFolder,
  sftpClientTestFolders as folders,
  sftpTestConnection,
  sftpTestDirections,
  sftpTestHookTimeoutMs,
  sftpTestTimeoutMs,
  sftpTestUsers
} from '../../test-utils/sftp-test-server.js'
import { ssclTestGarbageFile } from '../../test-utils/fixtures/sscl.js'

// One file, so these run in sequence against their own SFTP container folders,
// alongside the SFTP session tests.

const { push, pull } = sftpTestDirections
const fromSsclText = 'from SSCL'
const ssclTestPrefix = 'SSCL_TEST'
const nrfTestPrefix = 'NRF_TEST'
const toSsclText = 'to SSCL'

describe(
  'SSCL client over SFTP against the local SFTP server',
  { timeout: sftpTestTimeoutMs },
  () => {
    let keys
    let transport
    let client

    beforeAll(async () => {
      keys = await generatePgpTestKeys()
      transport = createSftpTransport({
        connection: sftpTestConnection(),
        pushUser: sftpTestUsers.push,
        pushFolder: folders.push,
        pullUser: sftpTestUsers.pull,
        pullFolder: folders.pull
      })
      client = createSsclClient({
        transport,
        keys: nrfPgpKeysFor(keys),
        limits: ssclTestLimits
      })
    })

    beforeEach(async () => {
      await clearSftpTestFolders({ folders })
    }, sftpTestHookTimeoutMs)

    it('pushes a file SSCL can decrypt and verify as signed by NRF', async () => {
      const filename = uniqueTestFilename(nrfTestPrefix)

      await client.pushFile({ filename, data: Buffer.from(toSsclText) })

      const pushed = await getFromFolder({
        direction: push,
        folders,
        filename,
        maxBytes: ssclTestLimits.maxFileBytes
      })
      const data = await decryptAndVerify({
        data: pushed,
        decryptionKey: keys.ssclEncryption.privateKey,
        passphrase: keys.ssclEncryption.passphrase,
        verificationKey: keys.nrf.publicKey,
        maxDecompressedBytes: ssclTestLimits.maxFileBytes
      })
      expect(data.toString()).toBe(toSsclText)
      expect(await client.listPushFolder()).toEqual([
        expect.objectContaining({ name: filename })
      ])
    })

    it('pulls a file from SSCL, stores it, then removes it from the pull folder', async () => {
      const filename = uniqueTestFilename(ssclTestPrefix)
      const fromSscl = await sentBySscl({ text: fromSsclText, pgp: keys })
      await putInFolder({ direction: pull, folders, filename, data: fromSscl })
      const { stored, onFile } = collectPulledFiles()

      const result = await client.pullFiles({ onFile })

      expect(result).toEqual({
        files: [
          {
            filename,
            size: fromSscl.length,
            status: 'received',
            sha256: expect.any(String),
            decryptedSize: fromSsclText.length
          }
        ],
        notProcessed: 0
      })
      expect(stored.map((file) => file.data.toString())).toEqual([fromSsclText])
      expect(await namesInFolder({ direction: pull, folders })).toEqual([])
    })

    it('counts a file removed between listing and download as gone', async () => {
      const filename = uniqueTestFilename(ssclTestPrefix)
      await putInFolder({
        direction: pull,
        folders,
        filename,
        data: await sentBySscl({ text: fromSsclText, pgp: keys })
      })

      const restorePullSession = runBeforeEachDownload({
        transport,
        beforeDownload: ({ session, filename: downloading }) =>
          session.remove(downloading)
      })
      try {
        const { files } = await client.pullFiles(collectPulledFiles())

        expect(files).toEqual([
          expect.objectContaining({ filename, status: 'gone' })
        ])
      } finally {
        restorePullSession()
      }
    })

    it('leaves a file that was replaced while it was being stored', async () => {
      const filename = uniqueTestFilename(ssclTestPrefix)
      await putInFolder({
        direction: pull,
        folders,
        filename,
        data: await sentBySscl({ text: 'the original', pgp: keys })
      })
      // Longer than the first, so the size shows the change even when both
      // files have the same time to the second
      const replacement = await sentBySscl({
        text: 'the replacement, longer',
        pgp: keys
      })

      const { files } = await client.pullFiles({
        onFile: async function replaceWhileStoring() {
          await transport.withPullSession((session) => session.remove(filename))
          await putInFolder({
            direction: pull,
            folders,
            filename,
            data: replacement
          })
        }
      })

      expect(files).toEqual([
        expect.objectContaining({ filename, status: 'replaced' })
      ])
      const left = await getFromFolder({
        direction: pull,
        folders,
        filename,
        maxBytes: ssclTestLimits.maxFileBytes
      })
      expect(left).toEqual(replacement)
    })

    it('leaves a file it could not store in the pull folder', async () => {
      const filename = uniqueTestFilename(ssclTestPrefix)
      await putInFolder({
        direction: pull,
        folders,
        filename,
        data: await sentBySscl({ text: fromSsclText, pgp: keys })
      })

      const { files } = await client.pullFiles({
        onFile: () => Promise.reject(new Error('database down'))
      })

      expect(files).toEqual([
        expect.objectContaining({ filename, status: 'not-stored' })
      ])
      expect(await namesInFolder({ direction: pull, folders })).toEqual([
        filename
      ])
    })

    it('leaves a pulled file that fails verification in the pull folder', async () => {
      await putInFolder({ direction: pull, folders, ...ssclTestGarbageFile })

      const { files } = await client.pullFiles(collectPulledFiles())

      expect(files).toEqual([
        expect.objectContaining({
          filename: ssclTestGarbageFile.filename,
          status: 'unverified'
        })
      ])
      expect(await namesInFolder({ direction: pull, folders })).toEqual([
        ssclTestGarbageFile.filename
      ])
    })
  }
)

describe(
  'SSCL client configured for MOVEit, against the local SFTP server',
  { timeout: sftpTestTimeoutMs },
  () => {
    const original = config.get('sscl')
    let keys

    beforeAll(async () => {
      keys = await generatePgpTestKeys()
      loadSftpTestServerConfig({ keys, folders })
      resetSsclClient()
      await clearSftpTestFolders({ folders })
    }, sftpTestHookTimeoutMs)

    afterAll(() => {
      config.load({ sscl: original })
      resetSsclClient()
    })

    it('pushes and pulls files using the base64 keys from config', async () => {
      const fromSsclFilename = uniqueTestFilename(ssclTestPrefix)
      const toSsclFilename = uniqueTestFilename(nrfTestPrefix)
      await putInFolder({
        direction: pull,
        folders,
        filename: fromSsclFilename,
        data: await sentBySscl({ text: fromSsclText, pgp: keys })
      })
      const client = await getSsclClient()

      await client.pushFile({
        filename: toSsclFilename,
        data: Buffer.from(toSsclText)
      })
      const pushed = await client.listPushFolder()
      const { files } = await client.pullFiles(collectPulledFiles())

      expect(pushed.map((file) => file.name)).toEqual([toSsclFilename])
      expect(files).toEqual([
        expect.objectContaining({
          filename: fromSsclFilename,
          status: 'received'
        })
      ])
      expect(await namesInFolder({ direction: pull, folders })).toEqual([])
    })
  }
)
