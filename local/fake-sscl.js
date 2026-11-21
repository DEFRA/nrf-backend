// Runs the fake SSCL against the local sscl-sftp container: the fake-sscl
// compose service. Local use only. Settings come from the environment; the
// keys from the fake SSCL env file the sscl-keys service writes.
//
// HTTP, for tests and people:
//   GET  /received  what NRF has pushed, with each file's problems
//   GET  /fault     the fault in force, if any
//   PUT  /fault?fault=<name>  set a fault; no fault param clears it
//   DELETE /pull-folder  remove every file waiting for NRF, such as a faulty
//                        reply NRF will never take
import http from 'node:http'

import { createLogger } from '../src/common/helpers/logging/logger.js'
import { statusCodes } from '../src/common/constants/status-codes.js'
import {
  createFakeSsclService,
  fakeSsclFaults
} from '../src/test-utils/fake-sscl-service.js'

const logger = createLogger()

/**
 * @param {string} name
 */
const required = (name) => {
  const value = process.env[name]
  if (!value) {
    throw new Error(`${name} is not set`)
  }
  return value
}

/**
 * @param {string} name
 */
const fromBase64 = (name) => Buffer.from(required(name), 'base64').toString()

const pollMs = Number(process.env.FAKE_SSCL_POLL_MS ?? 2000)
const port = Number(process.env.FAKE_SSCL_PORT ?? 3020)
const startupRetryMs = 2000

const service = createFakeSsclService({
  sftp: {
    connection: {
      host: required('FAKE_SSCL_SFTP_HOST'),
      port: Number(process.env.FAKE_SSCL_SFTP_PORT ?? 22),
      hostKey: fromBase64('FAKE_SSCL_SFTP_HOST_KEY'),
      privateKey: fromBase64('FAKE_SSCL_SFTP_PRIVATE_KEY'),
      timeoutMs: 10000
    },
    pushUser: required('FAKE_SSCL_PUSH_USER'),
    pushFolder: required('FAKE_SSCL_PUSH_FOLDER'),
    pullUser: required('FAKE_SSCL_PULL_USER'),
    pullFolder: required('FAKE_SSCL_PULL_FOLDER')
  },
  keys: {
    encryptionPrivateKey: fromBase64('FAKE_SSCL_ENCRYPTION_PRIVATE_KEY'),
    encryptionPassphrase: required('FAKE_SSCL_ENCRYPTION_PASSPHRASE'),
    signingPrivateKey: fromBase64('FAKE_SSCL_SIGNING_PRIVATE_KEY'),
    signingPassphrase: required('FAKE_SSCL_SIGNING_PASSPHRASE'),
    nrfPublicKey: fromBase64('FAKE_SSCL_NRF_PUBLIC_KEY')
  },
  maxFileBytes: Number(
    process.env.FAKE_SSCL_MAX_FILE_BYTES ?? 20 * 1024 * 1024
  ),
  fault: process.env.FAKE_SSCL_FAULT || undefined
})

/**
 * @param {{ res: http.ServerResponse, status: number, body: unknown }} params
 */
const sendJson = ({ res, status, body }) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

/**
 * @param {{ res: http.ServerResponse, url: URL }} params
 */
const setFault = ({ res, url }) => {
  const fault = url.searchParams.get('fault') || undefined
  try {
    service.setFault(fault)
  } catch {
    return sendJson({
      res,
      status: statusCodes.badRequest,
      body: { faults: [...fakeSsclFaults] }
    })
  }
  logger.info({ fakeSscl: { fault } }, 'Fake SSCL fault set')
  return sendJson({
    res,
    status: statusCodes.ok,
    body: { fault: fault ?? null }
  })
}

/**
 * @param {{ res: http.ServerResponse }} params
 */
const clearPullFolder = async ({ res }) => {
  try {
    const removed = await service.clearPullFolder()
    logger.info({ fakeSscl: { removed } }, 'Fake SSCL cleared the pull folder')
    sendJson({ res, status: statusCodes.ok, body: { removed } })
  } catch (error) {
    logger.error(error, 'Fake SSCL could not clear the pull folder')
    sendJson({ res, status: statusCodes.internalServerError, body: {} })
  }
}

/** @type {Record<string, (params: { res: http.ServerResponse, url: URL }) => void | Promise<void>>} */
const routes = {
  'GET /received': ({ res }) =>
    sendJson({ res, status: statusCodes.ok, body: service.records() }),
  'GET /fault': ({ res }) =>
    sendJson({
      res,
      status: statusCodes.ok,
      body: { fault: service.fault() ?? null }
    }),
  'PUT /fault': setFault,
  'DELETE /pull-folder': clearPullFolder
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 */
const handleRequest = (req, res) => {
  const url = new URL(req.url ?? '/', 'http://fake-sscl')
  const route = routes[`${req.method} ${url.pathname}`]
  if (!route) {
    return sendJson({ res, status: statusCodes.notFound, body: {} })
  }
  return route({ res, url })
}

const sendStartupReply = async () => {
  try {
    const filename = await service.sendStartupReply()
    logger.info({ fakeSscl: { filename } }, 'Fake SSCL sent its startup reply')
  } catch (error) {
    logger.error(error, 'Fake SSCL could not reach sscl-sftp, retrying')
    setTimeout(sendStartupReply, startupRetryMs)
  }
}

let polling = false
const poll = async () => {
  if (polling) {
    return
  }
  polling = true
  try {
    for (const entry of await service.processPushFolder()) {
      logger.info({ fakeSscl: entry }, 'Fake SSCL received a file')
    }
  } catch (error) {
    logger.error(error, 'Fake SSCL poll failed')
  } finally {
    polling = false
  }
}

http.createServer(handleRequest).listen(port, () => {
  logger.info({ fakeSscl: { port } }, 'Fake SSCL listening')
})
// Not awaited, so a slow-reply fault doesn't hold up polling.
sendStartupReply()
setInterval(poll, pollMs)
