import { assert, test } from 'orca/testing'
import { addTask, addTasks, clearDone, editTask, emptyDeleted, eraseTask, linesOf, parseList, parseText, removeTask, restoreTask, setPriority, setStatus, snooze } from './list'

const FILE = '# Mine\n\nA note.\n\n- [ ] Milk !high\n  - from the corner shop\n* [x] Bank\n\nThe end.\n'
const at = (file: string, n: number) => parseList(file)[n]

test('reads tasks and priorities, ignoring everything else', () => {
  assert.deepEqual(parseList(FILE).map((i) => [i.line, i.text, i.priority, i.status]), [[4, 'Milk', 'high', 'current'], [6, 'Bank', null, 'done']])
})
test('a priority counts anywhere as its own word; #tags and +projects are plain text', () => {
  assert.deepEqual(parseText('!LOW call  mum'), { text: 'call mum', priority: 'low', due: null, hold: false, deleted: false })
  assert.deepEqual(parseText('Wow !highly rated #tag +project'), { text: 'Wow !highly rated #tag +project', priority: null, due: null, hold: false, deleted: false })
  assert.deepEqual(parseText('a !low !high'), { text: 'a', priority: 'high', due: null, hold: false, deleted: false })
})
test('adding goes after the last task and leaves the rest alone', () => {
  assert.equal(addTask('', 'Milk !med'), '# Reminders\n\n- [ ] Milk !med\n')
  assert.equal(addTask('Notes', 'Milk'), 'Notes\n\n- [ ] Milk\n')
  assert.equal(addTask(FILE, '!low Post\nletter'), FILE.replace('* [x] Bank\n', '* [x] Bank\n- [ ] Post letter !low\n'))
  assert.equal(addTask('- [ ] a\n  detail\n- [ ] b\n  detail', 'c'), '- [ ] a\n  detail\n- [ ] b\n  detail\n- [ ] c\n')
  assert.equal(addTask('- [ ] a', 'b'), '- [ ] a\n- [ ] b\n')
  assert.throws(() => addTask('', ' !high '), /Type a task/)
})
test('ticking, editing, priority and deleting touch one line', () => {
  assert.equal(setStatus(FILE, at(FILE, 0), 'done'), FILE.replace('[ ] Milk', '[x] Milk'))
  assert.equal(setStatus(FILE, at(FILE, 1), 'current'), FILE.replace('[x]', '[ ]'))
  assert.equal(editTask(FILE, at(FILE, 0), 'Oat milk'), FILE.replace('Milk !high', 'Oat milk'))
  assert.equal(setPriority(FILE, at(FILE, 0), 'low'), FILE.replace('!high', '!low'))
  assert.equal(setPriority(FILE, at(FILE, 0), null), FILE.replace(' !high', ''))
  assert.equal(eraseTask(FILE, at(FILE, 1)), FILE.replace('* [x] Bank\n', ''))
})
test('Windows line endings survive', () => {
  const file = FILE.replaceAll('\n', '\r\n')
  assert.equal(addTask(setStatus(file, at(file, 0), 'done'), 'New'), addTask(setStatus(FILE, at(FILE, 0), 'done'), 'New').replaceAll('\n', '\r\n'))
})
test('a task that moved is found; one that changed or is ambiguous is refused', () => {
  const milk = at(FILE, 0)
  assert.equal(setStatus(`New top\n${FILE}`, milk, 'done'), `New top\n${FILE.replace('[ ] Milk', '[x] Milk')}`)
  assert.throws(() => removeTask(FILE.replace('Milk', 'Cream'), milk), /changed in the file/)
  assert.throws(() => removeTask(`x\n${milk.raw}\n${milk.raw}`, { line: 0, raw: milk.raw }), /changed in the file/)
})
test('on hold is !hold in the file; finishing a held task drops it, and a new task can start on hold', () => {
  const held = setStatus(FILE, at(FILE, 0), 'hold')
  assert.equal(held, FILE.replace('Milk !high', 'Milk !high !hold'))
  assert.equal(at(held, 0).status, 'hold')
  assert.equal(setStatus(held, at(held, 0), 'current'), FILE)
  assert.equal(setStatus(held, at(held, 0), 'done'), FILE.replace('[ ] Milk', '[x] Milk'))
  assert.equal(at(addTask('', 'Paint !hold'), 0).status, 'hold')
})
test('deleting marks the task; restoring brings it back as it was; only erasing takes it out of the file', () => {
  const file = '- [ ] a !low\n- [ ] b !hold\n- [x] c\n- [x] d\n'
  for (const n of [0, 1, 2]) {
    const gone = removeTask(file, at(file, n))
    assert.equal(at(gone, n).status, 'deleted')
    assert.equal(restoreTask(gone, at(gone, n)), file)
  }
  const cleared = clearDone(file)
  assert.equal(cleared, '- [ ] a !low\n- [ ] b !hold\n- [x] c !deleted\n- [x] d !deleted\n')
  assert.equal(emptyDeleted(cleared), '- [ ] a !low\n- [ ] b !hold\n')
  assert.equal(emptyDeleted(file), file)
})
test('a due time is typed as a day or a clock and kept as a date', () => {
  const now = new Date(2026, 11, 30, 14, 5)
  const file = addTask('', 'Ring @friday 4pm the dentist !high', now)
  assert.equal(file, '# Reminders\n\n- [ ] Ring the dentist @2027-01-01 16:00 !high\n')
  const item = at(file, 0)
  assert.deepEqual([item.text, item.due, item.priority], ['Ring the dentist', '2027-01-01 16:00', 'high'])
  assert.match(snooze(file, item, '1h', now), /@2026-12-30 15:05 !high/)
  assert.throws(() => snooze(file, item, 'whenever', now), /not a time/)
  assert.equal(setStatus(file, item, 'done').includes('@2027-01-01 16:00'), true)
  assert.throws(() => addTask('', '@friday', now), /Type a task/)
})
test('examples inside code blocks are not tasks', () => {
  const file = '```md\n- [ ] example\n```\n- [ ] real\n~~~\n- [x] example\n```\n~~~\n'
  assert.deepEqual(parseList(file).map((i) => i.text), ['real'])
})
test('pasted lines become tasks, without their bullets, and all or none are added', () => {
  assert.deepEqual(linesOf('- [ ] a !low\r\n\n* b\n3. c\n\u2022 d\n - [x] e\n!high\n-5 degrees'), ['a !low', 'b', 'c', 'd', 'e', '-5 degrees'])
  assert.equal(addTasks('- [ ] x\n', ['a', 'b']), '- [ ] x\n- [ ] a\n- [ ] b\n')
  assert.throws(() => addTasks('', ['a', '!low']), /Type a task/)
})
test('deleting for good takes the details below a task, but not a task nested there', () => {
  const file = '- [ ] Bank\n- [ ] Milk !deleted\n  - from the shop\n    today\n  - [ ] oats\n    porridge\n\n  loose\n- [ ] Post !deleted'
  const left = '- [ ] Bank\n  - [ ] oats\n    porridge\n\n  loose\n'
  assert.equal(emptyDeleted(file), left.slice(0, -1))
  assert.equal(eraseTask(eraseTask(file, at(file, 3)), at(file, 1)), left.slice(0, -1))
})
test('code in a sentence does not hide the tasks below it', () => {
  assert.equal(parseList('```npm test``` runs it\n- [ ] Pay rent\n').length, 1)
})
