// The panel: draws the list the worker sends and passes on what is clicked or typed.
import { dueAt, dueLabel } from './due'
import { formatText, linesOf, PRIORITIES, STATUSES, type Item, type Priority, type Status } from './list'
import { startNotes } from './notes'
import type { Switches, View } from './protocol'

const find = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id)
  if (!found) throw new Error(`Missing #${id}`)
  return found as T
}
const add = find<HTMLInputElement>('add')
const error = find('error')

let shown = ''
let view: View | null = null
/** True while a task's text is being edited; redraws wait for it. */
let editing = false
let tab: Status = 'current'
/** How long Undo stays on screen. */
const UNDO_MS = 15_000
let undoTimer: ReturnType<typeof setTimeout> | undefined
let undoOffer = ''

const RANK: Record<Priority | 'none', number> = { high: 0, med: 1, low: 2, none: 3 }
const NAME: Record<Priority | 'none', string> = { high: 'High', med: 'Medium', low: 'Low', none: 'None' }
/** A click steps through these. */
const CYCLE: readonly (Priority | null)[] = [null, ...PRIORITIES]

function button(className: string, text: string, label: string, onClick: (event: MouseEvent) => void): HTMLButtonElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = className
  el.textContent = text
  el.title = label
  el.setAttribute('aria-label', label)
  el.addEventListener('click', onClick)
  return el
}

/** True while the message on screen came from looking at the file, so the next look that works may take it away. */
let lookFailed = false
function fail(reason: unknown): void {
  error.textContent = reason instanceof Error ? reason.message : 'That could not be saved.'
  error.hidden = false
  lookFailed = false
}
/** Sends a change, then draws the answer; false when it failed. */
async function send(request: Promise<View>): Promise<boolean> {
  try {
    draw(await request)
    error.hidden = true
    return true
  } catch (reason) {
    fail(reason)
    return false
  }
}
/** Looks at the file again. A message about something the user did stays. */
async function refresh(): Promise<void> {
  try {
    draw(await orca.plugin.request('list', undefined))
    if (lookFailed) error.hidden = true
  } catch (reason) {
    if (!error.hidden && !lookFailed) return
    fail(reason)
    lookFailed = true
  }
}

/** After a failed change the file may have moved on: shows it as it is now, and keeps the message. */
async function change(request: Promise<View>): Promise<boolean> {
  if (await send(request)) return true
  void refresh()
  return false
}

function edit(item: Item, title: HTMLElement): void {
  const at = { line: item.line, raw: item.raw }
  const input = document.createElement('input')
  input.className = 'edit'
  const before = formatText({ text: item.text, priority: item.priority, due: item.due, hold: item.status === 'hold', deleted: false })
  input.value = before
  input.setAttribute('aria-label', 'Edit task')
  editing = true
  let closed = false
  const close = async (save: boolean): Promise<void> => {
    if (closed) return
    closed = true
    const text = input.value
    if (save && text.trim() && text !== before) {
      try {
        view = await orca.plugin.request('edit', { ...at, text })
        error.hidden = true
      } catch (reason) {
        // What was typed stays, to try again or copy; Escape gives it up.
        fail(reason)
        closed = false
        return
      }
    }
    editing = false
    input.replaceWith(title)
    if (view) draw(view)
  }
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return
    if (event.key === 'Enter') void close(true)
    if (event.key === 'Escape') void close(false)
  })
  input.addEventListener('blur', () => void close(true))
  title.replaceWith(input)
  input.focus()
}

const CIRCLE = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><path d="m5.2 8.2 2 2 3.7-4.1"/></svg>'
const FLAG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 14V2.5h8L10 6l2 3.5H4"/></svg>'
const PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5v9M10.5 3.5v9"/></svg>'
const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.2v9.6L12.5 8z"/></svg>'
const RESTORE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6.5h6.5a3.25 3.25 0 0 1 0 6.5H6M5.75 3.75 3 6.5l2.75 2.75"/></svg>'
const LINK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 3H13v3.5M13 3 7.5 8.5M11.5 9.5V13H3V4.5h3.5"/></svg>'
const CROSS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/></svg>'

