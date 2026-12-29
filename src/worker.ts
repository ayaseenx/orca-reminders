// Owns the task and notes files: every change reads the file, edits it and writes it back, one at a time.
import type { OrcaWorkerApi } from 'orca/worker'
import { watch, type FSWatcher } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { addTask, clearDone, editTask, emptyDeleted, eraseTask, parseList, removeTask, restoreTask, setPriority, setStatus } from './list'
import { applySplice, digest } from './text'
import type { View } from './protocol'

const DEFAULTS = { tasks: 'reminders.md', notes: 'notes.md' } as const
type Kind = keyof typeof DEFAULTS
const SETTING: Record<Kind, string> = { tasks: 'file', notes: 'notes' }
/** Keeps the notes within one answer to the panel. */
const MAX_NOTES = 300_000

/** The file setting as a full path; a folder gets the default name. Quotes, as Windows' Copy as path adds, are dropped. */
export function fileFrom(setting: unknown, kind: Kind = 'tasks'): string {
  const typed = typeof setting === 'string' ? setting.trim().replace(/^"(.*)"$/, '$1').trim() : ''
  if (!typed) return join(homedir(), 'Reminders', DEFAULTS[kind])
  const full = /^~(?=$|[\\/])/.test(typed) ? join(homedir(), typed.slice(1)) : typed
  if (!isAbsolute(full)) throw new Error('Use a full path, such as C:\\Notes\\tasks.md or ~/Notes/tasks.md.')
  return /\.(md|markdown|txt)$/i.test(full) ? full : join(full, DEFAULTS[kind])
}

/** Empty when there is no file yet; any other failure throws, so an unreadable file is never overwritten. */
async function read(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return ''
    throw error
  }
}

/** Writes beside the file, then swaps it in, so a crash never leaves half a list. */
async function write(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temp = join(dirname(path), `.${basename(path)}.tmp`)
  try {
    await writeFile(temp, text)
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

let stopWatching = (): void => undefined

export default function activate(orca: OrcaWorkerApi): void {
  let undo: { path: string; before: string; after: string; label: string } | null = null
  const watched = new Map<Kind, { path: string; watcher: FSWatcher }>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let queue: Promise<unknown> = Promise.resolve()

  stopWatching = () => {
    clearTimeout(timer)
    for (const { watcher } of watched.values()) watcher.close()
    watched.clear()
  }

  /** Tells the panel when the file changes on disk. Without it, the panel still looks again when focused. */
  function follow(kind: Kind, path: string): void {
    const old = watched.get(kind)
    if (old?.path === path) return
    old?.watcher.close()
    watched.delete(kind)
    try {
      const watcher = watch(dirname(path), (_event, file) => {
        if (file !== null && file !== basename(path)) return
        clearTimeout(timer)
        timer = setTimeout(() => orca.panels.post('changed', null), 150)
      })
      watcher.on('error', () => {
        watcher.close()
        if (watched.get(kind)?.watcher === watcher) watched.delete(kind)
      })
      watched.set(kind, { path, watcher })
    } catch {
      // No folder yet: it is followed once the first task creates it.
    }
  }

  const pathOf = async (kind: Kind): Promise<string> => fileFrom(await orca.settings.get(SETTING[kind]), kind)

  /** Runs `job` once the requests before it are finished. */
  function inTurn<T>(job: () => Promise<T>): Promise<T> {
    const result = queue.then(job)
    queue = result.catch(() => undefined)
    return result
  }

  /** `change` returns the new task file; `label` makes it undoable. */
  const run = (change?: (file: string, path: string) => string, label?: string): Promise<View> =>
    inTurn(async () => {
      const path = await pathOf('tasks')
      let file = await read(path)
      if (change) {
        const before = file
        const after = change(before, path)
        if (after !== before) await write(path, after)
        undo = label && after !== before ? { path, before, after, label } : null
        file = after
      }
      follow('tasks', path)
      const undoable = undo?.path === path && undo.after === file
      return { items: parseList(file), path, undo: undoable && undo ? undo.label : null }
    })

  orca.panels.handle('list', () => run())
  orca.panels.handle('add', ({ text }) => run((file) => addTask(file, text)))
  orca.panels.handle('status', ({ status, ...at }) => run((file) => setStatus(file, at, status)))
  orca.panels.handle('edit', ({ text, ...at }) => run((file) => editTask(file, at, text)))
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

  // The panel works with plain line breaks; a file with Windows ones keeps them.
  orca.panels.handle('notes', () =>
    inTurn(async () => {
      const path = await pathOf('notes')
      const text = (await read(path)).replaceAll('\r\n', '\n')
      if (text.length > MAX_NOTES) throw new Error('That notes file is too long to show here.')
      follow('notes', path)
      return { text }
    })
  )
  orca.panels.handle('writeNotes', ({ base, splice }) =>
    inTurn(async () => {
      const path = await pathOf('notes')
      const file = await read(path)
      const text = file.replaceAll('\r\n', '\n')
      if (digest(text) !== base) throw Object.assign(new Error('The notes file was changed somewhere else.'), { code: 'conflict' })
      const next = applySplice(text, splice)
      if (next.length > MAX_NOTES) throw new Error('These notes are too long to save here.')
      await write(path, file.includes('\r\n') ? next.replaceAll('\n', '\r\n') : next)
      follow('notes', path)
      return null
    })
  )

  orca.panels.handle('files', async () => {
    const typed = async (kind: Kind): Promise<string> => String((await orca.settings.get(SETTING[kind])) ?? '')
    return { tasks: { typed: await typed('tasks'), fallback: fileFrom('', 'tasks') }, notes: { typed: await typed('notes'), fallback: fileFrom('', 'notes') } }
  })
  orca.panels.handle('setFiles', (typed) =>
    inTurn(async () => {
      const paths = { tasks: fileFrom(typed.tasks, 'tasks'), notes: fileFrom(typed.notes, 'notes') }
      if (paths.tasks === paths.notes) throw new Error('Tasks and notes need a file each.')
      // Read first, so a path that cannot be used is never saved.
      await read(paths.tasks)
      await read(paths.notes)
      await orca.settings.set(SETTING.tasks, typed.tasks.trim())
      await orca.settings.set(SETTING.notes, typed.notes.trim())
      return null
    })
  )
  orca.settings.onDidChange(() => orca.panels.post('changed', null))
}

export function deactivate(): void {
  stopWatching()
}
