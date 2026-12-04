import { isNoSuchFileError } from '../../common/helpers/sscl/sscl-errors.js'
import { startConnectProxy } from '../../test-utils/connect-proxy.js'
import { startTcpForwarder } from '../../test-utils/tcp-forwarder.js'
import { withSftpSession } from './sftp-client.js'
import { uniqueTestFilename } from '../../test-utils/sscl-test-helpers.js'
import {
  asSftpTestUser as asUser,
  clearSftpTestFolders,
  getFromSftpTestFolder as getFromFolder,
  namesInSftpTestFolder as namesInFolder,
  putInSftpTestFolder as putInFolder,
  sftpTestConnection,
  sftpTestDirections,
  sftpContainerFolders,
  sftpTestHookTimeoutMs,
  sftpTestSettings,
  sftpTestTimeoutMs,
  sftpTestUsers
} from '../../test-utils/sftp-test-server.js'
import { generateSshTestKeyPair } from '../../test-utils/ssh-test-keys.js'

// One file, so these run in sequence against the shared SFTP container folders.
// The SSCL client integration tests use their own folders, so run alongside.

const { push, pull } = sftpTestDirections
const maxBytes = 1024
const testPrefix = 'TEST'
const firstText = 'first'
const secondText = 'second'
const oneByte = Buffer.from('x')

describe(
  'SFTP session against the local SFTP server',
  { timeout: sftpTestTimeoutMs },
  () => {
    beforeEach(async () => {
      await clearSftpTestFolders()
    }, sftpTestHookTimeoutMs)

    it('fails a download of a missing file with the no-such-file error the pull relies on', async () => {
      const download = getFromFolder({
        direction: pull,
        filename: uniqueTestFilename(testPrefix),
        maxBytes
      })

      await expect(download).rejects.toSatisfy(isNoSuchFileError)
    })

    it('uploads a file, lists it, stats it and downloads it again in one session', async () => {
      const filename = uniqueTestFilename(testPrefix)
      const data = Buffer.from('hello SSCL')
      const folder = sftpContainerFolders.push

      const result = await asUser({
        direction: push,
        work: async function uploadThenReadBack(session) {
          await session.upload({ folder, filename, data })
          return {
            files: await session.list(folder),
            stat: await session.stat({ folder, filename }),
            downloaded: await session.download({ folder, filename, maxBytes })
          }
        }
      })

      const file = {
        name: filename,
        size: data.length,
        modifyTime: expect.any(Number)
      }
      expect(result.files).toEqual([file])
      expect(result.stat).toEqual(file)
      expect(result.downloaded).toEqual(data)
    })

    it('refuses to upload over an existing file and leaves no partial file', async () => {
      const filename = uniqueTestFilename(testPrefix)
      await putInFolder({
        direction: push,
        filename,
        data: Buffer.from(firstText)
      })

      await expect(
        putInFolder({
          direction: push,
          filename,
          data: Buffer.from(secondText)
        })
      ).rejects.toMatchObject({ code: 'SSCL_FILE_EXISTS' })
      expect(await namesInFolder({ direction: push })).toEqual([filename])
    })

    it('lets only one of two uploads of the same name at once take the name, and leaves no partial file', async () => {
      const filename = uniqueTestFilename(testPrefix)
      const folder = sftpContainerFolders.push
      const texts = [firstText, secondText]

      // In one session, so both existence checks are usually answered before
      // either upload is renamed and the server's refusal to rename decides.
      // Either way, exactly one upload must take the name.
      const outcomes = await asUser({
        direction: push,
        work: function uploadBothAtOnce(session) {
          return Promise.allSettled(
            texts.map((text) =>
              session.upload({ folder, filename, data: Buffer.from(text) })
            )
          )
        }
      })

      const winner = texts[outcomes.findIndex((o) => o.status === 'fulfilled')]
      expect(outcomes.map((o) => o.status).sort()).toEqual([
        'fulfilled',
        'rejected'
      ])
      expect(
        outcomes.find((o) => o.status === 'rejected').reason
      ).toMatchObject({ code: 'SSCL_FILE_EXISTS' })
      expect(await namesInFolder({ direction: push })).toEqual([filename])
      const stored = await getFromFolder({
        direction: push,
        filename,
        maxBytes
      })
      expect(stored.toString()).toBe(winner)
    })

    it('gives up on a download when the network stops answering, without waiting for a clean disconnect', async () => {
      const filename = uniqueTestFilename(testPrefix)
      await putInFolder({ direction: pull, filename, data: oneByte })
      const { host, port } = sftpTestConnection()
      const forwarder = await startTcpForwarder({
        targetHost: host,
        targetPort: port
      })
      // Also limits the SSH handshake through the forwarder, so long enough for
      // that while other test files run, after the suite's first handshake has
      // warmed up the container
      const timeoutMs = 5000
      let started
      try {
        const download = withSftpSession({
          settings: {
            ...sftpTestSettings({ username: sftpTestUsers.pull }),
            port: forwarder.port,
            timeoutMs
          },
          work: function downloadAfterBlackhole(session) {
            started = Date.now()
            forwarder.blackholeOpenConnections()
            return session.download({
              folder: sftpContainerFolders.pull,
              filename,
              maxBytes,
              size: oneByte.length
            })
          }
        })

        await expect(download).rejects.toMatchObject({
          code: 'SSCL_TIMEOUT'
        })
        // The download's own timeout, then a disconnect that does not wait
        // for the server. Twice the timeout leaves room for a slow runner
        // while still failing if the disconnect waits for its own timeout.
        expect(started).toEqual(expect.any(Number))
        expect(Date.now() - started).toBeLessThan(timeoutMs * 2)
      } finally {
        await forwarder.close()
      }
    })

    it('rejects a download over the size limit', async () => {
      const filename = uniqueTestFilename(testPrefix)
      await putInFolder({
        direction: pull,
        filename,
        data: Buffer.alloc(maxBytes + 1)
      })

      await expect(
        getFromFolder({ direction: pull, filename, maxBytes })
      ).rejects.toMatchObject({ code: 'SSCL_FILE_TOO_LARGE' })
    })

    it('removes a file, and succeeds when it is already gone', async () => {
      const filename = uniqueTestFilename(testPrefix)
      const folder = sftpContainerFolders.pull
      await putInFolder({ direction: pull, filename, data: oneByte })

      await asUser({
        direction: pull,
        work: async function removeTwice(session) {
          await session.remove({ folder, filename })
          await session.remove({ folder, filename })
        }
      })

      expect(await namesInFolder({ direction: pull })).toEqual([])
    })

    it('rejects a server whose host key does not match the pinned key', async () => {
      await expect(
        asUser({
          direction: push,
          hostKey: generateSshTestKeyPair().public,
          work: (session) => session.list(sftpContainerFolders.push)
        })
      ).rejects.toThrow('Host denied (verification failed)')
    })

    it('connects through an HTTP CONNECT proxy when one is configured', async () => {
      const proxy = await startConnectProxy()
      const { host, port } = sftpTestConnection()
      try {
        await asUser({
          direction: push,
          proxyUrl: proxy.url,
          work: (session) => session.list(sftpContainerFolders.push)
        })

        expect(proxy.targets).toEqual([`${host}:${port}`])
      } finally {
        await proxy.close()
      }
    })
  }
)
