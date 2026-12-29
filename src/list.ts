// The Markdown side: reads tasks out of the file and changes single lines, leaving the rest as written.
import { dueAt, resolveDue } from './due'

export const PRIORITIES = ['high', 'med', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]
export const STATUSES = ['current', 'hold', 'done', 'deleted'] as const
export type Status = (typeof STATUSES)[number]
/** What the text of a task says: its title, `!high`, `!med` or `!low`, its due time, `!hold` and `!deleted`. */
export type Parsed = { text: string; priority: Priority | null; due: string | null; hold: boolean; deleted: boolean }
/** `line` and `raw` say where the task is. */
export type Item = { line: number; raw: string; text: string; priority: Priority | null; due: string | null; status: Status }

const TASK = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s+)(.*?)(\r?)$/
const MARKS = /(^|\s)!(high|med|low|hold|deleted)(?=\s|$)/gi
const DUE = /(^|\s)@(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)(?=\s|$)/g
/** Backticks later on the line make it code in a sentence, not a block. */
const FENCE = /^\s*(`{3,}(?!.*`)|~{3,})/
type At = { line: number; raw: string }
export const MAX_LENGTH = 500
export const MAX_ADDED = 200

/** Splits typed text into its title and marks; the last priority and due time win. */
export function parseText(text: string): Parsed {
  let priority: Priority | null = null
  let due: string | null = null
  let hold = false
  let deleted = false
  const undated = text.replace(DUE, (all, before: string, when: string) => {
    if (dueAt(when) === null) return all
    due = when
    return before
  })
  const title = undated.replace(MARKS, (_all, before: string, name: string) => {
    const mark = name.toLowerCase()
    if (mark === 'hold') hold = true
    else if (mark === 'deleted') deleted = true
    else priority = PRIORITIES.find((p) => p === mark) ?? priority
    return before
  })
  return { text: title.replace(/\s+/g, ' ').trim(), priority, due, hold, deleted }
}

export const formatText = ({ text, priority, due, hold, deleted }: Parsed): string =>
  `${text}${due ? ` @${due}` : ''}${priority ? ` !${priority}` : ''}${hold ? ' !hold' : ''}${deleted ? ' !deleted' : ''}`

/** Every task, leaving out examples inside ``` code blocks. */
export function parseList(file: string): Item[] {
  let fence = ''
  return file.split('\n').flatMap((raw, line) => {
    const mark = FENCE.exec(raw)?.[1]
    if (fence) {
      if (mark?.startsWith(fence) && !raw.trim().slice(mark.length)) fence = ''
      return []
    }
    if (mark) fence = mark
    const match = TASK.exec(raw)
    if (!match) return []
    const { text, priority, due, hold, deleted } = parseText(match[4])
    return [{ line, raw, text, priority, due, status: deleted ? 'deleted' : match[2] !== ' ' ? 'done' : hold ? 'hold' : 'current' }]
  })
}

/** Typed text as it is stored: one line, the marks last. Throws when there is no title. */
function clean(input: string, now: Date): string {
  const parsed = parseText(resolveDue(input, now))
  const { text } = parsed
  if (!text) throw new Error('Type a task first.')
  if (text.length > MAX_LENGTH) throw new Error(`Keep it under ${MAX_LENGTH} characters.`)
  return formatText(parsed)
}

/** Adds after the last task, and after any indented lines that belong to it. */
export function addTask(file: string, input: string, now = new Date()): string {
  const text = clean(input, now)
  const eol = file.includes('\r\n') ? '\r\n' : '\n'
  const last = parseList(file).at(-1)
  if (!last) {
    const before = file.trim() ? `${file.trimEnd()}${eol}${eol}` : `# Reminders${eol}${eol}`
    return `${before}- [ ] ${text}${eol}`
  }
  const lines = file.split('\n')
  let at = last.line + 1
  while (at < lines.length && /^\s+\S/.test(lines[at])) at++
  if (at === lines.length) return `${file}${eol}- [ ] ${text}${eol}`
  lines.splice(at, 0, `- [ ] ${text}${eol === '\r\n' ? '\r' : ''}`)
  return lines.join('\n')
}

