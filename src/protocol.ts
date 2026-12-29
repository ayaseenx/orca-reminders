// What the panel asks the worker, and what it hears back.
import type { Item, Priority, Status } from './list'
import type { Splice } from './text'

/** `undo`: what Undo would bring back, or null. */
export type View = { items: Item[]; path: string; exists: boolean; undo: string | null }
/** A task as the panel last saw it, so a file edited meanwhile is never changed in the wrong place. */
export type At = { line: number; raw: string }
/** A file setting as typed (empty for the default), and the default's full path. */
export type FileSetting = { typed: string; fallback: string }
export type Switches = { notify: boolean; statusBar: boolean }

declare module 'orca' {
  interface PluginRequests {
    list: { input: undefined; output: View }
    add: { input: { texts: string[] }; output: View }
    /** `when` as typed after an `@`, such as `1h`. */
    snooze: { input: At & { when: string }; output: View }
    status: { input: At & { status: Exclude<Status, 'deleted'> }; output: View }
    edit: { input: At & { text: string }; output: View }
    priority: { input: At & { priority: Priority | null }; output: View }
    /** To Deleted and back; `erase` and `emptyDeleted` take tasks out of the file. */
    remove: { input: At; output: View }
    restore: { input: At; output: View }
    erase: { input: At; output: View }
    clearDone: { input: undefined; output: View }
    emptyDeleted: { input: undefined; output: View }
    undo: { input: undefined; output: View }
    notes: { input: undefined; output: { text: string } }
    /** `base`: the digest of the notes the change was made to; anything else in the file is a conflict. */
    writeNotes: { input: { base: string; splice: Splice }; output: null }
    settings: { input: undefined; output: { tasks: FileSetting; notes: FileSetting } & Switches }
    saveSettings: { input: { tasks: string; notes: string } & Switches; output: null }
  }
  interface PluginPanelEvents {
    /** A file or a setting changed; the panel looks again. */
    changed: null
  }
}
