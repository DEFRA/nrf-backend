import { boundaryGeojson } from './boundaryGeojson.js'

export const validQuotePayload = {
  planningType: 'full-planning-permission',
  boundaryEntryType: 'draw',
  boundaryGeojson,
  housingUnits: 10,
  email: 'developer@housebuilder.com'
}

export const levyCalculationHistory = {
  calculationDate: '2026-09-14T10:30:15.000Z',
  originalBaseAmount: 26750,
  baseChargePerUnit: 2675,
  originalBaseChargePerUnit: 2675,
  units: 10
}

export const validEdpsPayload = {
  edps: [
    {
      edpId: 123,
      edpName: 'Norfolk Fens east',
      edpStartDate: '2026-01-01',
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
      levyGbp: {
        amountExcludingVat: 1000,
        amountInflationAdjusted: 1122,
        baseAmount: 1000,
        modelVersion: 1,
        ...levyCalculationHistory
      }
    }
  ]
}

// The impact assessor charges £0 under £50 but still sends the provisional amount
export const underMinimumLevyEdpsPayload = {
  edps: [
    {
      ...validEdpsPayload.edps[0],
      levyGbp: {
        ...validEdpsPayload.edps[0].levyGbp,
        amountExcludingVat: 0,
        amountInflationAdjusted: 0,
        baseAmount: 49.99
      }
    }
  ]
}

export const commitmentLevy = {
  calculationDate: '2026-11-17T12:00:00.000Z',
  provisionalAmount: 30000,
  inflationAdjustedAmount: 30000,
  originalBaseAmount: 30000,
  baseChargePerUnit: 3000,
  originalBaseChargePerUnit: 3000,
  calculatorVersion: 1,
  units: 10
}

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
