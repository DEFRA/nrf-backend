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
 * The backend's response to POST /sftp/test-file.
 * @param {{
 *   ok?: boolean,
 *   pushed?: string,
 *   pushFolder?: string[],
 *   pulled?: [string, import('../../services/sftp/sscl-client.js').PullStatus][],
 *   notProcessed?: number
 * }} [params] - pulled is [filename, status] pairs
 */
export const ssclTestExchangeResponse = ({
  ok = true,
  pushed = ssclTestInvoiceFilename,
  pushFolder = [],
  pulled = [],
  notProcessed = 0
} = {}) => ({
  ok,
  pushed: { ok: true, filename: pushed },
  pushFolder: { ok: true, files: pushFolder.map((name) => ({ name })) },
  pulled: {
    ok,
    files: pulled.map(([filename, status]) => ({ filename, status })),
    notProcessed
  }
})

/** What the fake SSCL's GET /received shows once it has replied to the invoice. */
export const fakeSsclReceivedWithReply = [
  { ...fakeSsclInvoiceRecord, replyFilename: fakeSsclInvoiceReplyFilename }
]

/** Two exchanges, of which the second pulls the reply to the first's push. */
export const ssclTestExchangesWithReply = [
  ssclTestExchangeResponse(),
  ssclTestExchangeResponse({
    pulled: [[fakeSsclInvoiceReplyFilename, 'received']]
  })
]

/** A customer file as the fake SSCL records it. */
export const fakeSsclCustomerRecord = {
  ...fakeSsclInvoiceRecord,
  filename: ssclTestCustomerFilename
}
