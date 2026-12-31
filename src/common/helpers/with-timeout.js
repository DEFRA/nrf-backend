/**
 * Work with a time limit.
 * @template T
 * @typedef {object} TimedWork
 * @property {number} timeoutMs
 * @property {() => Promise<T>} work
 * @property {() => Error} makeError
 * @property {() => void} [onTimeout]
 */

/**
 * Waits for work, but rejects with makeError() once timeoutMs has passed, then
 * calls onTimeout (for example to close a connection). The work itself is not
 * stopped and may still finish later. If onTimeout throws, what it threw
 * becomes the cause of the timeout error.
 * @template T
 * @param {TimedWork<T>} params
 * @returns {Promise<T>}
 */
export async function withTimeout({
  timeoutMs,
  work,
  makeError,
  onTimeout = () => {}
}) {
  let timer
  const timedOut = new Promise((_resolve, reject) => {
    timer = setTimeout(function onTimedOut() {
      const error = makeError()
      reject(error)
      try {
        onTimeout()
      } catch (cleanupError) {
        error.cause = cleanupError
      }
    }, timeoutMs)
  })
  try {
    return await Promise.race([work(), timedOut])
  } finally {
    clearTimeout(timer)
  }
}
