// Owns the task and notes files: every change reads the file, edits it and writes it back, one at a time. Also says when a task is due.
import type { OrcaWorkerApi } from 'orca/worker'
import { watch, type FSWatcher } from 'node:fs'
import { dueAt, dueLabel } from './due'
import { fileFrom, fold, folderOf, nameOf, readText, realPath, writeText, type Kind } from './files'
import { addTasks, clearDone, editTask, emptyDeleted, eraseTask, parseList, removeTask, restoreTask, setPriority, setStatus, snooze, type Item } from './list'
import { applySplice, digest, MAX_NOTES } from './text'
import type { View } from './protocol'

const SETTING: Record<Kind, string> = { tasks: 'file', notes: 'notes' }
/** Storage key: every task due up to this time has been announced. */
const CHECKED = 'checkedAt'
/** The longest wait between checks: short enough after a computer sleeps, or for files Orca cannot watch. */
const LOOK_MS = 60_000
/** How often the last check is stored, so a restart goes on from about there. */
const STORE_MS = 5 * 60_000

let stop = async (): Promise<void> => undefined

export default function activate(orca: OrcaWorkerApi): void {
  let undo: { path: string; before: string; after: string; label: string } | null = null
  const watched = new Map<Kind, { path: string; watcher: FSWatcher }>()
  let changedTimer: ReturnType<typeof setTimeout> | undefined
  let lookTimer: ReturnType<typeof setTimeout> | undefined
  let queue: Promise<unknown> = Promise.resolve()
  let stopped = false
  let checked: number | null = null
  let storedAt = 0
  let day = ''
  let status = ''

  stop = async () => {
    stopped = true
    clearTimeout(changedTimer)
    clearTimeout(lookTimer)
    for (const { watcher } of watched.values()) watcher.close()
    watched.clear()
    // A save under way is finished first.
    await queue
  }

  /** Looks again when a file changes on disk. Where that cannot be watched, LOOK_MS and the panel's focus still catch it. */
  function follow(kind: Kind, path: string): void {
    const old = watched.get(kind)
    if (stopped || old?.path === path) return
    old?.watcher.close()
    watched.delete(kind)
    try {
      const watcher = watch(folderOf(path), (_event, file) => {
        if (file !== null && fold(file) !== fold(nameOf(path))) return
        clearTimeout(changedTimer)
        changedTimer = setTimeout(() => {
          orca.panels.post('changed', null)
          void look()
        }, 150)
      })
      watcher.on('error', () => {
        watcher.close()
        if (watched.get(kind)?.watcher === watcher) watched.delete(kind)
      })
      watched.set(kind, { path, watcher })
    } catch {
      // No folder yet: it is followed once something is saved there.
    }
  }

  const pathOf = async (kind: Kind): Promise<string> => fileFrom(await orca.settings.get(SETTING[kind]), kind)
  const isOn = async (key: string): Promise<boolean> => (await orca.settings.get(key)) !== false

  /** Runs `job` once the requests before it are finished. */
  function inTurn<T>(job: () => Promise<T>): Promise<T> {
    const result = queue.then(job)
    queue = result.catch(() => undefined)
    return result
  }

  // Due tasks.

  async function showStatus(items: readonly Item[], due: number): Promise<void> {
    const current = items.filter((i) => i.status === 'current').length
    const next = {
      id: 'count',
      text: due ? `${due} due` : String(current),
      tone: due ? ('warning' as const) : ('neutral' as const),
      tooltip: `Reminders: ${current} current${due ? `, ${due} due` : ''}`,
      visible: current > 0 && (await isOn('statusBar'))
    }
    const key = JSON.stringify(next)
    if (key === status || !orca.host.has('statusBar.update')) return
    await orca.host.call('statusBar.update', next)
    status = key
  }

  /** Announces what came due since the last check, also while Orca was closed. */
  async function remind(items: readonly Item[]): Promise<void> {
    const now = Date.now()
    const today = new Date(now).toDateString()
    if (checked === null) {
      const stored = await orca.storage.get(CHECKED)
      checked = typeof stored === 'number' ? Math.min(stored, now) : now
    }
    const since = checked
    const dated = items.flatMap((i) => (i.status === 'current' && i.due ? [{ item: i, due: i.due, at: dueAt(i.due) ?? Infinity }] : []))
    const fresh = dated.filter(({ at }) => at > since && at <= now)
    const [first] = fresh
    let announced = true
    if (first && (await isOn('notify'))) {
      const note =
        fresh.length === 1
          ? { title: first.item.text.slice(0, 120), body: `Due ${dueLabel(first.due, new Date(now))}` }
          : { title: `${fresh.length} tasks are due`, body: fresh.slice(0, 5).map(({ item }) => item.text.slice(0, 80)).join('\n') }
      announced = await orca.host.call('notifications.show', note).then(
        () => true,
        (error: unknown) => {
          log(error)
          return false
        }
      )
    }
    // Only once they are announced: the next look tries again.
    if (announced) {
      checked = now
      if (first || now - storedAt > STORE_MS) {
        await orca.storage.set(CHECKED, now)
        storedAt = now
      }
    }
    // The panel's Today and Tomorrow move on at midnight.
    if (fresh.length || (day && day !== today)) orca.panels.post('changed', null)
    day = today
    await showStatus(items, dated.filter(({ at }) => at <= now).length)
    const next = Math.min(...dated.filter(({ at }) => at > now).map(({ at }) => at - now), LOOK_MS)
    clearTimeout(lookTimer)
    if (!stopped) lookTimer = setTimeout(() => void look(), next)
  }
  const log = (error: unknown): void => orca.log(`reminders: ${error instanceof Error ? error.message : String(error)}`)
  /** A reminder that fails never fails the change it came with. */
  const remindSafely = (items: readonly Item[]): Promise<void> =>
    remind(items).catch((error: unknown) => {
      log(error)
      retry()
    })
  function retry(): void {
    clearTimeout(lookTimer)
    if (!stopped) lookTimer = setTimeout(() => void look(), LOOK_MS)
  }
  const look = (): Promise<unknown> => run().catch(retry)

  // Tasks.

  /** `change` returns the new task file; `label` makes it undoable. */
  const run = (change?: (file: string, path: string) => string, label?: string): Promise<View> =>
    inTurn(async () => {
      const path = await pathOf('tasks')
      const real = await realPath(path)
      const found = await readText(real)
      let file = found ?? ''
      if (change) {
        const before = file
        const after = change(before, path)
        if (after !== before) await writeText(real, after)
        undo = label && after !== before ? { path, before, after, label } : null
        file = after
      }
      follow('tasks', real)
      const items = parseList(file)
      await remindSafely(items)
      const undoable = undo?.path === path && undo.after === file
      return { items, path, exists: found !== null || file !== '', undo: undoable && undo ? undo.label : null }
    })

  orca.panels.handle('list', () => run())
  orca.panels.handle('add', ({ texts }) => run((file) => addTasks(file, texts), texts.length > 1 ? `${texts.length} tasks added` : undefined))
  orca.panels.handle('status', ({ status, ...at }) => run((file) => setStatus(file, at, status)))
  orca.panels.handle('edit', ({ text, ...at }) => run((file) => editTask(file, at, text)))
  orca.panels.handle('snooze', ({ when, ...at }) => run((file) => snooze(file, at, when)))
  orca.panels.handle('priority', ({ priority, ...at }) => run((file) => setPriority(file, at, priority)))
  orca.panels.handle('remove', (at) => run((file) => removeTask(file, at), 'Moved to Deleted'))
  orca.panels.handle('restore', (at) => run((file) => restoreTask(file, at)))
  orca.panels.handle('erase', (at) => run((file) => eraseTask(file, at), 'Deleted for good'))
  orca.panels.handle('clearDone', () => run(clearDone, 'Done tasks moved to Deleted'))
  orca.panels.handle('emptyDeleted', () => run(emptyDeleted, 'Deleted for good'))
  orca.panels.handle('undo', () =>
    run((file, path) => {
      if (undo?.path !== path || undo.after !== file) throw new Error('The file has changed since, so that can no longer be undone.')
      return undo.before
    })
  )

  // Notes. The panel works with plain line breaks; a file with Windows ones keeps them.

  orca.panels.handle('notes', () =>
    inTurn(async () => {
      const real = await realPath(await pathOf('notes'))
      const text = ((await readText(real)) ?? '').replaceAll('\r\n', '\n')
      if (text.length > MAX_NOTES) throw new Error('That notes file is too long to show here.')
      follow('notes', real)
      return { text }
    })
  )
  orca.panels.handle('writeNotes', ({ base, splice }) =>
    inTurn(async () => {
      const real = await realPath(await pathOf('notes'))
      const file = (await readText(real)) ?? ''
      const text = file.replaceAll('\r\n', '\n')
      if (digest(text) !== base) throw Object.assign(new Error('The notes file was changed somewhere else.'), { code: 'conflict' })
      const next = applySplice(text, splice)
      if (next.length > MAX_NOTES) throw new Error('These notes are too long to save here.')
      await writeText(real, file.includes('\r\n') ? next.replaceAll('\n', '\r\n') : next)
      follow('notes', real)
      return null
    })
  )

  // Settings.

  orca.panels.handle('settings', async () => {
    const file = async (kind: Kind) => ({ typed: String((await orca.settings.get(SETTING[kind])) ?? ''), fallback: fileFrom('', kind) })
    return { tasks: await file('tasks'), notes: await file('notes'), notify: await isOn('notify'), statusBar: await isOn('statusBar') }
  })
  orca.panels.handle('saveSettings', (next) =>
    inTurn(async () => {
      const tasks = await realPath(fileFrom(next.tasks, 'tasks'))
      const notes = await realPath(fileFrom(next.notes, 'notes'))
      if (fold(tasks) === fold(notes)) throw new Error('Tasks and notes need a file each.')
      // Read first, so a path that cannot be used is never saved.
      await readText(tasks)
      await readText(notes)
      await orca.settings.set(SETTING.tasks, next.tasks.trim())
      await orca.settings.set(SETTING.notes, next.notes.trim())
      await orca.settings.set('notify', next.notify)
      await orca.settings.set('statusBar', next.statusBar)
      return null
    })
  )
  orca.settings.onDidChange(() => {
    orca.panels.post('changed', null)
    void look()
  })
  void look()
}

export const deactivate = (): Promise<void> => stop()
