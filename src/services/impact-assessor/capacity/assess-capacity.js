import { CAPACITY_OUTCOMES } from '@defra/nrf-library'

/**
 * @typedef {typeof CAPACITY_OUTCOMES[keyof typeof CAPACITY_OUTCOMES]} CapacityOutcome
 */

/**
 * The housing units of a quote and of the original commitment certificate it
 * amends.
 * @typedef {object} QuoteAndOriginalUnits
 * @property {number} housingUnits the units on the quote
 * @property {number | null} originalUnits the original certificate's units, or null when the request is not an amendment of one
 */

/**
 * Whether an original commitment certificate covers all of a quote's housing
 * units: it is for at least as many. A quote that is not an amendment of a
 * committed original is never covered.
 *
 * @param {QuoteAndOriginalUnits} params
 * @returns {boolean}
 */
export const originalCoversUnits = ({ housingUnits, originalUnits }) =>
  originalUnits !== null && housingUnits <= originalUnits

/**
 * The units asked for, and the capacity the EDP has and holds.
 * @typedef {object} CapacityInputs
 * @property {number} housingUnits
 * @property {number} capacityHeld
 * @property {number} edpCapacity
 */

/**
 * Whether the EDP has capacity left for a request to use. An amendment of a
 * committed original only needs capacity for the units it adds to those already
 * committed for the development, and needs none when the original certificate
 * already covers all its units.
 *
 * @param {CapacityInputs & import('../../db/quotes/get-amended-development-units.js').AmendedDevelopmentUnits} params committedUnits can be more than originalUnits after an earlier amendment
 * @returns {CapacityOutcome}
 */
export const assessCapacity = ({
  housingUnits,
  originalUnits,
  committedUnits,
  capacityHeld,
  edpCapacity
}) => {
  if (originalCoversUnits({ housingUnits, originalUnits })) {
    return CAPACITY_OUTCOMES.originalCoversUnits
  }
  const unitsNeeded = housingUnits - committedUnits
  const remainingCapacity = edpCapacity - capacityHeld
  return unitsNeeded <= remainingCapacity
    ? CAPACITY_OUTCOMES.enoughCapacity
    : CAPACITY_OUTCOMES.notEnoughCapacity
}
