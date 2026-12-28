// The capacity the stubbed impact assessor EDP lookup returns by default
export const testEdpCapacity = 15780

// More than the certificates every test commits in a shared EDP can use up
export const ampleEdpCapacity = 1_000_000_000

// The units of an original commitment certificate, and of its amendment
export const originalUnits = 1000
export const amendedUnits = 1200

// The units of a second amendment of the same development
export const secondAmendedUnits = 1300

// The answers that make a quote an amendment whose original relied on the levy
export const levyAmendment = { isAmendment: true, isOriginalNrl: true }

// The units already held in an EDP, and those that leaves of the test capacity
export const heldUnits = 15000
export const unheldUnits = 780

// The units of a new quote that an original certificate for originalUnits covers
export const coveredUnits = 800

export const capacityOutcome = {
  enough: 'enough_capacity',
  notEnough: 'not_enough_capacity',
  originalCovers: 'original_covers_units'
}
