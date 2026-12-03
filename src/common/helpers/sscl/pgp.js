import * as openpgp from 'openpgp'

/**
 * @param {{ privateKey: string, passphrase: string }} params
 */
const unlockPrivateKey = async ({ privateKey, passphrase }) => {
  const key = await openpgp.readPrivateKey({ armoredKey: privateKey })
  return key.isDecrypted()
    ? key
    : openpgp.decryptKey({ privateKey: key, passphrase })
}

/**
 * Checks that NRF's private key opens with its passphrase.
 * @param {{ privateKey: string, passphrase: string }} params
 */
export async function assertPgpPrivateKeyUnlocks({ privateKey, passphrase }) {
  await unlockPrivateKey({ privateKey, passphrase })
}

/**
 * Whether the key has a subkey or primary key that can do the job now, which
 * it cannot if it is expired, revoked or not meant for that use.
 * @param {() => Promise<unknown>} findKey
 */
const canFindKey = (findKey) =>
  findKey().then(
    () => true,
    () => false
  )

/**
 * The fingerprint of an ASCII-armoured public or private key, whether it is a
 * private key, and whether it can sign or encrypt now (not expired or
 * revoked, and meant for that use).
 * @param {string} armoredKey
 * @returns {Promise<{ fingerprint: string, isPrivate: boolean, canSign: boolean, canEncrypt: boolean }>}
 */
export async function pgpKeyDetails(armoredKey) {
  const key = await openpgp.readKey({ armoredKey })
  return {
    fingerprint: key.getFingerprint(),
    isPrivate: key.isPrivate(),
    canSign: await canFindKey(() => key.getSigningKey()),
    canEncrypt: await canFindKey(() => key.getEncryptionKey())
  }
}

/**
 * Encrypts data to the recipient's public key and signs it with our private
 * key, returning a binary OpenPGP message. Throws if either key cannot be read
 * or the passphrase does not open our private key. Nothing is caught here: the
 * caller decides what a failure means.
 * @param {{ data: Buffer, encryptionKey: string, signingKey: string, passphrase: string }} params
 *   keys are ASCII-armoured
 * @returns {Promise<Buffer>}
 */
export async function encryptAndSign({
  data,
  encryptionKey,
  signingKey,
  passphrase
}) {
  const [encryptionKeys, signingKeys] = await Promise.all([
    openpgp.readKey({ armoredKey: encryptionKey }),
    unlockPrivateKey({ privateKey: signingKey, passphrase })
  ])
  const encrypted = await openpgp.encrypt({
    message: await openpgp.createMessage({ binary: data }),
    encryptionKeys,
    signingKeys,
    format: 'binary'
  })
  return Buffer.from(encrypted)
}

const armourHeader = '-----BEGIN PGP MESSAGE-----'

/**
 * Reading a message decompresses any compressed data outside the encryption,
 * so it needs the same limit as decrypting.
 * @param {{ data: Buffer, config: { maxDecompressedMessageSize: number } }} params
 */
const readBinaryOrArmoured = ({ data, config }) =>
  data.subarray(0, armourHeader.length).toString('latin1') === armourHeader
    ? openpgp.readMessage({ armoredMessage: data.toString('latin1'), config })
    : openpgp.readMessage({ binaryMessage: data, config })

// SSCL sign with SHA-1 and say they cannot change it, so SHA-1 is accepted
// here, for checking SSCL's files only. openpgp rejects it by default. MD5 and
// RIPEMD stay rejected.
const ssclMessageHashRejects = new Set([
  openpgp.enums.hash.md5,
  openpgp.enums.hash.ripemd
])

/**
 * Decrypts an OpenPGP message, binary or ASCII-armoured, with our private key
 * and verifies it was signed by the expected key. Throws if decryption fails,
 * the message has no valid signature from that key, or it decompresses to more
 * than maxDecompressedBytes, whether the compression is inside or outside the
 * encryption (decompression happens before the signature check).
 * @param {{ data: Buffer, decryptionKey: string, passphrase: string, verificationKey: string, maxDecompressedBytes: number }} params
 *   keys are ASCII-armoured
 * @returns {Promise<Buffer>} the decrypted data
 */
export async function decryptAndVerify({
  data,
  decryptionKey,
  passphrase,
  verificationKey,
  maxDecompressedBytes
}) {
  const config = {
    maxDecompressedMessageSize: maxDecompressedBytes,
    rejectMessageHashAlgorithms: ssclMessageHashRejects
  }
  const [message, decryptionKeys, verificationKeys] = await Promise.all([
    readBinaryOrArmoured({ data, config }),
    unlockPrivateKey({ privateKey: decryptionKey, passphrase }),
    openpgp.readKey({ armoredKey: verificationKey })
  ])
  const { data: decrypted } = await openpgp.decrypt({
    message,
    decryptionKeys,
    verificationKeys,
    expectSigned: true,
    format: 'binary',
    config
  })
  return Buffer.from(decrypted)
}
