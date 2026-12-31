// The capacity the stubbed impact assessor EDP lookup returns by default
export const testEdpCapacity = 15780

/**
 * An EDP in an impact assessor response.
 * @typedef {object} EdpResponse
 * @property {number} id
 * @property {string} name
 * @property {string} startDate
 * @property {number} [capacity]
 */

/**
 * An EDP as the impact assessor's GET /edps/{edp_id} returns it.
 * @param {{ edpId: string | number, capacity?: number }} params left out, the capacity tests an answer without one
 * @returns {EdpResponse}
 */
export const edpResponse = ({ edpId, capacity }) => ({
  id: Number(edpId),
  name: 'Test EDP',
  startDate: '2026-01-01',
  capacity
})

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

// Units left in an EDP that has room for the first amendment's added units but
// not for all of its units
export const remainingUnits = 500

// More units than the original, but fewer than its first amendment
export const betweenOriginalAndAmendedUnits = 1100

// The EDP a test uses when it does not matter which
export const testEdpId = 1

// The units of a new quote that an original certificate for originalUnits covers
export const coveredUnits = 800

export const capacityOutcome = {
  enough: 'enough_capacity',
  notEnough: 'not_enough_capacity',
  originalCovers: 'original_covers_units'
}
