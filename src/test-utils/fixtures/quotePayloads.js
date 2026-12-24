import { boundaryGeojson } from './boundaryGeojson.js'
import { IMPACT_REQUESTED_AT } from './impact-requests.js'

export const validQuotePayload = {
  planningType: 'full-planning-permission',
  boundaryEntryType: 'draw',
  boundaryGeojson,
  housingUnits: 10,
  email: 'developer@housebuilder.com'
}

const [{ edpId: testEdpId, label: testEdpName }] =
  boundaryGeojson.intersectingEdps

// The EDP the levy endpoint prices and the impact assessment is for
export const testEdp = { edpId: testEdpId, edpName: testEdpName }

// Another EDP, such as one a boundary saved in request to use falls in
export const anotherEdp = { edpId: 456, edpName: 'Another EDP' }

// The levy endpoint's response when a quote is created for validQuotePayload
export const quoteLevy = {
  ...testEdp,
  calculationDate: '2026-09-14T10:30:15.000Z',
  provisionalAmount: 26750,
  inflationAdjustedAmount: 27500,
  originalBaseAmount: 26750,
  baseChargePerUnit: 2675,
  originalBaseChargePerUnit: 2675,
  calculatorVersion: 1,
  units: 10
}

// A levy under £50, which is charged at £0
export const underMinimumLevy = {
  ...quoteLevy,
  provisionalAmount: 49.99,
  inflationAdjustedAmount: 0
}

// quoteLevy's amounts as the get quote endpoint returns them: NUMERIC
// columns arrive as strings
export const quoteLevyStoredAmounts = {
  provisionalAmount: '26750.00',
  inflationAdjustedAmount: '27500.00'
}

// An impact assessment callback for a quote created for validQuotePayload
export const validEdpsPayload = {
  edps: [
    {
      ...testEdp,
      impact: {
        nitrogenTotal: {
          amount: 80,
          unit: 'mg/I TP',
          band: { min: 1, max: 3 }
        },
        phosphorusTotal: {
          amount: 60,
          unit: 'mg/I TP',
          band: { min: 1, max: 4 }
        }
      },
      catchments: [
        {
          label: 'Broads SAC',
          catchmentId: '27',
          catchmentOverlapPercentage: 67.4
        },
        {
          label: 'River Wensum SAC',
          catchmentId: '29',
          catchmentOverlapPercentage: 32.6
        }
      ],
      fullOutput: { nitrogenTotalKgPerYear: 80, phosphorusTotalKgPerYear: 60 }
    }
  ]
}

// validEdpsPayload with the request time the impact assessor echoes back
export const validImpactCallback = {
  ...validEdpsPayload,
  impactRequestedAt: IMPACT_REQUESTED_AT
}

// A callback from an impact assessor that still prices the levy and sends
// the EDP start date, which is rejected
export const legacyEdpsPayload = {
  edps: [
    {
      ...validEdpsPayload.edps[0],
      edpStartDate: '2026-01-01',
      levyGbp: {
        amountExcludingVat: 1000,
        amountInflationAdjusted: 1122,
        baseAmount: 1000,
        modelVersion: quoteLevy.calculatorVersion,
        calculationDate: quoteLevy.calculationDate,
        originalBaseAmount: quoteLevy.originalBaseAmount,
        baseChargePerUnit: quoteLevy.baseChargePerUnit,
        originalBaseChargePerUnit: quoteLevy.originalBaseChargePerUnit,
        units: quoteLevy.units
      }
    }
  ]
}

// A second assessment of validEdpsPayload's EDP with different totals
export const changedImpact = {
  nitrogenTotal: {
    ...validEdpsPayload.edps[0].impact.nitrogenTotal,
    amount: 12.5
  },
  phosphorusTotal: {
    ...validEdpsPayload.edps[0].impact.phosphorusTotal,
    amount: 3.25
  }
}

export const commitmentLevy = {
  ...testEdp,
  calculationDate: '2026-11-17T12:00:00.000Z',
  provisionalAmount: 30000,
  inflationAdjustedAmount: 30000,
  originalBaseAmount: 30000,
  baseChargePerUnit: 3000,
  originalBaseChargePerUnit: 3000,
  calculatorVersion: 1,
  units: 10
}

// The levy a commitment certificate commits to in tests of what the
// certificate keeps: 4,500 for 120 units
export const certificateLevy = {
  ...testEdp,
  calculationDate: commitmentLevy.calculationDate,
  provisionalAmount: 4500,
  inflationAdjustedAmount: 4725.5,
  originalBaseAmount: 4500,
  baseChargePerUnit: 37.5,
  originalBaseChargePerUnit: 37.5,
  calculatorVersion: 1,
  units: 120
}

// certificateLevy's amounts as the get quote endpoint returns them: NUMERIC
// columns arrive as strings
export const certificateLevyStoredAmounts = {
  amountExcludingVat: '4500.00',
  amountInflationAdjusted: '4725.50'
}

// A calculation of a quote that arrives after its commitment certificate, with
// other amounts for the same EDP and units
export const laterLevy = {
  ...certificateLevy,
  provisionalAmount: 5000,
  inflationAdjustedAmount: 5250,
  originalBaseAmount: 5000
}

// The template version a request sends in tests: not the default, so a test
// proves the version sent is the one kept
export const templateVersionSent = 2

export const commitmentUser = {
  defraId: 'defra-id-1383-individual',
  email: 'signed.in@housebuilder.com',
  firstName: 'Sam',
  lastName: 'Developer'
}

export const commitmentOrganisation = {
  defraId: 'defra-org-1383',
  name: 'Housebuilder Ltd',
  relationshipType: 'employee'
}

// The organisation as a later request to use gives it: renamed, with the user
// now its agent
export const renamedCommitmentOrganisation = {
  name: 'Renamed Ltd',
  relationshipType: 'agent'
}

export const commitmentRequestToUse = {
  developerFullName: 'Sam Developer',
  address: {
    addressLine1: '1 Test Street',
    addressLine2: '',
    townOrCity: 'Bristol',
    county: '',
    postcode: 'BS1 1AA'
  },
  amendment: { isAmendment: false },
  quote: { planningType: 'full-planning-permission' }
}

export const commitmentFullAddress = {
  addressLine1: '2 Test Road',
  addressLine2: 'Floor 3',
  townOrCity: 'Leeds',
  county: 'West Yorkshire',
  postcode: 'LS1 1AA'
}

export const commitmentOriginalNrlAmendment = {
  isAmendment: true,
  isOriginalNrl: true,
  originalNrlReference: 'NRL-000042'
}

// Ids of users rows that the database unit tests return from their mocked
// queries: the user being saved, and another user already holding a value
// under a different Defra ID
export const savedUserId = 'user-1'
export const otherUserId = 'other-user'
export const otherDefraId = 'someone-else'

// A well-formed reference that no quote has
export const unknownReference = 'NRL-999999'

// The reference and id of a quote that unit tests pass to code with a mocked
// database
export const testReference = 'NRL-000314'
export const testQuoteId = 7

// When unit tests with a mocked database stamp the quote's commitment
// certificate
export const testCertificateCreatedAt = new Date('2026-12-18T12:00:00.000Z')

// The certificate that unit tests with a mocked database get back for a quote
// with analytics and audit turned on
export const testCreatedCertificate = {
  userId: savedUserId,
  createdAt: testCertificateCreatedAt,
  disableAnalyticsAudit: false
}
