// The Markdown side: reads tasks out of the file and changes single lines, leaving the rest as written.
export const PRIORITIES = ['high', 'med', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]
export const STATUSES = ['current', 'hold', 'done', 'deleted'] as const
export type Status = (typeof STATUSES)[number]
/** What the text of a task says: its title, `!high`, `!med` or `!low`, `!hold` and `!deleted`. */
export type Parsed = { text: string; priority: Priority | null; hold: boolean; deleted: boolean }
/** `line` and `raw` say where the task is. */
export type Item = { line: number; raw: string; text: string; priority: Priority | null; status: Status }

const TASK = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s+)(.*?)(\r?)$/
const MARKS = /(^|\s)!(high|med|low|hold|deleted)(?=\s|$)/gi
export const MAX_LENGTH = 500

/** Splits typed text into its title and marks; the last priority typed wins. */
export function parseText(text: string): Parsed {
  let priority: Priority | null = null
  let hold = false
  let deleted = false
  const title = text.replace(MARKS, (_all, before: string, name: string) => {
    const mark = name.toLowerCase()
    if (mark === 'hold') hold = true
    else if (mark === 'deleted') deleted = true
    else priority = PRIORITIES.find((p) => p === mark) ?? priority
    return before
  })
  return { text: title.replace(/\s+/g, ' ').trim(), priority, hold, deleted }
}

export const formatText = ({ text, priority, hold, deleted }: Parsed): string =>
  `${text}${priority ? ` !${priority}` : ''}${hold ? ' !hold' : ''}${deleted ? ' !deleted' : ''}`

export function parseList(file: string): Item[] {
  return file.split('\n').flatMap((raw, line) => {
    const match = TASK.exec(raw)
    if (!match) return []
    const { text, priority, hold, deleted } = parseText(match[4])
    return [{ line, raw, text, priority, status: deleted ? 'deleted' : match[2] !== ' ' ? 'done' : hold ? 'hold' : 'current' }]
  })
}

/** Typed text as it is stored: one line, the marks last. Throws when there is no title. */
function clean(input: string): string {
  const parsed = parseText(input)
  const { text } = parsed
  if (!text) throw new Error('Type a task first.')
  if (text.length > MAX_LENGTH) throw new Error(`Keep it under ${MAX_LENGTH} characters.`)
  return formatText(parsed)
}

/** Adds after the last task, and after any indented lines that belong to it. */
export function addTask(file: string, input: string): string {
  const text = clean(input)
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

/** Changes one task's line; `change` returns the new line, or null to remove it. */
function changeLine(file: string, at: { line: number; raw: string }, change: (match: RegExpExecArray) => string | null): string {
  const lines = file.split('\n')
  let line = at.line
  if (lines[line] !== at.raw) {
    // The file changed since it was shown: the task may have moved, if it is still there exactly once.
    line = lines.indexOf(at.raw)
    if (line === -1 || lines.lastIndexOf(at.raw) !== line) throw new Error('That task changed in the file, so nothing was saved. Try again.')
  }
  const match = TASK.exec(lines[line])
  if (!match) throw new Error('That line is not a task.')
  const next = change(match)
  if (next === null) lines.splice(line, 1)
  else lines[line] = next
  return lines.join('\n')
}

type At = { line: number; raw: string }
/** Done is the tick, On hold is `!hold`; a done task drops `!hold`, so unticking makes it current. */
export const setStatus = (file: string, at: At, status: Exclude<Status, 'deleted'>): string =>
  changeLine(file, at, ([, open, , close, text, cr]) => `${open}${status === 'done' ? 'x' : ' '}${close}${formatText({ ...parseText(text), hold: status === 'hold', deleted: false })}${cr}`)

export const editTask = (file: string, at: At, input: string): string => {
  const text = clean(input)
  return changeLine(file, at, ([, open, mark, close, , cr]) => `${open}${mark}${close}${text}${cr}`)
}

export const setPriority = (file: string, at: At, priority: Priority | null): string =>
  changeLine(file, at, ([, open, mark, close, text, cr]) => `${open}${mark}${close}${formatText({ ...parseText(text), priority })}${cr}`)

/** `!deleted` goes on top of the tick and `!hold`, so a restored task is what it was before. */
const markDeleted = (file: string, at: At, deleted: boolean): string =>
  changeLine(file, at, ([, open, mark, close, text, cr]) => `${open}${mark}${close}${formatText({ ...parseText(text), deleted })}${cr}`)
export const removeTask = (file: string, at: At): string => markDeleted(file, at, true)
export const restoreTask = (file: string, at: At): string => markDeleted(file, at, false)
/** Takes the line out of the file. */
export const eraseTask = (file: string, at: At): string => changeLine(file, at, () => null)

/** Moves every done task to Deleted. */
export const clearDone = (file: string): string =>
  parseList(file)
    .filter((i) => i.status === 'done')
    .reduce(removeTask, file)

/** Takes every deleted task out of the file. */
export function emptyDeleted(file: string): string {
  const gone = new Set(parseList(file).filter((i) => i.status === 'deleted').map((i) => i.line))
  return file.split('\n').filter((_, line) => !gone.has(line)).join('\n')
}
