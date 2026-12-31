import { createLogger } from '../../common/helpers/logging/logger.js'
import { ssclErrorCodes } from '../../common/helpers/sscl/sscl-errors.js'
import { ssclFilename } from '../../common/helpers/sscl/sscl-filename.js'
import { describeFiles } from './describe-files.js'
import { completedPullStatuses } from './sscl-client.js'

const logger = createLogger()
const oneSecondMs = 1000
// No new file is started after this, so a full pull folder can't hold the
// request open. It is well inside the admin-frontend's 5 minute wait.
const pullTimeLimitMs = 60000
/**
 * The most of a pulled file's content the response shows. The page only needs
 * enough to confirm a dummy file, and the result is kept in the admin session.
 */
export const pulledContentLimitBytes = 32 * 1024

/** The file types SSCL accept from us, as named in SSCL's file names. */
export const ssclTestFileTypes = ['NRLINV', 'NRLCUST']

const dummyDescriptions = new Map([
  ['NRLINV', 'dummy invoice'],
  ['NRLCUST', 'dummy customer']
])

/**
 * @typedef {import('./sscl-client.js').SsclClient} SsclClient
 * @typedef {import('./sscl-client.js').OnPulledFile} OnPulledFile
 * @typedef {import('../../common/helpers/sscl/sscl-filename.js').SsclFileType} SsclFileType
 * @typedef {object} TestExchangeParams
 * @property {SsclClient} client
 * @property {Date} now
 * @property {SsclFileType} [fileType] - defaults to NRLINV
 * @property {Buffer} [data] - the content to push; a dummy file for the file
 *   type when missing or empty
 */

/**
 * Runs one step of a test operation. A failed step is logged here, once, and
 * reported as `{ ok: false }` with no detail, so internal errors don't reach
 * the API response.
 * @template {{ ok: boolean }} T
 * @param {object} params
 * @param {string} params.step - names the step in the log, e.g.
 *   `test exchange push` or `test pull`
 * @param {() => Promise<T>} params.work
 * @returns {Promise<T | { ok: false }>}
 */
const runStep = async ({ step, work }) => {
  try {
    return await work()
  } catch (error) {
    logger.error(error, `SSCL ${step} step failed`)
    return { ok: false }
  }
}

/**
 * Logs the outcome of a test operation. The summary goes in the message
 * because CDP drops the context fields.
 * @param {object} params
 * @param {string} params.action - the ECS event action
 * @param {boolean} params.ok
 * @param {string} params.message
 */
const logOutcome = ({ action, ok, message }) => {
  logger.info(
    {
      sscl: { ok },
      event: { action, outcome: ok ? 'success' : 'failure' }
    },
    message
  )
}

/**
 * The file pushed when no content is given: plain text saying what it is, so
 * SSCL can see it is a test file when they view it.
 * @param {{ fileType: SsclFileType, now: Date }} params
 */
export const dummyTestFile = ({ fileType, now }) =>
  Buffer.from(
    `NRF to SSCL ${dummyDescriptions.get(fileType)} test file\nSent: ${now.toISOString()}\n`
  )

/**
 * Pushes the test file under SSCL's name for its file type. If a file of that
 * name is already there (two pushes in the same second), tries the next second.
 * @param {TestExchangeParams} params
 */
const pushTestFile = async ({ client, now, fileType = 'NRLINV', data }) => {
  const content = data?.length ? data : dummyTestFile({ fileType, now })
  /** @param {Date} time */
  const push = async (time) => {
    const filename = ssclFilename({ fileType, time })
    await client.pushFile({ filename, data: content })
    return { ok: true, filename }
  }
  try {
    return await push(now)
  } catch (error) {
    if (error.code !== ssclErrorCodes.fileExists) {
      throw error
    }
    return push(new Date(now.getTime() + oneSecondMs))
  }
}

/**
 * The start of a pulled file's content, as text, for the response.
 * @param {Buffer} data
 */
const contentPreview = (data) => ({
  content: data.subarray(0, pulledContentLimitBytes).toString('utf8'),
  contentTruncated: data.length > pulledContentLimitBytes
})

/**
 * Pulls every file in the pull folder. The start of each file's content is
 * kept for the response, so the files can be checked on the admin page, but
 * is never logged.
 * @param {Pick<TestExchangeParams, 'client'>} params
 */
