import {
  anotherEdp,
  commitmentLevy,
  commitmentUser,
  laterLevy,
  quoteLevy,
  testCertificateCreatedAt,
  testEdp,
  testQuoteId,
  validQuotePayload
} from './quotePayloads.js'
import { LPAS_NOT_RECORDED, QUOTE_LPA_NAMES } from './lpas.js'

const NRL_REFERENCE = 'NRL-000042'

export const INVALID_EMAIL = 'not-an-email'

/**
 * A second reference, for proving a value in the email comes from the input
 * rather than from the code.
 */
export const SECOND_NRL_REFERENCE = 'NRL-000777'

/**
 * The words that follow the reference in each email's subject line. The
 * subjects below are built from them, so a test can assert on another
 * reference without retyping the wording.
 */
export const QUOTE_EMAIL_SUBJECT_WORDING = 'Nature restoration levy quote'
export const RETRIEVE_QUOTE_EMAIL_SUBJECT_WORDING =
  'Nature restoration levy retrieve quote'
export const COMMITMENT_CERTIFICATE_EMAIL_SUBJECT_WORDING =
  'Nature restoration levy commitment certificate'
export const NE_OPERATIONS_CERTIFICATE_EMAIL_SUBJECT_WORDING =
  'Commitment certificate created'
export const SERVICE_URL = 'http://localhost:3000'

/**
 * A figure of a thousand or more housing units, and the figure as an email
 * shows it, with a comma between the thousands.
 */
export const housingUnitsInThousands = 1200
export const housingUnitsInThousandsText = '1,200'

/**
 * @param {{ edpName: string, baseAmount: number | string, amountInflationAdjusted: number | string, amountExcludingVat?: number }} params
 */
export const edpWithLevy = ({ edpName, ...levyGbp }) => ({
  edpName,
  levyGbp
})

export const validQuoteEmailInput = {
  nrfQuoteReference: NRL_REFERENCE,
  nrfServiceUrl: SERVICE_URL,
  edps: [
    edpWithLevy({
      edpName: quoteLevy.edpName,
      baseAmount: quoteLevy.provisionalAmount,
      amountInflationAdjusted: quoteLevy.inflationAdjustedAmount
    })
  ],
  housingUnits: 10,
  planningType: 'full-planning-permission',
  requestToUseLink: `${SERVICE_URL}/request-to-use/enter-nrl-reference?nrlReference=${NRL_REFERENCE}`
}

/**
 * The two levy lines of the quote email for `underMinimumLevy`: the
 * provisional amount is shown, not the £0 charged.
 */
export const UNDER_MINIMUM_LEVY_EMAIL_LINES = [
  '### Provisional nature restoration levy amount: £49.99 (plus VAT)',
  '### Inflation-adjusted nature restoration levy amount: £0 (plus VAT)'
]

export const validRetrieveQuoteEmailInput = {
  nrfQuoteReference: NRL_REFERENCE,
  retrieveQuoteUrl: `${SERVICE_URL}/request-to-use/retrieve/${NRL_REFERENCE}/abc123token`
}

/**
 * The whole quote email for `validQuoteEmailInput`, as the user receives it.
 * The copy was lifted unchanged from the Notify template this code replaced,
 * so change it only together with a deliberate change to that copy.
 */
