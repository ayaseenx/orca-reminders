// The disk side, the same on Windows, macOS and Linux: which file to use, and reading and writing it safely.
import { chmod, lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'

export const DEFAULTS = { tasks: 'reminders.md', notes: 'notes.md' } as const
export type Kind = keyof typeof DEFAULTS
export type System = { platform: string; home: string }
const here: System = { platform: process.platform, home: homedir() }
const paths = process.platform === 'win32' ? win32 : posix

/** The file setting as a full path; a folder gets the default name. */
export function fileFrom(setting: unknown, kind: Kind = 'tasks', system: System = here): string {
  const windows = system.platform === 'win32'
  const p = windows ? win32 : posix
  let typed = typeof setting === 'string' ? setting.trim() : ''
  // Quotes come with Windows' Copy as path; backslashes before spaces with a file dragged into a terminal.
  const quoted = /^(["'])(.*)\1$/.exec(typed)
  if (quoted) typed = quoted[2].trim()
  else if (!windows) typed = typed.replace(/\\([ '"()&])/g, '$1')
  if (!typed) return p.join(system.home, 'Reminders', DEFAULTS[kind])
  if (/^~(?=$|[\\/])/.test(typed)) typed = p.join(system.home, typed.slice(1))
  // On Windows `/home/me` would quietly mean `C:\home\me`, so a drive or a share is required.
  if (!(windows ? /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/])/i.test(typed) : p.isAbsolute(typed))) {
    const example = windows ? 'C:\\Notes\\tasks.md' : system.platform === 'darwin' ? '/Users/you/Notes/tasks.md' : '/home/you/Notes/tasks.md'
    throw new Error(`Use a full path on this computer, such as ${example} or ~/Notes/tasks.md.`)
  }
  const full = p.normalize(typed)
  return /\.(md|markdown|txt)$/i.test(full) ? full : p.join(full, DEFAULTS[kind])
}

/** Windows and macOS ignore case, and macOS may spell an accent in two ways. */
export const fold = (path: string): string => path.normalize('NFC').toLowerCase()

const codeOf = (error: unknown): string => String((error as { code?: unknown } | null)?.code ?? '')

/** Where a link leads, so writing changes the real file and leaves the link. A link to nowhere throws: its drive may only be unplugged. */
export async function realPath(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch {
    const linked = await lstat(path).then((s) => s.isSymbolicLink(), () => false)
    if (linked) throw new Error(`${path} is a link to a file that cannot be reached.`)
    return path
  }
}

/** A disk error in words. */
function explain(error: unknown, path: string): Error {
  const reason = ({
    EACCES: 'Orca is not allowed to use it. Check its permissions.',
    EPERM: 'Orca is not allowed to use it, or another app has it open.',
    EBUSY: 'Another app has it open.',
    EISDIR: 'That is a folder, not a file.',
    ENOTDIR: 'Part of the path is a file, not a folder.',
    ENOENT: 'Its folder or drive cannot be reached.',
    ENOSPC: 'The disk is full.',
    EROFS: 'The disk is read-only.'
  } as Record<string, string>)[codeOf(error)]
  return reason ? new Error(`${path}: ${reason}`) : error instanceof Error ? error : new Error(String(error))
}

/** Null when there is no file yet. Anything unreadable throws, so it is never overwritten. */
export async function readText(path: string): Promise<string | null> {
  let bytes: Uint8Array
  try {
    bytes = await readFile(path)
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return null
    throw explain(error, path)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    // Saving would replace every letter that was not understood.
    throw new Error(`${path} is not saved as UTF-8 text, so it was left alone. Save it as UTF-8 and try again.`)
  }
}

/** Virus scanners, sync apps and editors hold files for a moment on Windows. */
async function swap(temp: string, path: string): Promise<void> {
  for (let wait = 25; ; wait *= 2) {
    try {
      return await rename(temp, path)
    } catch (error) {
      if (wait > 400 || !['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(error))) throw error
      await new Promise((done) => setTimeout(done, wait))
    }
  }
}

/** Writes beside the file, then swaps it in, so a crash never leaves half a file. Permissions stay as they were. */
export async function writeText(path: string, text: string): Promise<void> {
  const temp = paths.join(paths.dirname(path), `.${paths.basename(path)}.tmp`)
  try {
    await mkdir(paths.dirname(path), { recursive: true })
    const mode = await stat(path).then((s) => s.mode & 0o777, () => null)
    if (mode !== null && !(mode & 0o200)) throw new Error(`${path} is read-only.`)
    await writeFile(temp, text, mode === null ? {} : { mode })
    if (mode !== null) await chmod(temp, mode)
    await swap(temp, path)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw explain(error, path)
  }
}

export const folderOf = (path: string): string => paths.dirname(path)
export const nameOf = (path: string): string => paths.basename(path)
