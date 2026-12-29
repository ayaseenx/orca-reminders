// The panel: draws the list the worker sends and passes on what is clicked or typed.
import { formatText, PRIORITIES, STATUSES, type Item, type Priority, type Status } from './list'
import { startNotes } from './notes'
import type { View } from './protocol'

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

const RANK: Record<Priority | 'none', number> = { high: 0, med: 1, low: 2, none: 3 }
const NAME: Record<Priority | 'none', string> = { high: 'High', med: 'Medium', low: 'Low', none: 'None' }
/** A click steps through these. */
const CYCLE: readonly (Priority | null)[] = [null, ...PRIORITIES]

function button(className: string, text: string, label: string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = className
  el.textContent = text
  el.title = label
  el.setAttribute('aria-label', label)
  el.addEventListener('click', onClick)
  return el
}

/** Sends a change, then draws the answer; false when it failed. */
async function send(request: Promise<View>): Promise<boolean> {
  try {
    draw(await request)
    error.hidden = true
    return true
  } catch (reason) {
    error.textContent = reason instanceof Error ? reason.message : 'That could not be saved.'
    error.hidden = false
    return false
  }
}
const refresh = (): Promise<boolean> => send(orca.plugin.request('list', undefined))

/** After a failed change the file may have moved on: shows it as it is now, and keeps the message. */
async function change(request: Promise<View>): Promise<boolean> {
  if (await send(request)) return true
  orca.plugin.request('list', undefined).then(draw, () => undefined)
  return false
}

function edit(item: Item, title: HTMLElement): void {
  const at = { line: item.line, raw: item.raw }
  const input = document.createElement('input')
  input.className = 'edit'
  const before = formatText({ text: item.text, priority: item.priority, hold: item.status === 'hold', deleted: false })
  input.value = before
  input.setAttribute('aria-label', 'Edit task')
  editing = true
  let closed = false
  const close = (save: boolean): void => {
    if (closed) return
    closed = true
    editing = false
    const text = input.value
    input.replaceWith(title)
    if (save && text.trim() && text !== before) void change(orca.plugin.request('edit', { ...at, text }))
    else if (view) draw(view)
  }
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return
    if (event.key === 'Enter') close(true)
    if (event.key === 'Escape') close(false)
  })
  input.addEventListener('blur', () => close(true))
  title.replaceWith(input)
  input.focus()
}

const CIRCLE = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><path d="m5.2 8.2 2 2 3.7-4.1"/></svg>'
const FLAG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 14V2.5h8L10 6l2 3.5H4"/></svg>'
const PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5v9M10.5 3.5v9"/></svg>'
const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.2v9.6L12.5 8z"/></svg>'
const RESTORE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6.5h6.5a3.25 3.25 0 0 1 0 6.5H6M5.75 3.75 3 6.5l2.75 2.75"/></svg>'
const CROSS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/></svg>'

function row(item: Item): HTMLLIElement {
  const at = { line: item.line, raw: item.raw }
  const li = document.createElement('li')
  const done = item.status === 'done'
  const held = item.status === 'hold'
  const deleted = item.status === 'deleted'
  li.className = `is-${item.status}`
  const setStatus = (status: Exclude<Status, 'deleted'>): void => void change(orca.plugin.request('status', { ...at, status }))
  const restore = button('icon restore', '', 'Restore', () => void change(orca.plugin.request('restore', at)))
  restore.innerHTML = RESTORE
  restore.setAttribute('aria-label', `Restore: ${item.text}`)
  const box = button('check', '', done ? 'Back to current' : 'Mark as done', () => setStatus(done ? 'current' : 'done'))
  box.innerHTML = CIRCLE
  box.setAttribute('role', 'checkbox')
  box.setAttribute('aria-checked', String(done))
  box.setAttribute('aria-label', item.text)
  const title = button('title', item.text, 'Click to edit', () => edit(item, title))
  title.setAttribute('aria-label', `Edit: ${item.text}`)
  const fixed = document.createElement('span')
  fixed.className = 'title'
  fixed.textContent = item.text
  const remove = button('icon remove', '', deleted ? 'Delete for good' : 'Delete', () => void change(orca.plugin.request(deleted ? 'erase' : 'remove', at)))
  remove.innerHTML = CROSS
  remove.setAttribute('aria-label', `Delete: ${item.text}`)
  const next = CYCLE[(CYCLE.indexOf(item.priority) + 1) % CYCLE.length]
  const priority = button(
    item.priority ? `pill is-${item.priority}` : 'icon flag',
    item.priority ? NAME[item.priority] : '',
    item.priority ? `Priority: ${NAME[item.priority]}. Click for ${NAME[next ?? 'none']}` : 'Set a priority',
    () => void change(orca.plugin.request('priority', { ...at, priority: next }))
  )
  if (!item.priority) priority.innerHTML = FLAG
  if (deleted) priority.disabled = true
  const hold = button('icon', '', held ? 'Back to current' : 'Put on hold', () => setStatus(held ? 'current' : 'hold'))
  hold.innerHTML = held ? PLAY : PAUSE
  // The buttons float over the end of the row on hover, so the text gets the full width the rest of the time.
  const tail = document.createElement('div')
  tail.className = 'tail'
  const tools = document.createElement('div')
  tools.className = 'tools'
  tools.append(...(done || deleted ? [] : [hold]), remove, ...(item.priority || deleted ? [] : [priority]))
  tail.append(tools, ...(item.priority ? [priority] : []))
  li.append(deleted ? restore : box, deleted ? fixed : title, tail)
  return li
}

