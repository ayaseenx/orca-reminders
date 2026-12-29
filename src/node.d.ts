// The few Node built-ins the worker and its tests use.
declare const process: { platform: string }
declare module 'node:fs' {
  export interface FSWatcher {
    close(): void
    on(event: 'error', listener: (error: Error) => void): this
  }
  export function watch(path: string, listener: (event: string, file: string | null) => void): FSWatcher
}
declare module 'node:fs/promises' {
  export function chmod(path: string, mode: number): Promise<void>
  export function lstat(path: string): Promise<{ isSymbolicLink(): boolean }>
  export function mkdir(path: string, options: { recursive: true }): Promise<string | undefined>
  export function mkdtemp(prefix: string): Promise<string>
  export function readdir(path: string): Promise<string[]>
  export function readFile(path: string): Promise<Uint8Array>
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function realpath(path: string): Promise<string>
  export function rename(from: string, to: string): Promise<void>
  export function rm(path: string, options: { force: true; recursive?: true }): Promise<void>
  export function stat(path: string): Promise<{ mode: number }>
  export function symlink(target: string, path: string): Promise<void>
  export function writeFile(path: string, data: string | Uint8Array, options?: { mode?: number }): Promise<void>
}
declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}
declare module 'node:path' {
  type Paths = {
    basename(path: string): string
    dirname(path: string): string
    isAbsolute(path: string): boolean
    join(...parts: string[]): string
    normalize(path: string): string
  }
  export const posix: Paths
  export const win32: Paths
  export function join(...parts: string[]): string
}
