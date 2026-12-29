// Due times: `@friday`, `@16:00` or `@2h` as typed, kept in the file as `@2026-12-31 16:00`.
const TIME = String.raw`(?:[01]?\d|2[0-3])[:.][0-5]\d(?:\s?[ap]m)?|(?:1[0-2]|0?[1-9])\s?[ap]m`
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const DAY = String.raw`today|tomorrow|tmr|(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?|\d{4}-\d{2}-\d{2}|\d{1,3}[dw]`
const TYPED = new RegExp(String.raw`(^|\s)@(?:(\d{1,4})(m|min|h)|(${DAY})(?:\s+(?:at\s+)?(${TIME}))?|(${TIME}))(?=\s|$)`, 'gi')
/** A task due on a day without a time is due from this hour. */
const MORNING = 9

const two = (n: number): string => String(n).padStart(2, '0')
const dayOf = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
const clockOf = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}`
/** Counted on the calendar, so a clock change never shifts it. */
const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

function clock(text: string): string {
  const [, hours, minutes = '00', half] = /^(\d{1,2})(?:[:.](\d{2}))?\s?([ap]m)?$/i.exec(text) ?? []
  let h = Number(hours)
  if (half) h = (h % 12) + (half.toLowerCase() === 'pm' ? 12 : 0)
  return `${two(h)}:${minutes}`
}

/** When `due` (`2026-12-31` or `2026-12-31 16:00`) comes round, in ms; null when there is no such day. */
export function dueAt(due: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?: ([01]\d|2[0-3]):([0-5]\d))?$/.exec(due)
  if (!match) return null
  const [y, m, d, h, min] = match.slice(1).map((part) => (part === undefined ? undefined : Number(part)))
  const date = new Date(y!, m! - 1, d!, h ?? MORNING, min ?? 0)
  return dayOf(date) === due.slice(0, 10) ? date.getTime() : null
}

/** Turns what was typed into the form the file keeps; words such as `@alex` stay as they are. */
export function resolveDue(text: string, now: Date): string {
  return text.replace(TYPED, (all, before: string, amount?: string, unit?: string, day?: string, time?: string, alone?: string) => {
    if (amount) {
      const wait = Number(amount) * (unit!.toLowerCase() === 'h' ? 3_600_000 : 60_000)
      // Up to the next whole minute, so it is never early.
      const at = new Date(Math.ceil((now.getTime() + wait) / 60_000) * 60_000)
      return `${before}@${dayOf(at)} ${clockOf(at)}`
    }
    if (alone) {
      const at = clock(alone)
      const passed = at <= clockOf(now)
      return `${before}@${dayOf(addDays(now, passed ? 1 : 0))} ${at}`
    }
    const name = day!.toLowerCase()
    let date = name
    if (name === 'today') date = dayOf(now)
    else if (name === 'tomorrow' || name === 'tmr') date = dayOf(addDays(now, 1))
    else if (/^\d+[dw]$/.test(name)) date = dayOf(addDays(now, parseInt(name, 10) * (name.endsWith('w') ? 7 : 1)))
    else if (!/^\d/.test(name)) {
      // The next such day, never today.
      const ahead = (DAYS.findIndex((d) => d.startsWith(name.slice(0, 3))) - now.getDay() + 7) % 7 || 7
      date = dayOf(addDays(now, ahead))
    }
    const due = time ? `${date} ${clock(time)}` : date
    return dueAt(due) === null ? all : `${before}@${due}`
  })
}

/** `Today 16:00`, `Tomorrow`, `Fri`, `2 Jan`. */
export function dueLabel(due: string, now: Date): string {
  const at = dueAt(due)
  if (at === null) return due
  const date = new Date(at)
  const days = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000)
  const day =
    days === 0 ? 'Today'
    : days === 1 ? 'Tomorrow'
    : days === -1 ? 'Yesterday'
    : days > 1 && days < 7 ? date.toLocaleDateString('en-GB', { weekday: 'short' })
    : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
  return `${day}${due.slice(10)}`
}
