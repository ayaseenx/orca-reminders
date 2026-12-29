// The few Node built-ins the worker and its tests use.
declare module 'node:fs' {
  export interface FSWatcher {
    close(): void
    on(event: 'error', listener: (error: Error) => void): this
  }
  export function watch(path: string, listener: (event: string, file: string | null) => void): FSWatcher
}
declare module 'node:fs/promises' {
  export function mkdir(path: string, options: { recursive: true }): Promise<string | undefined>
  export function mkdtemp(prefix: string): Promise<string>
  export function readdir(path: string): Promise<string[]>
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function rename(from: string, to: string): Promise<void>
  export function rm(path: string, options: { force: true; recursive?: true }): Promise<void>
  export function writeFile(path: string, text: string): Promise<void>
}
declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}
declare module 'node:path' {
  export function join(...parts: string[]): string
  export function basename(path: string): string
  export function dirname(path: string): string
  export function isAbsolute(path: string): boolean
}
