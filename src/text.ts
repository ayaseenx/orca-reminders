// Sends typed notes as small changes, so a long file never meets Orca's 64 KiB message limit.
/** At `at`, `remove` characters give way to `insert`. */
export type Splice = { at: number; remove: number; insert: string }

const CHUNK = 10_000
/** Keeps the notes within one answer to the panel. */
export const MAX_NOTES = 300_000
const isHigh = (code: number): boolean => code >= 0xd800 && code <= 0xdbff
const isLow = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff

/** The changes that turn `from` into `to`, in order; none ends in the middle of an emoji. */
export function splices(from: string, to: string): Splice[] {
  if (from === to) return []
  const most = Math.min(from.length, to.length)
  let at = 0
  while (at < most && from[at] === to[at]) at++
  if (at > 0 && isHigh(to.charCodeAt(at - 1))) at--
  let tail = 0
  while (tail < most - at && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++
  if (tail > 0 && isLow(to.charCodeAt(to.length - tail))) tail--
  const added = to.slice(at, to.length - tail)
  const result: Splice[] = []
  let sent = 0
  do {
    let end = Math.min(added.length, sent + CHUNK)
    if (end < added.length && isHigh(added.charCodeAt(end - 1))) end--
    result.push({ at: at + sent, remove: sent === 0 ? from.length - tail - at : 0, insert: added.slice(sent, end) })
    sent = end
  } while (sent < added.length)
  return result
}

export const applySplice = (text: string, s: Splice): string => text.slice(0, s.at) + s.insert + text.slice(s.at + s.remove)

/** A short fingerprint, to tell whether the file is still the one the notes were typed into. */
export function digest(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return `${text.length}:${hash >>> 0}`
}
