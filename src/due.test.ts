import { assert, test } from 'orca/testing'
import { dueAt, dueLabel, resolveDue } from './due'

// A Wednesday.
const now = new Date(2026, 11, 30, 14, 5, 20)
const due = (typed: string): string => resolveDue(typed, now)

test('days, clocks and waits', () => {
  for (const [typed, kept] of [
    ['@today', '@2026-12-30'], ['@tomorrow 10:30', '@2026-12-31 10:30'], ['@tmr at 7pm', '@2026-12-31 19:00'],
    ['@wed', '@2027-01-06'], ['@Thursday', '@2026-12-31'], ['@tues 9.15am', '@2027-01-05 09:15'],
    ['@2d', '@2027-01-01'], ['@1w', '@2027-01-06'], ['@16:00', '@2026-12-30 16:00'], ['@2pm', '@2026-12-31 14:00'], ['@12am', '@2026-12-31 00:00'],
    ['@45m', '@2026-12-30 14:51'], ['@10h', '@2026-12-31 00:06'], ['@2027-02-03 08:00', '@2027-02-03 08:00']
  ]) assert.equal(due(typed), kept, typed)
})
test('anything else is left as typed', () => {
  for (const text of ['ask @alex', 'me@today.com', '@2026-02-31', '@monkey', '@25:00', 'at @ 5', '@friday10']) assert.equal(due(text), text)
  assert.equal(due('@friday 10 eggs'), '@2027-01-01 10 eggs')
})
test('a day alone is due in the morning; labels read naturally', () => {
  assert.equal(dueAt('2026-12-31'), new Date(2026, 11, 31, 9).getTime())
  assert.equal(dueAt('2026-13-01'), null)
  assert.deepEqual(['2026-12-30 16:00', '2026-12-31', '2026-12-29', '2027-01-02', '2027-02-03 08:00', '2026-11-05'].map((d) => dueLabel(d, now)), ['Today 16:00', 'Tomorrow', 'Yesterday', 'Sat', '3 Feb 2027 08:00', '5 Nov'])
})
