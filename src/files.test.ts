import { afterEach, assert, test } from 'orca/testing'
import { chmod, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileFrom, readText, realPath, writeText } from './files'

let dir = ''
const start = async (): Promise<string> => (dir = await mkdtemp(join(tmpdir(), 'reminders-')))
afterEach(async () => {
  if (dir) await rm(dir, { force: true, recursive: true })
})
const windows = { platform: 'win32', home: 'C:\\Users\\me' }
const mac = { platform: 'darwin', home: '/Users/me' }
const linux = { platform: 'linux', home: '/home/me' }

test('paths on Windows', () => {
  const from = (typed: string): string => fileFrom(typed, 'tasks', windows)
  assert.equal(from(''), 'C:\\Users\\me\\Reminders\\reminders.md')
  assert.equal(from('"D:\\My notes\\list.md"'), 'D:\\My notes\\list.md')
  assert.equal(from('D:/Notes'), 'D:\\Notes\\reminders.md')
  assert.equal(from('~/Notes/a.md'), 'C:\\Users\\me\\Notes\\a.md')
  assert.equal(from('\\\\server\\share\\a.md'), '\\\\server\\share\\a.md')
  for (const bad of ['/home/me/a.md', 'a.md', 'C:a.md']) assert.throws(() => from(bad), /C:\\Notes/)
})
test('paths on macOS and Linux', () => {
  assert.equal(fileFrom('', 'notes', mac), '/Users/me/Reminders/notes.md')
  assert.equal(fileFrom('/Users/me/My\\ notes/a.md', 'tasks', mac), '/Users/me/My notes/a.md')
  assert.equal(fileFrom("'/Users/me/My notes'", 'tasks', mac), '/Users/me/My notes/reminders.md')
  assert.throws(() => fileFrom('C:\\Notes\\a.md', 'tasks', mac), /\/Users\/you/)
  assert.throws(() => fileFrom('a.md', 'tasks', linux), /\/home\/you/)
})
test('a file in another encoding is refused, not garbled', async () => {
  const path = join(await start(), 'a.md')
  await writeFile(path, new Uint8Array([0xff, 0xfe, 0x2d, 0x00]))
  await assert.rejects(readText(path), /UTF-8/)
  await writeFile(path, '\ufeffcaf\u00e9')
  assert.equal(await readText(path), '\ufeffcaf\u00e9')
  assert.equal(await readText(join(dir, 'none.md')), null)
})
test('writing keeps a link and private permissions, and leaves no temp file', async () => {
  if (process.platform === 'win32') return
  const path = join(await start(), 'real.md')
  await writeFile(path, 'a')
  await chmod(path, 0o600)
  await symlink(path, join(dir, 'link.md'))
  await writeText(await realPath(join(dir, 'link.md')), 'b')
  assert.equal(await readFile(path, 'utf8'), 'b')
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  assert.deepEqual((await readdir(dir)).sort(), ['link.md', 'real.md'])
  await symlink(join(dir, 'unplugged', 'a.md'), join(dir, 'lost.md'))
  await assert.rejects(realPath(join(dir, 'lost.md')), /cannot be reached/)
  await chmod(path, 0o400)
  await assert.rejects(writeText(path, 'c'), /read-only/)
  assert.equal(await readFile(path, 'utf8'), 'b')
})