export const expectedQuoteEmail = {
  subject: `${NRL_REFERENCE} – ${QUOTE_EMAIL_SUBJECT_WORDING}`,
  content: `# Nature restoration levy – quote

## NRL reference: NRL-000042

Thank you for submitting details of the relevant development on [Get a quote for the nature restoration levy](http://localhost:3000).

This is an indicative nature restoration levy quote, based on the details you provided. For the purposes of section 72 of the Planning and Infrastructure Act 2025, this quote\u00A0does not commit you to pay the nature restoration levy and does not disapply any relevant environmental obligations. A Local Planning Authority must not accept this quote as part of any planning and decision-making processes.

## Details of your relevant development

You told us the relevant development\u00A0is planned to have:
- full planning permission
- housing with a total of 10 unit(s)

## What you might need to pay

Your relevant development is planned in Norfolk Fens east.

### Provisional nature restoration levy amount: £26,750 (plus VAT)

The amount is calculated from the charging schedule in the relevant EDP.

### Inflation-adjusted nature restoration levy amount: £27,500 (plus VAT)

This shows the indicative levy amount for the year the quote was issued. The amount includes annual inflation in line with the Royal Institute of Chartered Surveyors (RICS) Community Infrastructure Levy (CIL) Index, published on 1 November and applied on 1 January for the following calendar year. This quote is indicative and subject to annual inflation. It shows the amount you may need to pay if you request to use the nature restoration levy.

## Next steps

You do not need to pay anything now, this service is designed to help you plan how to meet your environmental obligations. You can [get another quote](http://localhost:3000) at any time.

Keep this email for your records.

When you are ready to start the planning and development process, you can [request to use the nature restoration levy](http://localhost:3000/request-to-use/enter-nrl-reference?nrlReference=NRL-000042). Once your request is accepted, you will receive a commitment certificate. You can submit this alongside your planning application.

## How your nature restoration levy was calculated

Your levy has been calculated from the details you submitted and the charging schedule for the EDP. [Read about the charging schedule for the EDP](#).

## What your levy will pay for

Your levy will fund conservation measures delivered under the relevant EDPs, including their long-term management,\u00A0monitoring\u00A0and maintenance\u00A0as well as administration costs. EDPs set out measures needed to address the environmental impacts of development in an area and deliver an overall improvement in the conservation status of the environmental feature set out in the EDP.

## Get help with the nature restoration levy

If you need help with the nature restoration levy, contact Natural England.

Email: [enquiries@naturalengland.org.uk](mailto:enquiries@naturalengland.org.uk)

Telephone: 0300 060 3900

Monday to Friday, 10am to 4pm, except bank holidays

[Find out about call charges](https://www.gov.uk/call-charges)

[What do you think of this service?](https://defragroup.eu.qualtrics.com/jfe/form/SV_9yRhrdtbb3vmw86?Journey=Quote) (takes 30 seconds)`
}

/**
 * The whole retrieve your quote email for `validRetrieveQuoteEmailInput`, as
 * the user receives it. Change it only together with a deliberate change to
 * that copy.
 */
export const expectedRetrieveQuoteEmail = {
  subject: `${NRL_REFERENCE} – ${RETRIEVE_QUOTE_EMAIL_SUBJECT_WORDING}`,
  content: `# Nature restoration levy – retrieve your quote details

## NRL reference: NRL-000042

Retrieve the details you previously gave us for your quote. Use them to provide the information needed to request to use the nature restoration levy.

[Retrieve the quote details](http://localhost:3000/request-to-use/retrieve/NRL-000042/abc123token).

## Get help with the nature restoration levy

If you need help with the nature restoration levy, contact Natural England.

Email: [enquiries@naturalengland.org.uk](mailto:enquiries@naturalengland.org.uk)

Telephone: 0300 060 3900

Monday to Friday, 10am to 4pm, except bank holidays

[Find out about call charges](https://www.gov.uk/call-charges)`
}

/**
 * The quote a completed request to use leaves behind, as the database returns
 * it to the senders of the certificate emails: only the columns the emails use.
 * `email_address` is the quote journey's; `user_email` is the Defra ID
 * account's of the user who requested to use the levy.
 */
export const commitmentCertificateEmailQuoteRow = {
  id: testQuoteId,
  reference: NRL_REFERENCE,
  email_address: validQuotePayload.email,
  user_id: 'a3c1e2f4-5b6d-4e7f-8a9b-0c1d2e3f4a5b',
  user_defra_id: commitmentUser.defraId,
  user_email: commitmentUser.email,
  edp_id: testEdp.edpId,
  edp_name: testEdp.edpName,
  lpas: QUOTE_LPA_NAMES
}

/**
 * A levy calculation as the JSON of a committed row holds it: the levy columns
 * under their names, the amounts and the dates as text.
 * @param {import('../../../services/db/quote_levy_history/queries.js').LevyCalculation} levy
 */
const committedRowJson = (levy) => ({
  edp_id: levy.edpId,
  edp_name: levy.edpName,
  levy_provisional_amount: levy.provisionalAmount.toFixed(2),
  levy_inflation_adjusted: levy.inflationAdjustedAmount.toFixed(2),
  levy_model_version: levy.calculatorVersion,
  levy_calculated_at: levy.calculationDate,
  levy_base_charge_per_unit: levy.baseChargePerUnit.toFixed(2),
  levy_units: levy.units,
  levy_original_base_amount: levy.originalBaseAmount.toFixed(2),
  levy_original_base_charge_per_unit: levy.originalBaseChargePerUnit.toFixed(2),
  journey: 'request_to_use',
  levy_created_at: testCertificateCreatedAt.toISOString()
})

