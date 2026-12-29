import { assessCapacity } from './assess-capacity.js'
import {
  betweenOriginalAndAmendedUnits,
  capacityOutcome,
  heldUnits,
  coveredUnits,
  amendedUnits,
  originalUnits,
  remainingUnits,
  testEdpCapacity as edpCapacity,
  unheldUnits
} from '../../test-utils/fixtures/capacity.js'

const {
  enough: ENOUGH_CAPACITY,
  notEnough: NOT_ENOUGH_CAPACITY,
  originalCovers: ORIGINAL_COVERS_UNITS
} = capacityOutcome

describe('assessCapacity', () => {
  it.each([
    ['equal to the remaining capacity', unheldUnits, ENOUGH_CAPACITY],
    ['fewer than the remaining capacity', 700, ENOUGH_CAPACITY],
    ['more than the remaining capacity', unheldUnits + 1, NOT_ENOUGH_CAPACITY]
  ])(
    'should compare all the units with the remaining capacity when the units are %s',
    (_, housingUnits, expected) => {
      expect(
        assessCapacity({
          housingUnits,
          originalUnits: null,
          committedUnits: 0,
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
      originalUnits + remainingUnits,
      ENOUGH_CAPACITY
    ],
    [
      'the added units are more than the remaining capacity',
      originalUnits + remainingUnits + 1,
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
          committedUnits: originalUnits,
          capacityHeld: edpCapacity - remainingUnits,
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
        committedUnits: originalUnits,
        capacityHeld: edpCapacity,
        edpCapacity
      })
    ).toBe(ORIGINAL_COVERS_UNITS)
  })

  it.each([
    [
      'fit the remaining capacity',
      amendedUnits + remainingUnits,
      ENOUGH_CAPACITY
    ],
    [
      'are more than the remaining capacity',
      amendedUnits + remainingUnits + 1,
      NOT_ENOUGH_CAPACITY
    ]
  ])(
    'should compare only the units added to an earlier amendment when they %s',
    (_, housingUnits, expected) => {
      expect(
        assessCapacity({
          housingUnits,
          originalUnits,
          committedUnits: amendedUnits,
          capacityHeld: edpCapacity - remainingUnits,
          edpCapacity
        })
      ).toBe(expected)
    }
  )

  it.each([
    ['no capacity remains', edpCapacity],
    ['more is held than the EDP has', edpCapacity + remainingUnits]
  ])(
    'should need no capacity for more units than the original but fewer than an earlier amendment when %s',
    (_, capacityHeld) => {
      expect(
        assessCapacity({
          housingUnits: betweenOriginalAndAmendedUnits,
          originalUnits,
          committedUnits: amendedUnits,
          capacityHeld,
          edpCapacity
        })
      ).toBe(ENOUGH_CAPACITY)
    }
  )
})
