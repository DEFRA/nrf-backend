export const ssclTestInvoiceText = 'invoices'
export const ssclTestCustomerFilename = 'rainv_NRLCUST_20261118143005.dat.pgp'
/** A reply name as SSCL might send it; SSCL's names are not agreed yet. */
export const ssclTestReplyFilename = 'SSCL_1.pgp'
export const ssclTestSecondReplyFilename = 'SSCL_2.pgp'
/** What openpgp says about a file with no signature, or someone else's. */
export const pgpTestErrors = {
  notSigned: 'Message is not signed',
  unknownSigner: /Could not find signing key/
}
const notPgp = Buffer.from('not pgp')
/** A file NRF cannot verify. */
export const ssclTestGarbageFile = { filename: 'unsigned.pgp', data: notPgp }
/** Sorts before the startup reply, so it takes the first slot of a pull. */
export const ssclTestGarbageFirstFile = {
  filename: 'a_garbage.pgp',
  data: notPgp
}
export const fakeSsclSecondReplyFilename =
  'fake_sscl_reply_second_20261118143005.txt.pgp'
export const fakeSsclReplyTime = new Date('2026-11-18T14:30:05Z')
export const fakeSsclStartupReplyFilename =
  'fake_sscl_reply_startup_20261118143005.txt.pgp'
export const fakeSsclStartupReplyText =
  'Fake SSCL reply about startup at 2026-11-18T14:30:05.000Z\n'
/** When the test invoice file is sent. */
export const ssclTestInvoiceTime = new Date('2026-11-09T17:30:05Z')
/** The name of the test invoice file without its .dat.pgp extension. */
export const ssclTestInvoiceStem = 'rainv_NRLINV_20261109173005'
export const ssclTestInvoiceFilename = `${ssclTestInvoiceStem}.dat.pgp`
/** Stands in for an SFTP fault server where only its settings are read. */
export const ssclTestFaultServerStub = {
  settings: () => ({
    host: '127.0.0.1',
    port: 2222,
    hostKey: 'host key',
    privateKey: 'private key'
  })
}

/** A test invoice file that sorts after ssclTestInvoiceFilename. */
export const ssclTestLaterInvoiceFilename =
  'rainv_NRLINV_20261109173006.dat.pgp'
/** The fake SSCL's reply to ssclTestInvoiceFilename at fakeSsclReplyTime. */
export const fakeSsclInvoiceReplyFilename = `fake_sscl_reply_${ssclTestInvoiceStem}_20261118143005.txt.pgp`

/** A reply from the fake SSCL, at fakeSsclReplyTime, over 32 KB once decrypted. */
export const fakeSsclLargeReplyFilename =
  'fake_sscl_reply_large_20261118143005.txt.pgp'

/** A name SSCL does not accept for a pushed file. */
export const ssclBadlyNamedTestFilename = 'NRF_TEST_20261118143005.txt.pgp'

/** The fake SSCL's settings from its compose service, without its keys. */
export const fakeSsclComposeEnv = {
  FAKE_SSCL_SFTP_HOST: 'sscl-sftp',
  FAKE_SSCL_PUSH_USER: 'CDDEFTNRLIn',
  FAKE_SSCL_PUSH_FOLDER: '/push',
  FAKE_SSCL_PULL_USER: 'CDDEFTNRLOut',
  FAKE_SSCL_PULL_FOLDER: '/pull',
  FAKE_SSCL_FAULT: ''
}

/** An accepted file as the fake SSCL records it. */
export const fakeSsclInvoiceRecord = {
  filename: ssclTestInvoiceFilename,
  receivedAt: fakeSsclReplyTime.toISOString(),
  size: 1,
  accepted: true,
  problems: []
}

/**
 * Content for an uploaded customer test file. Made up: SSCL's customer file
 * format is not used here.
 */
export const ssclTestCustomerText =
  'HDR|NRLCUST|1\nCUST|C0001|Test Developer Ltd\n'