/**
 * The quote of `commitmentCertificateEmailQuoteRow` once the request to use
 * has saved the levy it committed to, as the database returns it to the retry
 * worker. The amounts are NUMERIC columns, so they arrive as strings, and its
 * certificate's committed row arrives as JSON, with the amounts as text.
 */
export const commitmentCertificateEmailCommittedQuoteRow = {
  ...commitmentCertificateEmailQuoteRow,
  commitment_certificate_created_at: testCertificateCreatedAt,
  commitment_certificate_template_version: 1,
  commitment_certificate_expires_on: '2027-06-18',
  developer_organisation_name: null,
  levy_provisional_amount: '30000.00',
  levy_inflation_adjusted: '30000.00',
  levy_units: commitmentLevy.units,
  committed_levy_rows: [committedRowJson(commitmentLevy)]
}

/**
 * The quote of `commitmentCertificateEmailCommittedQuoteRow` once it has a
 * later calculation, which is its current one: another amount, under another
 * EDP name. Nothing that shows the certificate may show it.
 */
export const commitmentCertificateEmailLaterCalculationRow = {
  ...commitmentCertificateEmailCommittedQuoteRow,
  edp_name: anotherEdp.edpName,
  levy_provisional_amount: laterLevy.provisionalAmount.toFixed(2),
  levy_inflation_adjusted: laterLevy.inflationAdjustedAmount.toFixed(2)
}

/**
 * The levy amounts of `certificateLevy` as an email shows them, its units, and
 * the provisional amount of the later calculation `laterLevy`, which no email
 * about what the certificate committed to may show.
 */
export const committedLevyAmountText = '£4,500'
export const committedInflationAdjustedAmountText = '£4,725.50'
export const committedUnitsText = '120'
export const laterLevyAmountText = '£5,000'

export const COMMITMENT_CERTIFICATE_PAGE_PATH =
  '/request-to-use/commitment-certificate'

export const COMMITMENT_CERTIFICATE_LINK_EMAIL_TYPE =
  'commitment_certificate_link'

export const START_PAGE_URL = `${SERVICE_URL}/manage/start-page`

export const validCommitmentCertificateEmailInput = {
  nrfQuoteReference: NRL_REFERENCE,
  startPageUrl: START_PAGE_URL,
  certificateUrl: `${SERVICE_URL}${COMMITMENT_CERTIFICATE_PAGE_PATH}/${NRL_REFERENCE}`,
  edpNames: [testEdp.edpName],
  housingUnits: commitmentLevy.units,
  levyAmount: commitmentLevy.provisionalAmount,
  levyAmountInflationAdjusted: commitmentLevy.inflationAdjustedAmount
}

/**
 * The whole request to use confirmation email for
 * `validCommitmentCertificateEmailInput`, as the user receives it. Change it
 * only together with a deliberate change to that copy.
 */
