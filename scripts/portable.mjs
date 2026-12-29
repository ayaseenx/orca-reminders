// Runs the worker on this system's real files, without Orca: node scripts/portable.mjs [folder for temporary files]
// Needs Node 24 or newer. CI runs it on Windows, macOS and Linux.
import assert from 'node:assert/strict'
import { mkdtemp, open, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

registerHooks({ resolve: (name, context, next) => next(/^\.\.?\/.*(?<!\.ts)$/.test(name) ? `${name}.ts` : name, context) })
const worker = await import('../src/worker.ts')

const dir = await mkdtemp(join(resolve(process.argv[2] ?? tmpdir()), 'reminders-'))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
try {
  const tasks = join(dir, 'My lists', 'Tâches.md')
  const settings = { file: `"${tasks}"`, notes: join(dir, 'notes.md') }
  const store = {}
  const handlers = {}
  const calls = []
  let posts = 0
  worker.default({
    panels: { handle: (name, run) => (handlers[name] = run), post: () => posts++ },
    settings: { get: async (key) => settings[key], set: async (key, value) => void (settings[key] = value), onDidChange() {} },
    storage: { get: async (key) => store[key], set: async (key, value) => void (store[key] = value) },
    host: { has: () => true, call: async (name, input) => void calls.push([name, input]) },
    log: (line) => calls.push(['log', line])
  })
  const ask = (name, input) => handlers[name](input)

  assert.equal((await ask('list')).exists, false)
  await Promise.all(['a !low', 'b !high', 'c @2h'].map((text) => ask('add', { texts: [text] })))
  let view = await ask('list')
  assert.deepEqual(view.items.map((i) => i.text), ['a', 'b', 'c'])
  assert.deepEqual(await readdir(join(dir, 'My lists')), ['Tâches.md'], 'no temporary file is left')

  // Changed outside, with Windows line breaks: noticed, and kept.
  await wait(500)
  const before = posts
  await writeFile(tasks, '- [ ] by hand\r\n')
  await wait(1500)
  console.log(`${process.platform}: outside changes ${posts > before ? 'are noticed at once' : 'are NOT watched here; the next look finds them'}`)
  view = await ask('list')
  await ask('status', { line: 0, raw: view.items[0].raw, status: 'done' })
  assert.equal(await readFile(tasks, 'utf8'), '- [x] by hand\r\n')

  // Open in another program while saving.
  const held = await open(tasks, 'r')
  setTimeout(() => void held.close(), 120)
  await ask('add', { texts: ['while open'] })
  assert.match(await readFile(tasks, 'utf8'), /while open\r\n$/)

  await assert.rejects(ask('saveSettings', { tasks: 'a.md', notes: '', notify: true, statusBar: true }), /full path/)
  await assert.rejects(ask('saveSettings', { tasks, notes: tasks.toUpperCase().replace(/MD$/, 'md'), notify: true, statusBar: true }), /file each/)
  assert.deepEqual(calls.filter(([name]) => name === 'log'), [])
  await worker.deactivate()
  console.log(`${process.platform}: ok`)
} finally {
  await rm(dir, { recursive: true, force: true })
}
