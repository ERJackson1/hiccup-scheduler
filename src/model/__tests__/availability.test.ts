import { describe, expect, it } from 'vitest'
import { hoursToSlots, openSlots, slotKey, slotsToHours } from '../availability'
import { regularHours } from '../defaults'

describe('painted availability', () => {
  it('offers one slot per open hour', () => {
    const slots = openSlots(regularHours())
    expect(slots.mon).toHaveLength(12)
    expect(slots.fri).toHaveLength(10)
    expect(slots.sat).toEqual([])
  })

  it('merges painted neighbours into ranges and keeps the dinner break separate', () => {
    const painted = new Set([slotKey('mon', 900), slotKey('mon', 960), slotKey('mon', 1140), slotKey('tue', 420)])
    const hours = slotsToHours(painted, regularHours())
    expect(hours.mon).toEqual([
      { start: 900, end: 1020 },
      { start: 1140, end: 1200 },
    ])
    expect(hours.tue).toEqual([{ start: 420, end: 480 }])
    expect(hours.wed).toEqual([])
  })

  it('ignores painted slots outside open hours', () => {
    const hours = slotsToHours(new Set([slotKey('sat', 600), slotKey('fri', 1140)]), regularHours())
    expect(hours.sat).toEqual([])
    expect(hours.fri).toEqual([])
  })

  it('turns saved availability back into the same painted slots', () => {
    const painted = new Set([slotKey('mon', 420), slotKey('mon', 480), slotKey('thu', 1200)])
    expect(hoursToSlots(slotsToHours(painted, regularHours()), regularHours())).toEqual(painted)
  })
})
