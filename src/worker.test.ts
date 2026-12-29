import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applySplice, digest, splices } from './text'
import * as workerModule from './worker'

let worker: TestWorker | undefined
let dir = ''
const on = { notify: true, statusBar: true }
const results = { 'notifications.show': { delivered: true }, 'statusBar.update': { ok: true } }
async function start(): Promise<string> {
  dir = await mkdtemp(join(tmpdir(), 'reminders-'))
  const folder = join(dir, 'lists')
  worker = await mountWorker(workerModule, { host: mockHost({ results, settings: { file: folder } }) })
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
  const view = await worker!.request('add', { texts: ['Milk !high'] })
  assert.equal(view.path, join(folder, 'reminders.md'))
  assert.deepEqual(await readdir(folder), ['reminders.md'])
  assert.equal(await readFile(view.path, 'utf8'), '# Reminders\n\n- [ ] Milk !high\n')
  assert.deepEqual(worker!.refusals, [])
})
test('requests at once all land', async () => {
  await start()
  await Promise.all(['a', 'b', 'c', 'd'].map((text) => worker!.request('add', { texts: [text] })))
  assert.deepEqual((await worker!.request('list')).items.map((i) => i.text), ['a', 'b', 'c', 'd'])
})
test('delete and clear can be undone, unless the file changed since', async () => {
  await start()
  const { items, path } = await worker!.request('add', { texts: ['Milk'] })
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
  const { path } = await worker!.request('add', { texts: ['Milk'] })
  await new Promise((done) => setTimeout(done, 400))
  const before = worker!.posts.length
  await writeFile(path, '- [ ] By hand\n')
  await new Promise((done) => setTimeout(done, 400))
  assert.ok(worker!.posts.length > before)
})
test('a file that cannot be read is an error and is not replaced', async () => {
  const folder = await start()
  await mkdir(join(folder, 'reminders.md'), { recursive: true })
  await assert.rejects(worker!.request('add', { texts: ['Milk'] }))
  assert.deepEqual(await readdir(folder), ['reminders.md'])
})
test('switching files reads the new ones and leaves the old as they were; bad paths are not saved', async () => {
  await start()
  const first = await worker!.request('add', { texts: ['Milk'] })
  const other = join(dir, 'My list.md')
  await writeFile(other, '# List\n\n- [ ] Already here !low\n')
  await worker!.request('saveSettings', { tasks: other, notes: join(dir, 'n.md'), ...on })
  await worker!.request('add', { texts: ['New'] })
  assert.equal(await readFile(other, 'utf8'), '# List\n\n- [ ] Already here !low\n- [ ] New\n')
  assert.match(await readFile(first.path, 'utf8'), /Milk/)
  await assert.rejects(worker!.request('saveSettings', { tasks: 'nope.md', notes: '', ...on }), /full path/)
  await assert.rejects(worker!.request('saveSettings', { tasks: other, notes: join(dir, 'MY LIST.md'), ...on }), /a file each/)
  assert.equal((await worker!.request('list')).path, other)
  assert.equal((await worker!.request('settings')).tasks.typed, other)
  assert.deepEqual(worker!.refusals, [])
})
test('notes: long text with emoji lands whole, Windows line breaks stay, and a change elsewhere is a conflict', async () => {
  await start()
  const path = join(dir, 'n.md')
  await writeFile(path, 'one\r\ntwo\r\n')
  await worker!.request('saveSettings', { tasks: join(dir, 't.md'), notes: path, ...on })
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
/** A worker on a file of its own, last checked `ago` ms before now. */
async function due(text: string, ago: number, settings = {}): Promise<string> {
  dir = await mkdtemp(join(tmpdir(), 'reminders-'))
  const file = join(dir, 'a.md')
  await writeFile(file, text)
  worker = await mountWorker(workerModule, { host: mockHost({ results, storage: { checkedAt: Date.now() - ago }, settings: { file, ...settings } }) })
  await worker.request('list')
  return file
}
const stamp = (ms: number): string => {
  const d = new Date(Date.now() + ms - new Date().getTimezoneOffset() * 60_000)
  return d.toISOString().slice(0, 16).replace('T', ' ')
}
const HOUR = 3_600_000
test('a task that came due while Orca was closed is announced once; the status bar counts', async () => {
  await due(`- [ ] Ring mum @${stamp(-HOUR)}\n- [ ] Later @${stamp(HOUR)}\n- [ ] Old @${stamp(-9 * HOUR)}\n- [ ] Held @${stamp(-HOUR)} !hold\n- [x] Done @${stamp(-HOUR)}\n`, 2 * HOUR)
  await worker!.request('list')
  const shown = worker!.host.callsOf('notifications.show') as { title: string; body: string }[]
  assert.equal(shown.length, 1)
  assert.equal(shown[0].title, 'Ring mum')
  assert.deepEqual(worker!.host.callsOf('statusBar.update').map((c) => (c as { text: string }).text), ['2 due'])
  assert.deepEqual(worker!.refusals, [])
})
test('several at once are one notification; both can be turned off', async () => {
  const text = `- [ ] a @${stamp(-HOUR)}\n- [ ] b @${stamp(-HOUR)}\n`
  await due(text, 2 * HOUR)
  assert.deepEqual(worker!.host.callsOf('notifications.show'), [{ title: '2 tasks are due', body: 'a\nb' }])
  await worker!.deactivate()
  await rm(dir, { force: true, recursive: true })
  await due(text, 2 * HOUR, { notify: false, statusBar: false })
  assert.deepEqual(worker!.host.callsOf('notifications.show'), [])
  assert.equal((worker!.host.callsOf('statusBar.update')[0] as { visible: boolean }).visible, false)
})
test('a refused notification never fails the change it came with, and is tried again', async () => {
  let refuse = true
  dir = await mkdtemp(join(tmpdir(), 'reminders-'))
  const file = join(dir, 'a.md')
  await writeFile(file, `- [ ] a @${stamp(-HOUR)}\n`)
  worker = await mountWorker(workerModule, { host: mockHost({ results: { ...results, 'notifications.show': () => { if (refuse) throw new Error('no'); return { delivered: true } } }, storage: { checkedAt: Date.now() - 2 * HOUR }, settings: { file } }) })
  assert.equal((await worker.request('add', { texts: ['b'] })).items.length, 2)
  assert.match(await readFile(file, 'utf8'), /\[ \] b/)
  assert.equal((worker.host.callsOf('statusBar.update')[0] as { text: string }).text, '1 due')
  refuse = false
  const tried = worker.host.callsOf('notifications.show').length
  await worker.request('list')
  await worker.request('list')
  assert.equal(worker.host.callsOf('notifications.show').length, tried + 1, 'once it works, once')
})
