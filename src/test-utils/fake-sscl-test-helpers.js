import { decryptAndVerify, encryptAndSign } from '../common/helpers/sscl/pgp.js'
import { receivePushedFile } from './fake-sscl.js'
import { ssclTestInvoiceFilename } from './fixtures/sscl.js'

/**
 * @typedef {import('./pgp-test-keys.js').PgpTestKeys} PgpTestKeys
 * @typedef {import('./pgp-test-keys.js').PgpTestKeyPair} PgpTestKeyPair
 */

export const fakeSsclTestMaxFileBytes = 1024

/**
 * The text to push, and the keys to encrypt and sign it with.
 * @typedef {object} PushedByNrfParams
 * @property {string} text
 * @property {PgpTestKeys} pgp
 * @property {string} [encryptionKey]
 * @property {PgpTestKeyPair} [signer]
 */

/**
 * Encrypted to SSCL and signed by NRF, unless given another recipient or
 * signer.
 * @param {PushedByNrfParams} params
 * @returns {Promise<Buffer>}
 */
export const pushedByNrf = ({
  text,
  pgp,
  encryptionKey = pgp.ssclEncryption.publicKey,
  signer = pgp.nrf
}) =>
  encryptAndSign({
    data: Buffer.from(text),
    encryptionKey,
    signingKey: signer.privateKey,
    passphrase: signer.passphrase
  })

/**
 * Encrypted to NRF and signed by SSCL.
 * @param {{ text: string, pgp: PgpTestKeys }} params
 * @returns {Promise<Buffer>}
 */
export const sentBySscl = ({ text, pgp }) =>
  encryptAndSign({
    data: Buffer.from(text),
    encryptionKey: pgp.nrf.publicKey,
    signingKey: pgp.ssclSigning.privateKey,
    passphrase: pgp.ssclSigning.passphrase
  })

/**
 * The file SSCL receives, and the rules it applies.
 * @typedef {object} ReceiveAsFakeSsclParams
 * @property {Buffer} data
 * @property {import('./fake-sscl.js').FakeSsclKeys} keys
 * @property {string} [filename]
 * @property {number} [maxFileBytes]
 * @property {Set<string>} [archivedNames]
 */

/**
 * @param {ReceiveAsFakeSsclParams} params
 * @returns {Promise<import('./fake-sscl.js').FakeSsclReceipt>}
 */
export const receiveAsFakeSscl = ({
  data,
  keys,
  filename = ssclTestInvoiceFilename,
  maxFileBytes = fakeSsclTestMaxFileBytes,
  archivedNames = new Set()
}) => receivePushedFile({ filename, data, keys, maxFileBytes, archivedNames })

/**
 * Reads a file NRF pushed to the in-memory SSCL as the fake SSCL would.
 * @param {object} params
 * @param {Awaited<ReturnType<typeof import('./in-memory-sscl.js').createInMemorySsclClient>>['sscl']} params.sscl
 * @param {string} params.filename
 * @returns {Promise<import('./fake-sscl.js').FakeSsclReceipt>}
 */
export const receivePushedInMemory = ({ sscl, filename }) =>
  receiveAsFakeSscl({
    filename,
    data: sscl.pushFolder.get(filename).data,
    keys: sscl.fakeSsclKeys
  })

/**
 * The file NRF receives, and the keys to read it with.
 * @typedef {object} ReadAsNrfParams
 * @property {Buffer} data
 * @property {PgpTestKeys} pgp
 * @property {number} [maxFileBytes]
 */

/**
 * Fails unless the data is encrypted to NRF and signed by SSCL.
 * @param {ReadAsNrfParams} params
 * @returns {Promise<Buffer>}
 */
export const readAsNrf = ({
  data,
  pgp,
  maxFileBytes = fakeSsclTestMaxFileBytes
}) =>
  decryptAndVerify({
    data,
    decryptionKey: pgp.nrf.privateKey,
    passphrase: pgp.nrf.passphrase,
    verificationKey: pgp.ssclSigning.publicKey,
    maxDecompressedBytes: maxFileBytes
  })