export const expectedCommitmentCertificateEmail = {
  subject: `${NRL_REFERENCE} – ${COMMITMENT_CERTIFICATE_EMAIL_SUBJECT_WORDING}`,
  content: `# You have requested to use the nature restoration levy

## NRL reference: NRL-000042

Thank you for submitting details of the relevant development on [Request to use the nature restoration levy](http://localhost:3000/manage/start-page).

## Next steps

[Download your commitment certificate](http://localhost:3000/request-to-use/commitment-certificate/NRL-000042)

Submit this certificate with your planning application.

Your commitment will expire after 6 months from the date of issue, unless an application for planning permission is made.

This commitment certificate will disapply the relevant environmental obligations that would otherwise have arisen because of the environmental impact of the development.

Environmental impacts of development not covered by this Environmental Delivery Plan (EDP) will need to be addressed through other environmental assessment processes such as a [habitats regulations assessment](https://www.gov.uk/guidance/habitats-regulations-assessments-protecting-a-european-site).

## Details of the relevant development

The relevant development is planned to have housing with a total of 10 units.

## Environmental Delivery Plan (EDP)

Norfolk Fens east.

## Nature restoration levy amount

### Provisional nature restoration levy amount

£30,000 (plus VAT)

The provisional amount is calculated from the charging schedule in the relevant EDP.

### Inflation-adjusted nature restoration levy amount

£30,000 (plus VAT)

The inflation-adjusted amount shows the indicative levy amount for the year this commitment was issued. Inflation adjustments will continue to apply until the total levy amount has been paid.

## How the nature restoration levy was calculated

The levy has been calculated from the details you submitted and the charging schedule for the relevant EDP. [Read about the charging schedule for the EDP](#).

The levy amount is shown excluding VAT, which is charged at 20%.

The amount includes annual inflation in line with the Royal Institution of Chartered Surveyors (RICS) Community Infrastructure Levy (CIL) Index, published 1 November and applied 1 January for the following calendar year.

## What your levy will pay for

Your levy will fund conservation measures delivered under the relevant EDPs, including their long-term management, monitoring and maintenance as well as scheme administration costs.

EDPs set out measures needed to address the environmental impacts of development in an area and deliver an overall improvement in the conservation status of the environmental feature(s) set out in the EDP.

## Preparing to pay the nature restoration levy

If planning permission (or any other type of consent, permission or authorisation as appropriate) is granted and you are ready to commence development, you will need to assume liability to pay the levy in line with Regulation 8 of the Levy Regulations. The assumption of liability notice should be submitted only when you are ready to commence development, because this will trigger payment of the levy. [View the liability forms for the nature restoration levy](#).

Your levy liability arises when you assume liability to pay. Natural England will issue a liability notice that sets out your total levy liability and payment terms.

During the assumption of liability process, you will confirm if you will be paying the levy in full or through an instalment plan where available. [Read about paying by instalments](#).

We will adjust your levy amount for inflation based on the calendar year in which your levy liability arises. We will also apply annual inflation to each instalment payment.

You must pay the levy in full, or make your first instalment payment, before commencement of development. We will then notify the local planning authority that the condition has been met. [Read about paying the nature restoration levy](#).

There are possible consequences if the levy is not paid. [Learn about the nature restoration levy enforcement policy](#).

## Get help with the nature restoration levy

If you need help with the nature restoration levy, contact Natural England.

Email: [enquiries@naturalengland.org.uk](mailto:enquiries@naturalengland.org.uk)
Telephone: 0300 060 3900
Monday to Friday, 10am to 4pm, except bank holidays

[Find out about call charges](https://www.gov.uk/call-charges)

[What do you think of this service?](https://defragroup.eu.qualtrics.com/jfe/form/SV_9yRhrdtbb3vmw86?Journey=RequestToUse) (takes 30 seconds)`
}

export const NE_OPERATIONS_CERTIFICATE_EMAIL_TYPE = 'ne_operations_certificate'

/**
 * Where the Natural England operations email goes outside production.
 */
export const NE_OPERATIONS_TEST_EMAIL_ADDRESS = 'nrfjourneytests@gmail.com'

export const validNeOperationsCertificateEmailInput = {
  nrfQuoteReference: NRL_REFERENCE,
  developerEmailAddress: commitmentUser.email,
  lpaNames: QUOTE_LPA_NAMES,
  certificateUrl: validCommitmentCertificateEmailInput.certificateUrl
}

/**
 * The line of the Natural England operations email that lists the LPAs.
 * @param {readonly string[] | typeof LPAS_NOT_RECORDED} lpaNames - the names,
 *   or `LPAS_NOT_RECORDED`
 * @returns {string}
 */
export const lpasEmailLine = (lpaNames) =>
  `Local planning authorities: ${lpaNames === LPAS_NOT_RECORDED ? lpaNames : lpaNames.join(', ')}\n`

/**
 * The whole Natural England operations email for
 * `validNeOperationsCertificateEmailInput`, as the team receives it. Change it
 * only together with a deliberate change to that copy.
 */
export const expectedNeOperationsCertificateEmail = {
  subject: `${NRL_REFERENCE} – ${NE_OPERATIONS_CERTIFICATE_EMAIL_SUBJECT_WORDING}`,
  content: `# A commitment certificate has been created

NRL reference: NRL-000042
Developer email address: ${commitmentUser.email}
${lpasEmailLine(QUOTE_LPA_NAMES)}Commitment certificate: ${SERVICE_URL}/request-to-use/commitment-certificate/NRL-000042`
}