function row(item: Item): HTMLLIElement {
  const at = { line: item.line, raw: item.raw }
  const li = document.createElement('li')
  const done = item.status === 'done'
  const held = item.status === 'hold'
  const deleted = item.status === 'deleted'
  li.className = `is-${item.status}`
  // One change at a time per row. The second click of a double click is ignored: by then another task may be under the pointer.
  let busy = false
  const act = (event: MouseEvent, request: () => Promise<View>): void => {
    if (busy || event.detail > 1) return
    busy = true
    void change(request()).finally(() => (busy = false))
  }
  const setStatus = (event: MouseEvent, status: Exclude<Status, 'deleted'>): void => act(event, () => orca.plugin.request('status', { ...at, status }))
  const restore = button('icon restore', '', 'Restore', (event) => act(event, () => orca.plugin.request('restore', at)))
  restore.innerHTML = RESTORE
  restore.setAttribute('aria-label', `Restore: ${item.text}`)
  const box = button('check', '', done ? 'Back to current' : 'Mark as done', (event) => setStatus(event, done ? 'current' : 'done'))
  box.innerHTML = CIRCLE
  box.setAttribute('role', 'checkbox')
  box.setAttribute('aria-checked', String(done))
  box.setAttribute('aria-label', item.text)
  const title = button('title', item.text, 'Click to edit', () => edit(item, title))
  title.setAttribute('aria-label', `Edit: ${item.text}`)
  const fixed = document.createElement('span')
  fixed.className = 'title'
  fixed.textContent = item.text
  const remove = button('icon remove', '', deleted ? 'Delete for good' : 'Delete', (event) => act(event, () => orca.plugin.request(deleted ? 'erase' : 'remove', at)))
  remove.innerHTML = CROSS
  remove.setAttribute('aria-label', `Delete: ${item.text}`)
  const next = CYCLE[(CYCLE.indexOf(item.priority) + 1) % CYCLE.length]
  const priority = button(
    item.priority ? `pill is-${item.priority}` : 'icon flag',
    item.priority ? NAME[item.priority] : '',
    item.priority ? `Priority: ${NAME[item.priority]}. Click for ${NAME[next ?? 'none']}` : 'Set a priority',
    (event) => act(event, () => orca.plugin.request('priority', { ...at, priority: next }))
  )
  if (!item.priority) priority.innerHTML = FLAG
  if (deleted) priority.disabled = true
  const hold = button('icon', '', held ? 'Back to current' : 'Put on hold', (event) => setStatus(event, held ? 'current' : 'hold'))
  hold.innerHTML = held ? PLAY : PAUSE
  const url = /https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]}]/i.exec(item.text)?.[0]
  const link = button('icon', '', 'Open link', () => void orca.shell?.openExternal(url ?? '').catch(fail))
  link.innerHTML = LINK
  for (const [key, el] of Object.entries({ check: box, restore, title, link, hold, remove, priority })) el.dataset.key = key
  // The buttons float over the end of the row on hover, so the text gets the full width the rest of the time.
  const tail = document.createElement('div')
  tail.className = 'tail'
  const tools = document.createElement('div')
  tools.className = 'tools'
  tools.append(...(url && orca.shell ? [link] : []), ...(done || deleted ? [] : [hold]), remove, ...(item.priority || deleted ? [] : [priority]))
  tail.append(tools, ...(item.priority ? [priority] : []))
  const body = document.createElement('div')
  body.className = 'body'
  body.append(deleted ? fixed : title)
  if (item.due) {
    const when = document.createElement('div')
    when.className = isDue(item) ? 'due is-due' : 'due'
    when.append(dueLabel(item.due, new Date()))
    if (isDue(item)) for (const [label, to] of [['+1h', '1h'], ['Tomorrow', 'tomorrow']]) when.append(button('snooze', label, `Remind me again: ${label}`, (event) => act(event, () => orca.plugin.request('snooze', { ...at, when: to }))))
    body.append(when)
  }
  li.append(deleted ? restore : box, body, tail)
  return li
}

/** A current task whose time has come. */
const isDue = (item: Item): boolean => item.status === 'current' && item.due !== null && (dueAt(item.due) ?? Infinity) <= Date.now()

const EMPTY: Record<Status, string> = { current: 'Nothing to do.', hold: 'Nothing on hold.', done: 'Nothing done yet.', deleted: 'Nothing deleted.' }

