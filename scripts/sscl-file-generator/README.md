# SSCL file generator

This lives only on the `sscl-file-generator` branch of nrf-backend. It is not meant to be merged to `main`.

Generates a matching pair of sample SSCL files for the NRL customer and invoice interfaces, and validates them:

- `rainv_NRLCUST_yyyymmddhhmiss.dat` (customers)
- `rainv_NRLINV_yyyymmddhhmiss.dat` (invoices, credit notes and debit memos)

All generated data is fictional. Never add real customer data to the scripts or the output.

## Set up

Needs Node 24 and the backend dependencies. From the backend root:

```
npm ci
```

## Generate files

```
node scripts/sscl-file-generator/generate-sample-data.mjs --customers 20 --invoices 30 --credits 2
```

Files are written to `./sample-data` (gitignored). The script prints each file's path, batch ID, counts and total. It validates both files before writing either, so if validation fails it exits with code 1 and writes nothing.

For the same output format as the SSCL example files, add `--eol crlf`.

| Option                            | Default           | Description                                                                                                  |
| --------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------ |
| `--customers <n>`                 | 10                | Number of customer lines                                                                                     |
| `--invoices <n>`                  | same as customers | Number of invoice transactions. Invoices, credits and debit memos together can't exceed 10,000 per file      |
| `--max-lines <n>`                 | 3                 | Maximum lines per invoice                                                                                    |
| `--credits <n>`                   | 0                 | Credit notes fully reversing the first n invoices; cannot exceed `--invoices`                                |
| `--debit-memos <n>`               | 0                 | Single-line debit memos                                                                                      |
| `--sequence <n>`                  | 1                 | Batch sequence: changes batch IDs and transaction numbers                                                    |
| `--first-customer <n>`            | 123456            | First customer number after `NRL-`                                                                           |
| `--date <yyyy-mm-dd>`             | today (UTC)       | Batch date, transaction date and file name date                                                              |
| `--time <hh:mm:ss>`               | now (UTC)         | Time in the file names                                                                                       |
| `--date-format <example or spec>` | example           | Invoice file: `example` = `DD-Mon-YYYY`, `spec` = `DD-MON-YYYY`. The customer file always uses `DD-MON-YYYY` |
| `--seed <n>`                      | 1                 | Same options and seed give identical file contents. The file names also need the same `--date` and `--time`  |
| `--eol <lf or crlf>`              | lf                | Line ending                                                                                                  |
| `--bom`                           | off               | Add a UTF-8 BOM                                                                                              |
| `--out <dir>`                     | `./sample-data`   | Output folder                                                                                                |

- File names carry the date and time to the second (UTC), and both files in a run share one timestamp. The script refuses to replace an existing file, so two runs in the same second, or with the same `--date`, `--time` and `--out`, stop at the second with exit code 1.
- Never repeat a batch ID in files sent to SSCL: use a new `--sequence` for each batch you send. For local use, sequence 1 is fine.
- All data is fictional (`example.com` emails, `01632 960xxx` phone numbers). Never put real customer data into the script or the output.

## Other scenarios

- **A scenario the options can't express** (a specific customer name, a new memo line): edit `generate-sample-data.mjs`, not the `.dat` output, so the trailer counts and totals stay correct.
- **A deliberately invalid file:** generate a valid file, then edit the output by hand. Editing the generator to break a rule doesn't work, because the script validates before writing and writes nothing on failure. Note which rule the file breaks.

## Where the fixed values live

Change these only when SSCL confirms a new value.

| Value                                                                                          | Where                                                                                                 |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Profile class, country, tax code, unit of measure, memo line, salesperson, currency, line type | `DEFAULTS` in `generate-sample-data.mjs`                                                              |
| Levy line description                                                                          | `LEVY_DESCRIPTION` in `generate-sample-data.mjs`                                                      |
| Transaction comments text                                                                      | `trxComments` in `buildInvoiceLine` in `generate-sample-data.mjs`                                     |
| Primary site flag (`Y`)                                                                        | `primarySiteFlag` in `buildCustomerLine` in `generate-sample-data.mjs`                                |
| Invoice date case                                                                              | `--date-format` option; the customer file is always upper case (`main` in `generate-sample-data.mjs`) |
| Source (`NRL`), customer number prefix (`NRL-`)                                                | `SSCL_SOURCE` and `CUSTOMER_REF_PREFIX` in `sscl-common.js`                                           |
| Transaction categories, printing option                                                        | `TRANSACTION_CATEGORY` and `PRINTING_OPTION` in `sscl-invoice-spec.js`                                |

Source `NRL` (rather than `NEG_OU`) and the date formats are still open with SSCL.

## Run the tests

```
npx vitest run scripts/sscl-file-generator
```

The unit tests cover the spec modules' schemas, serialisers and parser. Run them after changing a spec module. They start the backend's Docker test containers first, as every backend test run does.

## Check the specs against the SSCL example files

```
node scripts/sscl-file-generator/validate-examples.mjs <customer.csv> <invoice.csv>
```

Run this after changing a spec module. It validates each file, checks that it regenerates identically, and exits with code 1 on failure. The example files are not in this public repo.

## Files

| File                                  | Purpose                                |
| ------------------------------------- | -------------------------------------- |
| `sscl-common.js`                      | Shared constants and helpers           |
| `sscl-customer-spec.js`               | Customer file schemas and serialiser   |
| `sscl-invoice-spec.js`                | Invoice file schemas and serialiser    |
| `generate-sample-data.mjs`            | Sample file generator                  |
| `validate-examples.mjs`               | Checks the specs against example files |
| `*.test.js`, `test-utils/fixtures.js` | Unit tests and their shared fixtures   |

## Changing a field layout

Change the spec modules, not the generator, then run the tests and `validate-examples.mjs`.

The field-level specs live only in Confluence, which is the source of truth: [customer](https://eaflood.atlassian.net/wiki/spaces/NRFDT/pages/6607044920/Customer+Interface+Technical+Details), [invoice](https://eaflood.atlassian.net/wiki/spaces/NRFDT/pages/6607077703/Invoice+Interface+Technical+Details). Check the current page before changing a module, and don't copy the specs into this public repo. Flow, business rules and open questions are in [SSCL Integration - NRL Customer and Invoice Interfaces](https://eaflood.atlassian.net/wiki/spaces/NRFDT/pages/6646694132/SSCL+Integration+-+NRL+Customer+and+Invoice+Interfaces).
