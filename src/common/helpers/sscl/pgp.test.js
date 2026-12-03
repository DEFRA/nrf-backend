import * as openpgp from 'openpgp'

import {
  assertPgpPrivateKeyUnlocks,
  decryptAndVerify,
  encryptAndSign,
  pgpKeyDetails
} from './pgp.js'
import { pgpTestErrors } from '../../../test-utils/fixtures/sscl.js'
import { generatePgpTestKeys } from '../../../test-utils/pgp-test-keys.js'
import { compressedOnlyMessage } from '../../../test-utils/pgp-test-messages.js'

const plaintextContent = 'NRF test file\n'
const plaintext = Buffer.from(plaintextContent)
const maxDecompressedBytes = 1024 * 1024

describe('pgp', () => {
  let keys

  beforeAll(async () => {
    keys = await generatePgpTestKeys()
  })

  const unlockedNrfKey = async () =>
    openpgp.decryptKey({
      privateKey: await openpgp.readPrivateKey({
        armoredKey: keys.nrf.privateKey
      }),
      passphrase: keys.nrf.passphrase
    })

  const pushAsNrf = (data = plaintext) =>
    encryptAndSign({
      data,
      encryptionKey: keys.ssclEncryption.publicKey,
      signingKey: keys.nrf.privateKey,
      passphrase: keys.nrf.passphrase
    })

  const readAsSscl = (data) =>
    decryptAndVerify({
      data,
      decryptionKey: keys.ssclEncryption.privateKey,
      passphrase: keys.ssclEncryption.passphrase,
      verificationKey: keys.nrf.publicKey,
      maxDecompressedBytes
    })

  it('encrypts to the recipient key and signs with ours so the recipient can read and verify it', async () => {
    const encrypted = await pushAsNrf()

    const data = await readAsSscl(encrypted)

    expect(encrypted.includes(plaintext)).toBe(false)
    expect(data.toString()).toBe(plaintextContent)
  })

  it('reads an ASCII-armoured message as well as a binary one', async () => {
    const armoured = await openpgp.encrypt({
      message: await openpgp.createMessage({ binary: plaintext }),
      encryptionKeys: await openpgp.readKey({
        armoredKey: keys.ssclEncryption.publicKey
      }),
      signingKeys: await unlockedNrfKey()
    })

    const data = await readAsSscl(Buffer.from(armoured))

    expect(armoured.startsWith('-----BEGIN PGP MESSAGE-----')).toBe(true)
    expect(data.toString()).toBe(plaintextContent)
  })

  it('rejects a signed file that decompresses to more than the limit', async () => {
    const bomb = await openpgp.encrypt({
      message: await openpgp.createMessage({
        binary: Buffer.alloc(maxDecompressedBytes * 2)
      }),
      encryptionKeys: await openpgp.readKey({
        armoredKey: keys.ssclEncryption.publicKey
      }),
      signingKeys: await unlockedNrfKey(),
      format: 'binary',
      config: {
        preferredCompressionAlgorithm: openpgp.enums.compression.zlib
      }
    })

    expect(bomb.length).toBeLessThan(maxDecompressedBytes)
    await expect(readAsSscl(Buffer.from(bomb))).rejects.toThrow(
      /Maximum decompressed message size exceeded/
    )
  })

  it('rejects a file compressed outside the encryption that decompresses to more than the limit', async () => {
    const bomb = await compressedOnlyMessage(
      Buffer.alloc(maxDecompressedBytes * 2)
    )

    expect(bomb.length).toBeLessThan(maxDecompressedBytes)
    await expect(readAsSscl(bomb)).rejects.toThrow(
      /Maximum decompressed message size exceeded/
    )
  })

  it('rejects a file signed by someone other than the expected signer', async () => {
    const encrypted = await encryptAndSign({
      data: plaintext,
      encryptionKey: keys.ssclEncryption.publicKey,
      signingKey: keys.stranger.privateKey,
      passphrase: keys.stranger.passphrase
    })

    await expect(readAsSscl(encrypted)).rejects.toThrow(
      pgpTestErrors.unknownSigner
    )
  })

  describe('signature hash algorithm', () => {
    const { hash } = openpgp.enums
    // RSA, as SSCL's signing key is: for an ECC key openpgp signs with at
    // least the curve's hash whatever is asked for
    let rsaSigner

    beforeAll(async () => {
      const { privateKey, publicKey } = await openpgp.generateKey({
        type: 'rsa',
        rsaBits: 2048,
        userIDs: [{ name: 'RSA signer' }],
        format: 'object'
      })
      rsaSigner = { privateKey, publicKey: publicKey.armor() }
    })

    const allowAnyHash = {
      rejectHashAlgorithms: new Set(),
      rejectMessageHashAlgorithms: new Set()
    }

    // openpgp picks the signature hash from the preferences of the key signed
    // for, so the signature is made for a key that prefers the one wanted
    const signedWith = async (hashAlgorithm) => {
      const { publicKey: prefersHash } = await openpgp.generateKey({
        userIDs: [{ name: 'Prefers the hash' }],
        format: 'object',
        config: { ...allowAnyHash, preferredHashAlgorithm: hashAlgorithm }
      })
      const signed = await openpgp.sign({
        message: await openpgp.createMessage({ binary: plaintext }),
        signingKeys: rsaSigner.privateKey,
        recipientKeys: prefersHash,
        format: 'object',
        config: {
          ...allowAnyHash,
          preferredHashAlgorithm: hashAlgorithm,
          // The salt notation needs a SHA-2 hash. SSCL's gpg adds none
          nonDeterministicSignaturesViaNotation: false
        }
      })
      return Buffer.from(
        await openpgp.encrypt({
          message: signed,
          encryptionKeys: await openpgp.readKey({
            armoredKey: keys.ssclEncryption.publicKey
          }),
          format: 'binary'
        })
      )
    }

    const readSignedByRsa = (data) =>
      decryptAndVerify({
        data,
        decryptionKey: keys.ssclEncryption.privateKey,
        passphrase: keys.ssclEncryption.passphrase,
        verificationKey: rsaSigner.publicKey,
        maxDecompressedBytes
      })

    const signatureHashOf = async (encrypted) => {
      const message = await openpgp.readMessage({ binaryMessage: encrypted })
      const decrypted = await message.decrypt([
        await openpgp.decryptKey({
          privateKey: await openpgp.readPrivateKey({
            armoredKey: keys.ssclEncryption.privateKey
          }),
          passphrase: keys.ssclEncryption.passphrase
        })
      ])
      return decrypted.packets.findPacket(openpgp.enums.packet.onePassSignature)
        .hashAlgorithm
    }

    it('accepts a file signed with SHA-1, as SSCL sign theirs', async () => {
      const encrypted = await signedWith(hash.sha1)

      expect(await signatureHashOf(encrypted)).toBe(hash.sha1)
      const data = await readSignedByRsa(encrypted)
      expect(data.toString()).toBe(plaintextContent)
    })

    it('still rejects a file signed with MD5', async () => {
      const encrypted = await signedWith(hash.md5)

      expect(await signatureHashOf(encrypted)).toBe(hash.md5)
      await expect(readSignedByRsa(encrypted)).rejects.toThrow(
        /Insecure (message )?hash algorithm: MD5/
      )
    })

    it('signs the files we push with SHA-256 or stronger, with an RSA key too', async () => {
      const encrypted = await encryptAndSign({
        data: plaintext,
        encryptionKey: keys.ssclEncryption.publicKey,
        signingKey: rsaSigner.privateKey.armor(),
        passphrase: ''
      })

      expect([hash.sha256, hash.sha384, hash.sha512]).toContain(
        await signatureHashOf(encrypted)
      )
    })
  })

  it('rejects an unsigned file', async () => {
    const unsigned = await openpgp.encrypt({
      message: await openpgp.createMessage({ binary: plaintext }),
      encryptionKeys: await openpgp.readKey({
        armoredKey: keys.ssclEncryption.publicKey
      }),
      format: 'binary'
    })

    await expect(readAsSscl(Buffer.from(unsigned))).rejects.toThrow(
      pgpTestErrors.notSigned
    )
  })

  it('rejects a file that was not encrypted to our key', async () => {
    const encrypted = await pushAsNrf()

    await expect(
      decryptAndVerify({
        data: encrypted,
        decryptionKey: keys.stranger.privateKey,
        passphrase: keys.stranger.passphrase,
        verificationKey: keys.nrf.publicKey,
        maxDecompressedBytes
      })
    ).rejects.toThrow(/No decryption key packets found/)
  })

  it('rejects a private key with the wrong passphrase', async () => {
    await expect(
      encryptAndSign({
        data: plaintext,
        encryptionKey: keys.ssclEncryption.publicKey,
        signingKey: keys.nrf.privateKey,
        passphrase: 'wrong'
      })
    ).rejects.toThrow(/Incorrect key passphrase/)
  })

  it('accepts the passphrase that opens the private key', async () => {
    await expect(
      assertPgpPrivateKeyUnlocks({
        privateKey: keys.nrf.privateKey,
        passphrase: keys.nrf.passphrase
      })
    ).resolves.toBeUndefined()
  })

  it('rejects a passphrase that does not open the private key', async () => {
    await expect(
      assertPgpPrivateKeyUnlocks({
        privateKey: keys.nrf.privateKey,
        passphrase: 'wrong'
      })
    ).rejects.toThrow(/Incorrect key passphrase/)
  })

  it('uses a private key that has no passphrase as it is', async () => {
    const { privateKey } = await openpgp.generateKey({
      type: 'ecc',
      curve: 'curve25519Legacy',
      userIDs: [{ name: 'No passphrase' }],
      format: 'armored'
    })

    await expect(
      assertPgpPrivateKeyUnlocks({ privateKey, passphrase: '' })
    ).resolves.toBeUndefined()
  })

  it('gives a private key and its public key the same fingerprint', async () => {
    const fromPrivate = await pgpKeyDetails(keys.nrf.privateKey)
    const fromPublic = await pgpKeyDetails(keys.nrf.publicKey)
    const other = await pgpKeyDetails(keys.stranger.publicKey)

    expect(fromPrivate.fingerprint).toBe(fromPublic.fingerprint)
    expect(fromPrivate.fingerprint).not.toBe(other.fingerprint)
  })

  it('says whether a key is a private key', async () => {
    await expect(pgpKeyDetails(keys.nrf.privateKey)).resolves.toMatchObject({
      isPrivate: true
    })
    await expect(pgpKeyDetails(keys.nrf.publicKey)).resolves.toMatchObject({
      isPrivate: false
    })
  })

  it('says a key made now can sign and encrypt', async () => {
    await expect(pgpKeyDetails(keys.nrf.publicKey)).resolves.toMatchObject({
      canSign: true,
      canEncrypt: true
    })
  })

  it('says an expired key can neither sign nor encrypt', async () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
    const { publicKey } = await openpgp.generateKey({
      type: 'ecc',
      curve: 'curve25519Legacy',
      userIDs: [{ name: 'Expired' }],
      date: twoDaysAgo,
      keyExpirationTime: 60 * 60,
      format: 'armored'
    })

    await expect(pgpKeyDetails(publicKey)).resolves.toMatchObject({
      canSign: false,
      canEncrypt: false
    })
  })

  it('says a revoked key can neither sign nor encrypt', async () => {
    const { privateKey } = await openpgp.generateKey({
      type: 'ecc',
      curve: 'curve25519Legacy',
      userIDs: [{ name: 'Revoked' }],
      format: 'object'
    })
    const { publicKey } = await openpgp.revokeKey({
      key: privateKey,
      format: 'armored'
    })

    await expect(pgpKeyDetails(publicKey)).resolves.toMatchObject({
      canSign: false,
      canEncrypt: false
    })
  })
})
