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
 * Whether the EDP has capacity left for a request to use. An amendment of a
 * committed original only needs capacity for the units it adds to those already
 * committed for the development, and needs none when the original certificate
 * already covers all its units.
 *
 * @param {QuoteAndOriginalUnits & { committedUnits: number, capacityHeld: number, edpCapacity: number }} params committedUnits is the most units on any certificate of the development, which can be more than the original's after an earlier amendment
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
  // An EDP whose capacity was lowered can hold more than it has
  const remainingCapacity = Math.max(edpCapacity - capacityHeld, 0)
  return unitsNeeded <= remainingCapacity
    ? CAPACITY_OUTCOMES.enoughCapacity
    : CAPACITY_OUTCOMES.notEnoughCapacity
}
