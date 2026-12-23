import { assessCapacity } from './assess-capacity.js'
import {
  capacityOutcome,
  heldUnits,
  coveredUnits,
  originalUnits,
  testEdpCapacity as edpCapacity
} from '../../test-utils/fixtures/capacity.js'

const {
  enough: ENOUGH_CAPACITY,
  notEnough: NOT_ENOUGH_CAPACITY,
  originalCovers: ORIGINAL_COVERS_UNITS
} = capacityOutcome

describe('assessCapacity', () => {
  it.each([
    ['equal to the remaining capacity', 780, ENOUGH_CAPACITY],
    ['fewer than the remaining capacity', 700, ENOUGH_CAPACITY],
    ['more than the remaining capacity', 781, NOT_ENOUGH_CAPACITY]
  ])(
    'should compare all the units with the remaining capacity when the units are %s',
    (_, housingUnits, expected) => {
      expect(
        assessCapacity({
          housingUnits,
          originalUnits: null,
          capacityHeld: heldUnits,
          edpCapacity
        })
      ).toBe(expected)
    }
  )

  it.each([
    [
      'the added units fit the remaining capacity',
      originalUnits + 200,
      ENOUGH_CAPACITY
    ],
    [
      'the added units equal the remaining capacity',
      originalUnits + 500,
      ENOUGH_CAPACITY
    ],
    [
      'the added units are more than the remaining capacity',
      originalUnits + 600,
      NOT_ENOUGH_CAPACITY
    ],
    [
      'the original covers more units',
      originalUnits - 200,
      ORIGINAL_COVERS_UNITS
    ],
    ['the original covers the same units', originalUnits, ORIGINAL_COVERS_UNITS]
  ])(
    'should compare only the added units for an amendment when %s',
    (_, housingUnits, expected) => {
      expect(
        assessCapacity({
          housingUnits,
          originalUnits,
          capacityHeld: edpCapacity - 500,
          edpCapacity
        })
      ).toBe(expected)
    }
  )

  it('should report the original covers the units even when no capacity remains', () => {
    expect(
      assessCapacity({
        housingUnits: coveredUnits,
        originalUnits,
        capacityHeld: edpCapacity,
        edpCapacity
      })
    ).toBe(ORIGINAL_COVERS_UNITS)
  })
})
