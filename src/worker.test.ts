import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { applySplice, digest, splices } from './text'
import * as workerModule from './worker'

let worker: TestWorker | undefined
let dir = ''
async function start(): Promise<string> {
  dir = await mkdtemp(join(tmpdir(), 'reminders-'))
  const folder = join(dir, 'lists')
  worker = await mountWorker(workerModule, { host: mockHost({ settings: { file: folder } }) })
  return folder
}
afterEach(async () => {
  await worker?.deactivate()
  if (dir) await rm(dir, { force: true, recursive: true })
})

test('nothing is created until the first task; then one file holds the list', async () => {
  const folder = await start()
  assert.deepEqual((await worker!.request('list')).items, [])
  assert.deepEqual(await readdir(dir), [])
  const view = await worker!.request('add', { text: 'Milk !high' })
  assert.equal(view.path, join(folder, 'reminders.md'))
  assert.deepEqual(await readdir(folder), ['reminders.md'])
  assert.equal(await readFile(view.path, 'utf8'), '# Reminders\n\n- [ ] Milk !high\n')
  assert.deepEqual(worker!.refusals, [])
})
test('requests at once all land', async () => {
  await start()
  await Promise.all(['a', 'b', 'c', 'd'].map((text) => worker!.request('add', { text })))
  assert.deepEqual((await worker!.request('list')).items.map((i) => i.text), ['a', 'b', 'c', 'd'])
})
test('delete and clear can be undone, unless the file changed since', async () => {
  await start()
  const { items, path } = await worker!.request('add', { text: 'Milk' })
  assert.equal((await worker!.request('remove', items[0])).undo, 'Moved to Deleted')
  assert.deepEqual((await worker!.request('undo')).items, items)
  await worker!.request('remove', items[0])
  await writeFile(path, '- [ ] By hand\n')
  assert.equal((await worker!.request('list')).undo, null)
  await assert.rejects(worker!.request('undo'), /no longer be undone/)
  assert.equal(await readFile(path, 'utf8'), '- [ ] By hand\n')
})
test('an edit outside is announced to the panel', async () => {
  await start()
  const { path } = await worker!.request('add', { text: 'Milk' })
  await new Promise((done) => setTimeout(done, 400))
  const before = worker!.posts.length
  await writeFile(path, '- [ ] By hand\n')
  await new Promise((done) => setTimeout(done, 400))
  assert.ok(worker!.posts.length > before)
})
test('a file that cannot be read is an error and is not replaced', async () => {
  const folder = await start()
  await mkdir(join(folder, 'reminders.md'), { recursive: true })
  await assert.rejects(worker!.request('add', { text: 'Milk' }))
  assert.deepEqual(await readdir(folder), ['reminders.md'])
})
test('the file setting: empty, ~, a folder, quotes and any .md; a relative path is refused', () => {
  const { fileFrom } = workerModule
  assert.equal(fileFrom(''), join(homedir(), 'Reminders', 'reminders.md'))
  assert.equal(fileFrom('~/Notes'), join(homedir(), 'Notes', 'reminders.md'))
  assert.equal(fileFrom('"/x/My list.md"'), '/x/My list.md')
  assert.throws(() => fileFrom('tasks.md'), /full path/)
})
test('switching files reads the new ones and leaves the old as they were; bad paths are not saved', async () => {
  await start()
  const first = await worker!.request('add', { text: 'Milk' })
  const other = join(dir, 'My list.md')
  await writeFile(other, '# List\n\n- [ ] Already here !low\n')
  await worker!.request('setFiles', { tasks: other, notes: join(dir, 'n.md') })
  await worker!.request('add', { text: 'New' })
  assert.equal(await readFile(other, 'utf8'), '# List\n\n- [ ] Already here !low\n- [ ] New\n')
  assert.match(await readFile(first.path, 'utf8'), /Milk/)
  await assert.rejects(worker!.request('setFiles', { tasks: 'nope.md', notes: '' }), /full path/)
  await assert.rejects(worker!.request('setFiles', { tasks: other, notes: other }), /a file each/)
  assert.equal((await worker!.request('list')).path, other)
  assert.equal((await worker!.request('files')).tasks.typed, other)
  assert.deepEqual(worker!.refusals, [])
})
test('notes: long text with emoji lands whole, Windows line breaks stay, and a change elsewhere is a conflict', async () => {
  await start()
  const path = join(dir, 'n.md')
  await writeFile(path, 'one\r\ntwo\r\n')
  await worker!.request('setFiles', { tasks: '', notes: path })
  const save = async (from: string, to: string): Promise<void> => {
    for (const splice of splices(from, to)) {
      await worker!.request('writeNotes', { base: digest(from), splice })
      from = applySplice(from, splice)
    }
  }
  const { text } = await worker!.request('notes')
  assert.equal(text, 'one\ntwo\n')
  const long = `one\n${'x😀'.repeat(15_000)}\ntwo\n`
  await save(text, long)
  assert.equal(await readFile(path, 'utf8'), long.replaceAll('\n', '\r\n'))
  await writeFile(path, 'by hand')
  await assert.rejects(save(long, 'mine'), /somewhere else/)
  assert.equal(await readFile(path, 'utf8'), 'by hand')
  await save('by hand', '')
  assert.equal(await readFile(path, 'utf8'), '')
})
test('splices never cut an emoji in half', () => {
  for (const [from, to] of [['a😀b', 'a😁b'], ['😀', '😀😀'], ['', 'x'.repeat(9_999) + '😀y'], ['abab', 'ab'], ['aa', 'aaa']]) {
    let text = from
    for (const s of splices(from, to)) {
      assert.ok(!/^[\udc00-\udfff]|[\ud800-\udbff]$/.test(s.insert))
      text = applySplice(text, s)
    }
    assert.equal(text, to)
  }
})
