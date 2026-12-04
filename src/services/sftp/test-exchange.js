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
 * @typedef {import('./sscl-client.js').SsclClient} SsclClient
 * @typedef {import('./sscl-client.js').OnPulledFile} OnPulledFile
 * @typedef {{ client: SsclClient, now: Date }} TestExchangeParams
 */

/**
 * Runs one step of the exchange. A failed step is logged here, once, and
 * reported as `{ ok: false }` with no detail, so internal errors don't reach
 * the API response.
 * @template {{ ok: boolean }} T
 * @param {{ step: string, work: () => Promise<T> }} params
 * @returns {Promise<T | { ok: false }>}
 */
const runStep = async ({ step, work }) => {
  try {
    return await work()
  } catch (error) {
    logger.error(error, `SSCL test exchange ${step} step failed`)
    return { ok: false }
  }
}

/**
 * Pushes the test file under SSCL's invoice file name. If a file of that name
 * is already there (two pushes in the same second), tries the next second.
 * @param {TestExchangeParams} params
 */
const pushTestFile = async ({ client, now }) => {
  const data = Buffer.from(
    `NRF to SSCL connectivity test file\nSent: ${now.toISOString()}\n`
  )
  /** @param {Date} time */
  const push = async (time) => {
    const filename = ssclFilename({ fileType: 'NRLINV', time })
    await client.pushFile({ filename, data })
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
 * @param {Pick<TestExchangeParams, 'client'>} params
 */
const pullTestFiles = async ({ client }) => {
  const { files, notProcessed } = await client.pullFiles({
    stopAfterMs: pullTimeLimitMs,
    /** @type {OnPulledFile} */
    async onFile({ filename, data, sha256 }) {
      logger.info(
        { sscl: { filename, decryptedSize: data.length, sha256 } },
        `SSCL test exchange pulled ${filename} (${data.length} bytes decrypted), content discarded`
      )
    }
  })
  return {
    ok: files.every((file) => completedPullStatuses.has(file.status)),
    files,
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
 * One line saying what each step did, for the log: CDP drops the context
 * fields, and the admin page only shows the counts.
 * @param {{ ok: boolean, pushed: { ok: boolean, filename?: string }, pushFolder: { ok: boolean, files?: Array<{ name: string, size: number }> }, pulled: { ok: boolean, files?: Array<{ filename: string, status: string }>, notProcessed?: number } }} result
 */
const summarise = ({ ok, pushed, pushFolder, pulled }) => {
  const push = pushed.ok ? `sent ${pushed.filename}` : failed
  const list = pushFolder.ok ? describeFiles(pushFolder.files) : failed
  return `SSCL test exchange finished, ${ok ? 'ok' : 'not ok'}. Push: ${push}. Push folder: ${list}. Pull: ${describePull(pulled)}`
}

/**
 * Proves connectivity with SSCL: pushes a PGP encrypted and signed test file,
 * lists the push folder, and pulls every file in the pull folder (decrypts,
 * verifies, logs and discards it, then removes it from the pull folder). Each
 * step runs even if an earlier one fails, so the result shows what works.
 * Never runs in prod: the route is refused there at startup.
 * @param {TestExchangeParams} params
 */
export async function runSsclTestExchange({ client, now }) {
  const pushed = await runStep({
    step: 'push',
    work: () => pushTestFile({ client, now })
  })
  const pushFolder = await runStep({
    step: 'list',
    work: async () => ({ ok: true, files: await client.listPushFolder() })
  })
  const pulled = await runStep({
    step: 'pull',
    work: () => pullTestFiles({ client })
  })

  const result = {
    ok: pushed.ok && pushFolder.ok && pulled.ok,
    pushed,
    pushFolder,
    pulled
  }
  logger.info(
    {
      sscl: { ok: result.ok },
      event: {
        action: 'sscl-test-exchange',
        outcome: result.ok ? 'success' : 'failure'
      }
    },
    summarise(result)
  )
  return result
}