const pullTestFiles = async ({ client }) => {
  const previews = new Map()
  const { files, notProcessed } = await client.pullFiles({
    stopAfterMs: pullTimeLimitMs,
    /** @type {OnPulledFile} */
    async onFile({ filename, data, sha256 }) {
      previews.set(filename, contentPreview(data))
      logger.info(
        { sscl: { filename, decryptedSize: data.length, sha256 } },
        `SSCL test exchange pulled ${filename} (${data.length} bytes decrypted), content not logged`
      )
    }
  })
  return {
    ok: files.every((file) => completedPullStatuses.has(file.status)),
    files: files.map((file) =>
      file.status === 'received' && previews.has(file.filename)
        ? { ...file, ...previews.get(file.filename) }
        : file
    ),
    notProcessed
  }
}

const failed = 'failed (see the error logged for that step)'

/**
 * @param {{ files?: Array<{ filename: string, status: string }>, notProcessed?: number }} pulled
 *   files is missing when the pull step failed
 */
const describePull = ({ files, notProcessed }) => {
  if (!files) {
    return failed
  }
  const tried =
    files.length === 0
      ? 'nothing to pull'
      : files.map(({ filename, status }) => `${filename} ${status}`).join(', ')
  return notProcessed > 0 ? `${tried}; ${notProcessed} not processed` : tried
}

/**
 * What each step of a test exchange did.
 * @typedef {object} TestExchangeResult
 * @property {boolean} ok
 * @property {{ ok: boolean, filename?: string }} pushed
 * @property {{ ok: boolean, files?: Array<{ name: string, size: number }> }} pushFolder
 * @property {{ ok: boolean, files?: Array<{ filename: string, status: string }>, notProcessed?: number }} pulled
 */

/**
 * One line saying what each step did, for the log: CDP drops the context
 * fields, and the admin page only shows the counts.
 * @param {TestExchangeResult} result
 */
const summariseExchange = ({ ok, pushed, pushFolder, pulled }) => {
  const push = pushed.ok ? `sent ${pushed.filename}` : failed
  const list = pushFolder.ok ? describeFiles(pushFolder.files) : failed
  return `SSCL test exchange finished, ${ok ? 'ok' : 'not ok'}. Push: ${push}. Push folder: ${list}. Pull: ${describePull(pulled)}`
}

/**
 * Proves connectivity with SSCL: pushes a PGP encrypted and signed test file
 * of the given type (the given content, or a dummy file), lists the push
 * folder, and pulls every file in the pull folder (decrypts, verifies and
 * logs it, then removes it from the pull folder). Each step runs even if an
 * earlier one fails, so the result shows what works.
 * @param {TestExchangeParams} params
 */
export async function runSsclTestExchange({ client, now, fileType, data }) {
  const pushed = await runStep({
    step: 'test exchange push',
    work: () => pushTestFile({ client, now, fileType, data })
  })
  const pushFolder = await runStep({
    step: 'test exchange list',
    work: async () => ({ ok: true, files: await client.listPushFolder() })
  })
  const pulled = await runStep({
    step: 'test exchange pull',
    work: () => pullTestFiles({ client })
  })

  const result = {
    ok: pushed.ok && pushFolder.ok && pulled.ok,
    pushed,
    pushFolder,
    pulled
  }
  logOutcome({
    action: 'sscl-test-exchange',
    ok: result.ok,
    message: summariseExchange(result)
  })
  return result
}

/**
 * Collects the files SSCL have left for NRF without sending one: pulls every
 * file in the pull folder (decrypts, verifies and logs it, then removes it
 * from the pull folder), as the pull step of the test exchange does.
 * @param {Pick<TestExchangeParams, 'client'>} params
 */
export async function runSsclTestPull({ client }) {
  const pulled = await runStep({
    step: 'test pull',
    work: () => pullTestFiles({ client })
  })

  const result = { ok: pulled.ok, pulled }
  logOutcome({
    action: 'sscl-test-pull',
    ok: result.ok,
    message: `SSCL test pull finished, ${result.ok ? 'ok' : 'not ok'}. Pull: ${describePull(pulled)}`
  })
  return result
}
