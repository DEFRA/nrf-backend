import { CAPACITY_OUTCOMES } from '@defra/nrf-library'

/**
 * @typedef {typeof CAPACITY_OUTCOMES[keyof typeof CAPACITY_OUTCOMES]} CapacityOutcome
 */

/**
 * Whether the EDP has capacity left for a request to use. An amendment of a
 * committed original only needs capacity for the units it adds, and needs none
 * when the original certificate already covers all its units.
 *
 * @param {object} params
 * @param {number} params.housingUnits the units on the quote
 * @param {number | null} params.originalUnits the original certificate's units, or null when the request is not an amendment of one
 * @param {number} params.capacityHeld
 * @param {number} params.edpCapacity
 * @returns {CapacityOutcome}
 */
export const assessCapacity = ({
  housingUnits,
  originalUnits,
  capacityHeld,
  edpCapacity
}) => {
  if (originalUnits !== null && housingUnits <= originalUnits) {
    return CAPACITY_OUTCOMES.originalCoversUnits
  }
  const unitsNeeded = housingUnits - (originalUnits ?? 0)
  return unitsNeeded <= edpCapacity - capacityHeld
    ? CAPACITY_OUTCOMES.enoughCapacity
    : CAPACITY_OUTCOMES.notEnoughCapacity
}