function draw(next: View): void {
  view = next
  const now = new Date()
  // What is due and what is Today change with the clock, not only with the file.
  const key = JSON.stringify([tab, next, next.items.map((i) => (i.due ? [isDue(i), dueLabel(i.due, now)] : 0))])
  if (editing || key === shown) return
  shown = key
  // Due tasks first, then by priority, then the soonest; the file's order within each.
  const time = (i: Item): number => (i.due ? (dueAt(i.due) ?? Infinity) : Infinity)
  const items = next.items
    .filter((i) => i.status === tab)
    .sort((a, b) => Number(isDue(b)) - Number(isDue(a)) || RANK[a.priority ?? 'none'] - RANK[b.priority ?? 'none'] || (time(a) === time(b) ? 0 : time(a) - time(b)))
  // Someone working by keyboard stays on the same spot in the list.
  const focused = document.activeElement as HTMLElement | null
  const from = focused?.matches(':focus-visible') ? focused.closest('#tasks li') : null
  const index = from ? [...find('tasks').children].indexOf(from) : -1
  const control = focused?.dataset.key
  find('tasks').replaceChildren(...items.map(row))
  if (from) focusRow(Math.min(index, items.length - 1), control)
  for (const el of document.querySelectorAll<HTMLElement>('#tabs [data-status]')) {
    el.setAttribute('aria-selected', String(el.dataset.status === tab))
    const count = next.items.filter((i) => i.status === el.dataset.status).length
    const span = el.querySelector('span')
    if (span) span.textContent = count ? String(count) : ''
  }
  find('empty').hidden = items.length > 0
  find('empty').textContent = tab === 'current' && !next.exists ? `Nothing here yet. Your first task creates ${next.path.split(/[\\/]/).pop()}.` : EMPTY[tab]
  find('clear-row').hidden = (tab !== 'done' && tab !== 'deleted') || items.length === 0
  find('clear').textContent = tab === 'deleted' ? 'Delete all for good' : 'Clear all'
  // Offered for a while after the change it undoes, not again on every redraw.
  const offer = next.undo === null ? '' : JSON.stringify([next.undo, next.items])
  if (offer === undoOffer) return
  undoOffer = offer
  find('undo').hidden = offer === ''
  find('undo-label').textContent = next.undo ?? ''
  clearTimeout(undoTimer)
  if (offer) undoTimer = setTimeout(() => (find('undo').hidden = true), UNDO_MS)
}
/** Focuses `control` in a row, or the row's first button; the add box when the list is empty. */
function focusRow(index: number, control?: string): void {
  const li = find('tasks').children[index]
  const target = li?.querySelector<HTMLElement>(`[data-key='${control}']`) ?? li?.querySelector<HTMLElement>('button')
  ;(target ?? add).focus()
}
find('tasks').addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement
  const li = target.closest('li')
  if (!li || target instanceof HTMLInputElement) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const rows = [...find('tasks').children]
    const to = rows.indexOf(li) + (event.key === 'ArrowDown' ? 1 : -1)
    if (rows[to]) focusRow(to, target.dataset.key)
  }
  // The Mac's delete key is Backspace.
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    li.querySelector<HTMLElement>('.remove')?.click()
  }
})
function show(status: Status): void {
  tab = status
  if (view) draw(view)
}
for (const status of STATUSES) document.querySelector(`#tabs [data-status=${status}]`)?.addEventListener('click', () => show(status))

let adding = false
/** Adds `texts`, all or none. Added from On Hold, a task starts there; otherwise it is current. */
async function addAll(texts: string[]): Promise<boolean> {
  if (adding || !texts.length) return false
  adding = true
  const held = tab === 'hold'
  const added = await change(orca.plugin.request('add', { texts: held ? texts.map((text) => `${text} !hold`) : texts }))
  adding = false
  if (!added) return false
  if (!find('settings').hidden) void showSettings(false)
  if (!held) show('current')
  return true
}
add.addEventListener('keydown', async (event) => {
  if (event.key !== 'Enter' || event.isComposing || !add.value.trim()) return
  const text = add.value
  // Cleared only once it is saved, and only if nothing else was typed meanwhile.
  if ((await addAll([text])) && add.value === text) add.value = ''
})
// Several lines pasted become a task each.
add.addEventListener('paste', (event) => {
  const lines = linesOf(event.clipboardData?.getData('text/plain') ?? '')
  if (lines.length < 2) return
  event.preventDefault()
  void addAll(lines)
})
find('clear').addEventListener('click', () => void change(orca.plugin.request(tab === 'deleted' ? 'emptyDeleted' : 'clearDone', undefined)))
find('undo-button').addEventListener('click', () => void change(orca.plugin.request('undo', undefined)))

const notes = startNotes()

// Settings: the gear swaps the list for them and back.
const files = { tasks: find<HTMLInputElement>('tasks-file'), notes: find<HTMLInputElement>('notes-file') }
const switches: Record<keyof Switches, HTMLInputElement> = { notify: find<HTMLInputElement>('notify'), statusBar: find<HTMLInputElement>('status-bar') }
async function showSettings(open: boolean): Promise<void> {
  error.hidden = true
  if (open) {
    try {
      const now = await orca.plugin.request('settings', undefined)
      for (const kind of ['tasks', 'notes'] as const) {
        files[kind].value = now[kind].typed
        files[kind].placeholder = now[kind].fallback
      }
      switches.notify.checked = now.notify
      switches.statusBar.checked = now.statusBar
    } catch (reason) {
      return fail(reason)
    }
  }
  find('list').hidden = open
  find('settings').hidden = !open
  find('gear').setAttribute('aria-expanded', String(open))
  if (open) files.tasks.focus()
}
find('gear').addEventListener('click', () => void showSettings(find('settings').hidden !== false))
find('cancel').addEventListener('click', () => void showSettings(false))
find('settings').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') void showSettings(false)
})
find('settings').addEventListener('submit', async (event) => {
  event.preventDefault()
  try {
    // What is typed belongs to the old notes file. If that cannot be reached, it stays on screen and the new file asks which to keep.
    await notes.save()
    await orca.plugin.request('saveSettings', { tasks: files.tasks.value, notes: files.notes.value, notify: switches.notify.checked, statusBar: switches.statusBar.checked })
    await showSettings(false)
    await Promise.all([refresh(), notes.refresh()])
    await notes.save()
  } catch (reason) {
    fail(reason)
  }
})

const lookAgain = (): void => {
  void refresh()
  void notes.refresh()
}
orca.plugin.on('changed', lookAgain)
window.addEventListener('focus', lookAgain)
lookAgain()
