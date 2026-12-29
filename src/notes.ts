// The Notes pane: opens from its bar, and saves what is typed to the notes file.
import { applySplice, digest, MAX_NOTES, splices } from './text'

const SAVE_MS = 400
/** After a failed save, such as a share that dropped out. */
const RETRY_MS = 5_000
const MIN = 120
const OPEN_KEY = 'notes.height'

export function startNotes(): { save(): Promise<boolean>; refresh(): Promise<void> } {
  const pane = document.getElementById('notes') as HTMLElement
  const bar = document.getElementById('notes-bar') as HTMLButtonElement
  const area = document.getElementById('notes-text') as HTMLTextAreaElement
  const state = document.getElementById('notes-state') as HTMLElement
  const conflict = document.getElementById('notes-conflict') as HTMLElement

  /** The file's text as last read or written; null until the first read, when nothing may be saved. */
  let saved: string | null = null
  let saving: Promise<boolean> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  area.readOnly = true

  const say = (text: string, bad = false): void => {
    state.textContent = text
    state.title = text
    state.classList.toggle('is-bad', bad)
  }

  async function push(): Promise<boolean> {
    try {
      while (saved !== null && area.value !== saved) {
        // Checked before anything is sent, so the file never ends up with half of it.
        if (area.value.length > MAX_NOTES) {
          say(`Not saved: over ${MAX_NOTES.toLocaleString('en-GB')} characters`, true)
          return false
        }
        say('Saving…')
        for (const splice of splices(saved, area.value)) {
          await orca.plugin.request('writeNotes', { base: digest(saved), splice })
          saved = applySplice(saved, splice)
        }
      }
      if (state.textContent) say('Saved')
      return true
    } catch (reason) {
      say('Not saved', true)
      if ((reason as { code?: string }).code === 'conflict') conflict.hidden = false
      else {
        state.title = reason instanceof Error ? reason.message : 'Not saved'
        clearTimeout(timer)
        timer = setTimeout(() => void save(), RETRY_MS)
      }
      return false
    }
  }
  /** Saves now; true once the file holds what is on screen. */
  function save(): Promise<boolean> {
    clearTimeout(timer)
    if (!conflict.hidden) return Promise.resolve(false)
    saving ??= push().finally(() => (saving = null))
    return saving
  }

  /** Shows the file as it is now, unless something typed is still to be saved. */
  async function refresh(): Promise<void> {
    if (saving || (saved !== null && area.value !== saved)) return
    const before = saved
    try {
      const { text } = await orca.plugin.request('notes', undefined)
      if (saving || saved !== before || (saved !== null && area.value !== saved)) return
      saved = text
      area.readOnly = false
      if (area.value !== text) {
        // The caret and the scroll stay where they were.
        const { selectionStart, selectionEnd, scrollTop } = area
        area.value = text
        area.setSelectionRange(selectionStart, selectionEnd)
        area.scrollTop = scrollTop
      }
      if (state.classList.contains('is-bad')) say('')
    } catch (reason) {
      say(reason instanceof Error ? reason.message : 'The notes could not be read.', true)
    }
  }

  async function settle(keepMine: boolean): Promise<void> {
    try {
      const { text } = await orca.plugin.request('notes', undefined)
      saved = text
      if (!keepMine) area.value = text
      conflict.hidden = true
      say('')
      await save()
    } catch (reason) {
      say(reason instanceof Error ? reason.message : 'The notes could not be read.', true)
    }
  }
  document.getElementById('keep-mine')?.addEventListener('click', () => void settle(true))
  document.getElementById('load-file')?.addEventListener('click', () => void settle(false))

  area.addEventListener('input', () => {
    clearTimeout(timer)
    timer = setTimeout(() => void save(), SAVE_MS)
  })
  // Saved already, but the habit is hard to shake.
  area.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 's' || !(event.ctrlKey || event.metaKey)) return
    event.preventDefault()
    void save()
  })
  area.addEventListener('blur', () => void save())
  window.addEventListener('pagehide', () => void save())

  // Opening and size. The height is kept for next time; 0 is closed.
  let height = 0
  let last = 240
  function resize(next: number, keep = true): void {
    height = next < MIN / 2 ? 0 : Math.round(Math.max(MIN, Math.min(next, window.innerHeight - 160)))
    if (height) last = height
    area.hidden = height === 0
    pane.style.height = height ? `${height}px` : ''
    bar.setAttribute('aria-expanded', String(height > 0))
    if (keep) localStorage.setItem(OPEN_KEY, JSON.stringify([height, last]))
  }
  try {
    const [was, size] = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[0,240]') as [number, number]
    last = Number(size) || 240
    resize(Number(was) || 0, false)
  } catch {
    // A height that cannot be read just starts closed.
  }

  // A smaller window keeps room for the list; the chosen height comes back with the space.
  window.addEventListener('resize', () => {
    if (height) pane.style.height = `${Math.max(MIN, Math.min(height, window.innerHeight - 160))}px`
  })

  let drag: { y: number; from: number; moved: boolean } | null = null
  bar.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    drag = { y: event.clientY, from: height, moved: false }
    bar.setPointerCapture(event.pointerId)
  })
  bar.addEventListener('pointermove', (event) => {
    if (!drag) return
    const by = drag.y - event.clientY
    if (Math.abs(by) > 4) drag.moved = true
    if (drag.moved) resize(drag.from + by)
  })
  let dragged = false
  const drop = (): void => {
    dragged = drag?.moved ?? false
    drag = null
  }
  bar.addEventListener('pointerup', drop)
  bar.addEventListener('pointercancel', drop)
  bar.addEventListener('click', () => {
    // The click that ends a drag is not a click on the bar.
    if (dragged) return void (dragged = false)
    resize(height ? 0 : last)
    if (height) area.focus()
  })
  bar.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    resize((height || MIN / 2) + (event.key === 'ArrowUp' ? 40 : -40))
  })
  return { save, refresh }
}