/** Adds each of `inputs`, all or none. */
export function addTasks(file: string, inputs: readonly string[], now = new Date()): string {
  if (inputs.length > MAX_ADDED) throw new Error(`Add up to ${MAX_ADDED} tasks at a time.`)
  return inputs.reduce((text, input) => addTask(text, input, now), file)
}

/** Pasted lines as tasks: bullets, numbers and tick boxes are dropped, and so are empty lines. */
export const linesOf = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:(?:[-*+•]|\d+[.)])\s+)?(?:\[[ xX]?\]\s+)?/, '').trim())
    .filter((line) => parseText(line).text !== '')

/** The line of a task as last seen. If the file changed since, it may have moved, as long as it is there exactly once. */
function findTask(lines: readonly string[], at: At): number {
  let line = at.line
  if (lines[line] !== at.raw) {
    line = lines.indexOf(at.raw)
    if (line === -1 || lines.lastIndexOf(at.raw) !== line) throw new Error('That task changed in the file, so nothing was saved. Try again.')
  }
  return line
}

/** Changes one task's line. */
function changeLine(file: string, at: At, change: (match: RegExpExecArray) => string): string {
  const lines = file.split('\n')
  const line = findTask(lines, at)
  const match = TASK.exec(lines[line])
  if (!match) throw new Error('That line is not a task.')
  lines[line] = change(match)
  return lines.join('\n')
}

/** Done is the tick, On hold is `!hold`; a done task drops `!hold`, so unticking makes it current. */
export const setStatus = (file: string, at: At, status: Exclude<Status, 'deleted'>): string =>
  changeLine(file, at, ([, open, , close, text, cr]) => `${open}${status === 'done' ? 'x' : ' '}${close}${formatText({ ...parseText(text), hold: status === 'hold', deleted: false })}${cr}`)

export const editTask = (file: string, at: At, input: string, now = new Date()): string => {
  const text = clean(input, now)
  return changeLine(file, at, ([, open, mark, close, , cr]) => `${open}${mark}${close}${text}${cr}`)
}

/** Moves a task to `when`, as typed after the `@`. */
export function snooze(file: string, at: At, when: string, now = new Date()): string {
  const { due } = parseText(resolveDue(`@${when}`, now))
  if (!due) throw new Error(`“${when}” is not a time.`)
  return changeLine(file, at, ([, open, mark, close, text, cr]) => `${open}${mark}${close}${formatText({ ...parseText(text), due })}${cr}`)
}

export const setPriority = (file: string, at: At, priority: Priority | null): string =>
  changeLine(file, at, ([, open, mark, close, text, cr]) => `${open}${mark}${close}${formatText({ ...parseText(text), priority })}${cr}`)

/** `!deleted` goes on top of the tick and `!hold`, so a restored task is what it was before. */
const markDeleted = (file: string, at: At, deleted: boolean): string =>
  changeLine(file, at, ([, open, mark, close, text, cr]) => `${open}${mark}${close}${formatText({ ...parseText(text), deleted })}${cr}`)
export const removeTask = (file: string, at: At): string => markDeleted(file, at, true)
export const restoreTask = (file: string, at: At): string => markDeleted(file, at, false)
const indentOf = (line: string): number => /^\s*/.exec(line)![0].length
/** Takes a task out, with the indented details below it; a task nested there is one of its own and stays. */
function dropTask(lines: string[], line: number): void {
  let end = line + 1
  while (end < lines.length && lines[end].trim() && !TASK.test(lines[end]) && indentOf(lines[end]) > indentOf(lines[line])) end++
  lines.splice(line, end - line)
}
export function eraseTask(file: string, at: At): string {
  const lines = file.split('\n')
  dropTask(lines, findTask(lines, at))
  return lines.join('\n')
}

/** Moves every done task to Deleted. */
export const clearDone = (file: string): string =>
  parseList(file)
    .filter((i) => i.status === 'done')
    .reduce(removeTask, file)

/** Takes every deleted task out of the file. */
export function emptyDeleted(file: string): string {
  const lines = file.split('\n')
  for (const { line } of parseList(file).filter((i) => i.status === 'deleted').reverse()) dropTask(lines, line)
  return lines.join('\n')
}
