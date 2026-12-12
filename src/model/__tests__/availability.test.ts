import { describe, expect, it } from 'vitest'
import { plainHours } from './fixtures'
import { classShiftTimes, regularHours } from '../defaults'
import { hoursToSlots, openSlots, slotKey, slotsToHours } from '../availability'

describe('painted availability', () => {
  it('offers one slot per shift, with the 7 to 9 AM opening as one slot', () => {
    const slots = openSlots(plainHours())
    expect(slots.mon).toEqual([420, 540, 600, 660, 720, 780, 840, 900, 960, 1140, 1200])
    expect(slots.fri).toHaveLength(9)
    expect(slots.sat).toEqual([])
  })

  it('merges painted neighbours into ranges and keeps the dinner break separate', () => {
    const painted = new Set([slotKey('mon', 900), slotKey('mon', 960), slotKey('mon', 1140), slotKey('tue', 420)])
    const hours = slotsToHours(painted, plainHours())
    expect(hours.mon).toEqual([
      { start: 900, end: 1020 },
      { start: 1140, end: 1200 },
    ])
    expect(hours.tue).toEqual([{ start: 420, end: 540 }])
    expect(hours.wed).toEqual([])
  })

  it('ignores painted slots outside open hours', () => {
    const hours = slotsToHours(new Set([slotKey('sat', 600), slotKey('fri', 1140)]), plainHours())
    expect(hours.sat).toEqual([])
    expect(hours.fri).toEqual([])
  })

  it('turns saved availability back into the same painted slots', () => {
    const painted = new Set([slotKey('mon', 420), slotKey('mon', 540), slotKey('thu', 1200)])
    expect(hoursToSlots(slotsToHours(painted, plainHours()), plainHours())).toEqual(painted)
  })

  it('uses the shift times as slots when there are any', () => {
    const hours = { ...regularHours(), mon: [{ start: 420, end: 585 }, { start: 650, end: 1020 }, { start: 1125, end: 1260 }] }
    const slots = openSlots(hours, classShiftTimes())
    expect(slots.mon.map((m) => m / 60)).toEqual([7, 8 + 50 / 60, 10 + 50 / 60, 11 + 50 / 60, 12 + 50 / 60, 13 + 50 / 60, 14 + 50 / 60, 15 + 50 / 60, 18.75, 19 + 50 / 60])
    const painted = new Set([slotKey('mon', 420), slotKey('mon', 530)])
    expect(slotsToHours(painted, hours, classShiftTimes()).mon).toEqual([{ start: 420, end: 585 }])
  })
})