const EMPTY: Record<Status, string> = { current: 'Nothing to do.', hold: 'Nothing on hold.', done: 'Nothing done yet.', deleted: 'Nothing deleted.' }

function draw(next: View): void {
  view = next
  const key = JSON.stringify([tab, next])
  if (editing || key === shown) return
  shown = key
  // Highest priority first; the file's order within each.
  const items = next.items.filter((i) => i.status === tab).sort((a, b) => RANK[a.priority ?? 'none'] - RANK[b.priority ?? 'none'])
  find('tasks').replaceChildren(...items.map(row))
  for (const el of document.querySelectorAll<HTMLElement>('#tabs [data-status]')) {
    el.setAttribute('aria-selected', String(el.dataset.status === tab))
    const count = next.items.filter((i) => i.status === el.dataset.status).length
    const span = el.querySelector('span')
    if (span) span.textContent = count ? String(count) : ''
  }
  find('empty').hidden = items.length > 0
  find('empty').textContent = EMPTY[tab]
  find('clear-row').hidden = (tab !== 'done' && tab !== 'deleted') || items.length === 0
  find('clear').textContent = tab === 'deleted' ? 'Delete all for good' : 'Clear all'
  find('undo').hidden = next.undo === null
  find('undo-label').textContent = next.undo ?? ''
}
function show(status: Status): void {
  tab = status
  if (view) draw(view)
}
for (const status of STATUSES) document.querySelector(`#tabs [data-status=${status}]`)?.addEventListener('click', () => show(status))

add.addEventListener('keydown', async (event) => {
  if (event.key !== 'Enter' || event.isComposing || !add.value.trim()) return
  const text = add.value
  // Added from On Hold, a task starts there; otherwise it is current.
  const held = tab === 'hold'
  if (!(await change(orca.plugin.request('add', { text: held ? `${text} !hold` : text })))) return
  // Cleared only once it is saved, and only if nothing else was typed meanwhile.
  if (add.value === text) add.value = ''
  if (!held) show('current')
})
find('clear').addEventListener('click', () => void change(orca.plugin.request(tab === 'deleted' ? 'emptyDeleted' : 'clearDone', undefined)))
find('undo-button').addEventListener('click', () => void change(orca.plugin.request('undo', undefined)))

const notes = startNotes()

// Settings: the gear swaps the list for them and back.
const files = { tasks: find<HTMLInputElement>('tasks-file'), notes: find<HTMLInputElement>('notes-file') }
const fail = (reason: unknown): void => {
  error.textContent = reason instanceof Error ? reason.message : 'That could not be saved.'
  error.hidden = false
}
async function showSettings(open: boolean): Promise<void> {
  error.hidden = true
  if (open) {
    try {
      const now = await orca.plugin.request('files', undefined)
      for (const kind of ['tasks', 'notes'] as const) {
        files[kind].value = now[kind].typed
        files[kind].placeholder = now[kind].fallback
      }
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
    // What is typed belongs to the old notes file, so it is saved there first.
    if (!(await notes.save())) throw new Error('Your notes are not saved yet, so the files were not changed.')
    await orca.plugin.request('setFiles', { tasks: files.tasks.value, notes: files.notes.value })
    await showSettings(false)
    await Promise.all([refresh(), notes.refresh()])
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
