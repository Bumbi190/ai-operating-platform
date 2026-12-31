import {it,expect} from 'vitest'
import {laterFixtureLocalMinute} from './fixture-slot.test-utils'
import {resolveStockholmSchedule} from './time'

it.each([
 ['2026-12-30T22:17:00.000Z','2026-12-31T12:00','2026-12-31T11:00:00.000Z'],
 ['2026-12-31T22:59:00.000Z','2027-01-01T12:00','2027-01-01T11:00:00.000Z'],
 ['2026-10-24T21:59:00.000Z','2026-10-25T12:00','2026-10-25T11:00:00.000Z'],
 ['2027-03-27T22:59:00.000Z','2027-03-28T12:00','2027-03-28T10:00:00.000Z'],
 ['2026-12-30T23:01:00.000Z','2027-01-01T12:00','2027-01-01T11:00:00.000Z'],
])('derives a distinct future Stockholm fixture slot from %s',(original,localMinute,instant)=>{
 const slot=laterFixtureLocalMinute(original)
 expect(slot).toBe(localMinute)
 expect(resolveStockholmSchedule(slot)).toBe(instant)
 expect(Date.parse(instant)).toBeGreaterThan(Date.parse(original))
})
