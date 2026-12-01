import { completedPullStatuses } from '../services/sftp/sscl-client.js'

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
 * @param {number} ms
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * @param {{ backendUrl: string, apiKey: string }} params
 */
const postTestFile = async ({ backendUrl, apiKey }) => {
  const response = await fetch(`${backendUrl}/sftp/test-file`, {
    method: 'POST',
    headers: { 'x-api-key': apiKey },
    signal: AbortSignal.timeout(backendTimeoutMs)
  })
  if (!response.ok) {
    throw new Error(`POST /sftp/test-file returned ${response.status}`)
  }
  const exchange = await response.json()
  if (!exchange.ok) {
    throw new Error(
      `The test exchange failed: ${JSON.stringify(exchange)}. Check the backend logs.`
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
  const response = await fetch(`${fakeSsclUrl}/fault`, {
    signal: AbortSignal.timeout(fakeSsclTimeoutMs)
  })
  if (!response.ok) {
    throw new Error(`GET /fault returned ${response.status}`)
  }
  const { fault } = await response.json()
  if (fault) {
    throw new Error(
      `The fake SSCL has the ${fault} fault set. Clear it with PUT ${fakeSsclUrl}/fault, and remove any faulty reply with DELETE ${fakeSsclUrl}/pull-folder`
    )
  }
}

/**
 * Waits for the fake SSCL to take a pushed file and reply to it.
 * @param {{ fakeSsclUrl: string, filename: string, pollMs: number, timeoutMs: number }} params
 * @returns {Promise<import('./fake-sscl-service.js').FakeSsclRecord>}
 */
const waitForReply = async ({ fakeSsclUrl, filename, pollMs, timeoutMs }) => {
  const stopAt = Date.now() + timeoutMs
  while (Date.now() < stopAt) {
    const response = await fetch(`${fakeSsclUrl}/received`, {
      signal: AbortSignal.timeout(fakeSsclTimeoutMs)
    })
    if (!response.ok) {
      throw new Error(`GET /received returned ${response.status}`)
    }
    const records = await response.json()
    const entry = records.find((record) => record.filename === filename)
    if (entry && !entry.accepted) {
      throw new Error(
        `The fake SSCL rejected ${filename}: ${entry.problems.join('; ')}`
      )
    }
    if (entry?.replyFilename) {
      return entry
    }
    await wait(pollMs)
  }
  throw new Error(
    `The fake SSCL did not accept and reply to ${filename} within ${timeoutMs}ms`
  )
}

/**
 * Fails unless the reply was received, and every pulled file was dealt with.
 * @param {{ files: { filename: string, status: string }[], replyFilename: string }} params
 */
const assertReplyPulled = ({ files, replyFilename }) => {
  const reply = files.find((file) => file.filename === replyFilename)
  if (!reply) {
    throw new Error(
      `The backend did not pull ${replyFilename}; it pulled ${JSON.stringify(files.map((file) => file.filename))}`
    )
  }
  // gone is fine for other files, but this reply was there to be pulled
  if (reply.status !== 'received') {
    throw new Error(
      `The reply ${replyFilename} was ${reply.status}, not received`
    )
  }
  const notReceived = files.filter(
    (file) => !completedPullStatuses.has(file.status)
  )
  if (notReceived.length > 0) {
    throw new Error(
      `Pulled files not received and removed: ${JSON.stringify(notReceived)}`
    )
  }
}

/**
 * Runs the NRF side of the SSCL exchange against the local stack and checks the
 * fake SSCL's side of it:
 * 1. the backend pushes a test file and the fake SSCL accepts it and replies
 * 2. by the end of the next exchange the backend has pulled that reply,
 *    verified it and deleted it from the pull folder
 * Fails at once if a fault is set on the fake SSCL.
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
  const first = await postTestFile({ backendUrl, apiKey })
  const pushed = first.pushed.filename
  log(`Backend pushed ${pushed}`)

  const { replyFilename } = await waitForReply({
    fakeSsclUrl,
    filename: pushed,
    pollMs,
    timeoutMs
  })
  log(`Fake SSCL accepted it and replied with ${replyFilename}`)

  const second = await postTestFile({ backendUrl, apiKey })
  // The fake SSCL can reply while the first exchange is still running, so the
  // first exchange may pull the reply to its own push.
  assertReplyPulled({
    files: [...first.pulled.files, ...second.pulled.files],
    replyFilename
  })
  if (second.pushFolder.files.some((file) => file.name === pushed)) {
    throw new Error(`${pushed} is still in the push folder`)
  }
  log(`Backend pulled ${replyFilename}, verified and deleted it`)

  return { pushed, reply: replyFilename }
}
