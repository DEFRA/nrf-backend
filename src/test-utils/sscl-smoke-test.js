import { setTimeout as wait } from 'node:timers/promises'

const backendTimeoutMs = 120000
const fakeSsclTimeoutMs = 5000

/**
 * @typedef {{
 *   backendUrl: string,
 *   fakeSsclUrl: string,
 *   apiKey: string,
 *   pollMs?: number,
 *   timeoutMs?: number,
 *   log?: (message: string) => void
 * }} SsclSmokeTestParams
 */

/**
 * @typedef {import('./fake-sscl-service.js').FakeSsclRecord} FakeSsclRecord
 * @typedef {import('../services/sftp/sscl-client.js').PulledFile} PulledFile
 * @typedef {Awaited<ReturnType<typeof import('../services/sftp/test-exchange.js').runSsclTestExchange>>} SsclTestExchange
 */

/**
 * The response to a request, or an error that names the request. The error has
 * a cause when there was no usable response.
 * @param {{ url: string, timeoutMs: number, method?: string, headers?: Record<string, string> }} params
 * @returns {Promise<any>}
 */
const requestJson = async ({ url, timeoutMs, method = 'GET', headers }) => {
  let response
  try {
    response = await fetch(url, {
      method,
      headers,
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (response.ok) {
      return await response.json()
    }
  } catch (error) {
    // fetch puts the reason it could not connect in the cause
    const reason = error.cause?.code ?? error.message
    throw new Error(`${method} ${url} failed (${reason})`, { cause: error })
  }
  throw new Error(`${method} ${url} returned ${response.status}`)
}

/**
 * @param {Pick<SsclSmokeTestParams, 'backendUrl' | 'fakeSsclUrl' | 'apiKey'>} params
 * @returns {Promise<SsclTestExchange>}
 */
const postTestFile = async ({ backendUrl, fakeSsclUrl, apiKey }) => {
  const exchange = await requestJson({
    url: `${backendUrl}/sftp/test-file`,
    timeoutMs: backendTimeoutMs,
    method: 'POST',
    headers: { 'x-api-key': apiKey }
  })
  if (!exchange.ok) {
    throw new Error(
      `The test exchange failed: ${JSON.stringify(exchange)}. Check the backend logs. If an earlier fault left a faulty reply, remove it with DELETE ${fakeSsclUrl}/pull-folder`
    )
  }
  return exchange
}

/**
 * Fails before anything is sent if a fault is set on the fake SSCL, which
 * would make the run fail for a reason that is not a bug.
 * @param {{ fakeSsclUrl: string }} params
 */
const assertNoFault = async ({ fakeSsclUrl }) => {
  const { fault } = await requestJson({
    url: `${fakeSsclUrl}/fault`,
    timeoutMs: fakeSsclTimeoutMs
  })
  if (fault) {
    throw new Error(
      `The fake SSCL has the ${fault} fault set. Clear it with PUT ${fakeSsclUrl}/fault, and remove any faulty reply with DELETE ${fakeSsclUrl}/pull-folder`
    )
  }
}

/**
 * Waits for the fake SSCL to take a pushed file and reply to it.
 * @param {{ fakeSsclUrl: string, filename: string, pollMs: number, timeoutMs: number }} params
 * @returns {Promise<FakeSsclRecord>}
 */
const waitForReply = async ({ fakeSsclUrl, filename, pollMs, timeoutMs }) => {
  const stopAt = Date.now() + timeoutMs
  let accepted = false
  while (Date.now() < stopAt) {
    /** @type {FakeSsclRecord[]} */
    const records = await requestJson({
      url: `${fakeSsclUrl}/received`,
      timeoutMs: fakeSsclTimeoutMs
    })
    const entry = records.findLast((record) => record.filename === filename)
    if (entry && !entry.accepted) {
      throw new Error(
        `The fake SSCL rejected ${filename}: ${entry.problems.join('; ')}`
      )
    }
    if (entry?.replyFilename) {
      return entry
    }
    accepted = Boolean(entry)
    await wait(pollMs)
  }
  throw new Error(
    accepted
      ? `The fake SSCL accepted ${filename} but did not reply within ${timeoutMs}ms`
      : `The fake SSCL did not receive ${filename} within ${timeoutMs}ms`
  )
}

/**
 * Fails unless the reply was received. The exchange itself reports any other
 * file that was not dealt with.
 * @param {{ exchanges: SsclTestExchange[], replyFilename: string }} params
 */
const assertReplyPulled = ({ exchanges, replyFilename }) => {
  /** @type {PulledFile[]} */
  const files = exchanges.flatMap((exchange) => exchange.pulled.files)
  const reply = files.find((file) => file.filename === replyFilename)
  if (!reply) {
    const names = JSON.stringify(files.map((file) => file.filename))
    const left = exchanges.at(-1).pulled.notProcessed
    throw new Error(
      `The backend did not pull ${replyFilename}; it pulled ${names} and left ${left} for a later pull`
    )
  }
  // gone is fine for other files, but this reply was there to be pulled
  if (reply.status !== 'received') {
    throw new Error(
      `The reply ${replyFilename} was ${reply.status}, not received`
    )
  }
}

/**
 * Runs the NRF side of the SSCL exchange against the local stack and checks the
 * fake SSCL's side of it:
 * 1. the backend pushes a test file and the fake SSCL accepts it and replies
 * 2. by the end of the next exchange the backend has pulled that reply,
 *    verified it and deleted it from the pull folder
 * @param {SsclSmokeTestParams} params
 * @returns {Promise<{ pushed: string, reply: string }>}
 */
export async function runSsclSmokeTest({
  backendUrl,
  fakeSsclUrl,
  apiKey,
  pollMs = 500,
  timeoutMs = 30000,
  log = () => {}
}) {
  await assertNoFault({ fakeSsclUrl })
  const first = await postTestFile({ backendUrl, fakeSsclUrl, apiKey })
  const pushed = first.pushed.filename
  log(`Backend pushed ${pushed}`)

  const { replyFilename } = await waitForReply({
    fakeSsclUrl,
    filename: pushed,
    pollMs,
    timeoutMs
  })
  log(`Fake SSCL accepted it and replied with ${replyFilename}`)

  const second = await postTestFile({ backendUrl, fakeSsclUrl, apiKey })
  // The fake SSCL can reply while the first exchange is still running, so the
  // first exchange may pull the reply to its own push.
  assertReplyPulled({ exchanges: [first, second], replyFilename })
  // File names are by the second, so the second push can have the same name.
  const reusedName = second.pushed.filename === pushed
  if (
    !reusedName &&
    second.pushFolder.files.some((file) => file.name === pushed)
  ) {
    throw new Error(`${pushed} is still in the push folder`)
  }
  log(`Backend pulled ${replyFilename}, verified and deleted it`)

  return { pushed, reply: replyFilename }
}
