import Joi from 'joi'

import { getSsclClient } from '../services/sftp/get-sscl-client.js'
import {
  runSsclTestExchange,
  runSsclTestPull,
  ssclTestFileTypes
} from '../services/sftp/test-exchange.js'

// Before base64 encoding.
const maxTestFileBytes = 1024 * 1024
const base64CharsPerGroup = 4
const bytesPerGroup = 3
const maxTestFileBase64Chars =
  Math.ceil(maxTestFileBytes / bytesPerGroup) * base64CharsPerGroup
// Room for the JSON around the base64 content.
const payloadOverheadBytes = 1024
// The test-pull route takes no body; anything larger is refused unread.
const noBodyMaxBytes = 1024

const testFilePayload = Joi.object({
  fileType: Joi.string()
    .valid(...ssclTestFileTypes)
    .required(),
  // The length check refuses a body far too big before it is decoded; base64
  // rounds up, so the decoded size is checked as well.
  // Empty content sends the dummy file, as no content does.
  content: Joi.string()
    .allow('')
    .base64()
    .max(maxTestFileBase64Chars)
    .custom((value, helpers) =>
      Buffer.from(value, 'base64').length > maxTestFileBytes
        ? helpers.error('any.invalid')
        : value
    )
})

/**
 * @openapi
 * /sftp/test-file:
 *   post:
 *     tags:
 *       - SSCL
 *     summary: Exchange test files with SSCL
 *     description: >
 *       Pushes a PGP encrypted and signed test file to SSCL's MOVEit push
 *       folder and lists it. The file is named for its fileType (NRLINV or
 *       NRLCUST, NRLINV with no body) and holds the base64 content given, up
 *       to 1 MB, or a dummy file when it is missing or empty. Then pulls
 *       every file in the pull folder: decrypts and verifies it, logs it
 *       without its content, and removes it from the pull folder. Each received file
 *       comes back with the start of its content (up to 32 KB, as UTF-8
 *       text), in prod too, so SSCL's test files can be checked there. A
 *       file that fails any step is left in place. Only registered when
 *       SSCL_SFTP_TEST_ENABLED is on. Failed steps report ok false with no
 *       detail; see the logs. Files left for a later pull
 *       (pulled.notProcessed, for example after the 60 second pull limit) do
 *       not make ok false.
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [fileType]
 *             properties:
 *               fileType:
 *                 type: string
 *                 enum: [NRLINV, NRLCUST]
 *               content:
 *                 type: string
 *                 format: byte
 *     responses:
 *       200:
 *         description: The outcome of each step; ok is false if any step failed
 *       400:
 *         description: The body is not valid
 *       401:
 *         description: Missing or invalid x-api-key
 *       413:
 *         description: The body is over the size limit
 *       500:
 *         description: The SSCL client could not be built from config
 */
const sftpTestFile = {
  method: 'POST',
  path: '/sftp/test-file',
  options: {
    payload: {
      maxBytes: maxTestFileBase64Chars + payloadOverheadBytes
    },
    validate: {
      payload: Joi.alternatives(Joi.valid(null), testFilePayload)
    }
  },
  async handler(request, h) {
    const { fileType, content } = request.payload ?? {}
    const result = await runSsclTestExchange({
      client: await getSsclClient(),
      now: new Date(),
      fileType,
      data: content ? Buffer.from(content, 'base64') : undefined
    })
    return h.response(result)
  }
}

/**
 * @openapi
 * /sftp/test-pull:
 *   post:
 *     tags:
 *       - SSCL
 *     summary: Collect files from SSCL without sending one
 *     description: >
 *       Pulls every file in SSCL's MOVEit pull folder, as the test-file
 *       route's pull step does, and pushes nothing: decrypts and verifies
 *       each file, logs it without its content, and removes it from the pull
 *       folder. Each received file comes back with the start of its content
 *       (up to 32 KB, as UTF-8 text). A file that fails any step is left in
 *       place. Only registered when SSCL_SFTP_TEST_ENABLED is on. A failed
 *       pull reports ok false with no detail; see the logs. Files left for a
 *       later pull (pulled.notProcessed) do not make ok false.
 *     responses:
 *       200:
 *         description: What the pull did; ok is false if it failed
 *       400:
 *         description: The request has a body
 *       401:
 *         description: Missing or invalid x-api-key
 *       413:
 *         description: The body is over 1 KB
 *       500:
 *         description: The SSCL client could not be built from config
 */
const sftpTestPull = {
  method: 'POST',
  path: '/sftp/test-pull',
  options: {
    payload: {
      maxBytes: noBodyMaxBytes
    },
    validate: {
      payload: Joi.valid(null)
    }
  },
  async handler(_request, h) {
    const result = await runSsclTestPull({ client: await getSsclClient() })
    return h.response(result)
  }
}

export { sftpTestFile, sftpTestPull }
