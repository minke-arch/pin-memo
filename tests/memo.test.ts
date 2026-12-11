import { test, expect } from 'claude-code/testing'
import { emptyDocument, decodeDocument, execute, removeItem, moveItem } from '../hooks/core/memo.ts'

const run = (args: string) => execute(emptyDocument(), args).document

test('every new memo is a todo, unchecked unless marked [x], preserving multiline Unicode', () => {
  expect(run('  한글\nsecond  ').items).toEqual([{ id: 1, text: '한글\nsecond', checked: false }])
  expect(run('- [ ] 배포').items[0]).toEqual({ id: 1, text: '배포', checked: false })
  expect(run('[X] done').items[0]?.checked).toBe(true)
  expect(run('[] 할일').items[0]).toEqual({ id: 1, text: '할일', checked: false })
  expect(run('- [] 할일').items[0]?.checked).toBe(false)
  // No `add`: a command word that is not in a command's exact shape is just a todo.
  expect(run('clear 책상').items[0]?.text).toBe('clear 책상')
  expect(run('list 정리').items[0]?.text).toBe('list 정리')
  expect(run('edit 문서').items[0]?.text).toBe('edit 문서')
  expect(run('toggle 2 more').items[0]?.text).toBe('toggle 2 more')
  expect(run('add 장보기').items[0]?.text).toBe('add 장보기')
  expect(run('\x1b[31mred\x1b[0m\x07').items[0]?.text).toBe('red')
})

test('edits kind, checks idempotently, toggles and removes without mutating previous state', () => {
  const a = run('[ ] test')
  const b = execute(a, 'check 1').document
  expect(a.items[0]?.checked).toBe(false)
  expect(execute(b, 'check 1').changed).toBe(false)
  expect(execute(b, 'uncheck 1').document.items[0]?.checked).toBe(false)
  expect(execute(b, 'toggle 1').document.items[0]?.checked).toBe(false)
  // An edit keeps the checkbox state unless the new text carries a marker.
  expect(execute(b, 'edit 1 hello').document.items[0]).toEqual({ id: 1, text: 'hello', checked: true })
  expect(execute(b, 'edit 1 [ ] hello').document.items[0]?.checked).toBe(false)
  expect(execute(a, 'edit 1 [x] hello').document.items[0]?.checked).toBe(true)
  expect(execute(b, 'edit 1 - [ ] new').document.items[0]?.text).toBe('new')
  // Deleting is the ✕ button (removeItem), not a command.
  // Deleting the last memo empties the list like clear: numbering restarts at 1.
  const removed = removeItem(b, 1)
  expect(removed.document).toEqual({ version: 1, nextId: 1, items: [] })
  expect(removed.text).toContain('1번부터')
  expect(b.items.length).toBe(1)
  expect(() => removeItem(b, 99)).toThrow('#99')
  expect(execute(removed.document, 'next').document.items[0]?.id).toBe(1)
  // Deleting one of several keeps numbering going, so ids are never reused while the list has memos.
  const two = execute(b, 'second').document
  const kept = removeItem(two, 1).document
  expect(kept.nextId).toBe(3)
  expect(execute(kept, 'third').document.items.map(m => m.id)).toEqual([2, 3])
  // Local change: clear restarts numbering at 1; clearing an empty list that still counts from 2 is a change.
  const cleared = execute(b, 'clear')
  expect(cleared.document.nextId).toBe(1)
  expect(execute(cleared.document, 'next').document.items[0]?.id).toBe(1)
  expect(execute({ version: 1, nextId: 5, items: [] }, 'clear').changed).toBe(true)
  expect(execute(cleared.document, 'clear').changed).toBe(false)
})

test('lists all content and rejects invalid command arguments without mutation', () => {
  const doc = run('one\ntwo')
  expect(execute(doc, '').text).toContain('one\ntwo')
  expect(execute(doc, 'list').changed).toBe(false)
  expect(execute(doc, 'help').text).toContain('/m ')
  expect(execute(doc, 'list').text).toBe('1 one\ntwo')
  expect(execute(doc, 'toggle 1').document.items[0]?.checked).toBe(true)
  // `remove` is no longer a command: "/m remove 1" is an ordinary todo.
  expect(execute(doc, 'remove 1').document.items).toEqual([{ id: 1, text: 'one\ntwo', checked: false }, { id: 2, text: 'remove 1', checked: false }])
  for (const args of ['[ ]', '[]', '\x07', 'toggle 2', 'check 9', 'check 0', 'edit 9 x']) {
    expect(() => execute(doc, args)).toThrow()
  }
  expect(() => execute(doc, 'edit 1')).toThrow('고칠 내용')
  expect(doc.items).toEqual([{ id: 1, text: 'one\ntwo', checked: false }])
})

test('enforces limits in Unicode code points and item count', () => {
  expect(run('😀'.repeat(2000)).items[0]?.text.length).toBe(4000)
  expect(() => run('😀'.repeat(2001))).toThrow()
  let doc = emptyDocument()
  for (let i = 0; i < 10; i++) doc = execute(doc, `memo ${i}`).document
  expect(() => execute(doc, 'overflow')).toThrow('최대 10개')
  expect(execute(doc, 'edit 1 changed').document.items.length).toBe(10)
  // A list saved before the limit, with more than 10, still loads and can be fixed or emptied.
  const old = decodeDocument({ version: 1, nextId: 31, items: Array.from({ length: 30 }, (_, i) => ({ id: i + 1, text: `old ${i}`, checked: false })) })
  expect(old.items.length).toBe(30)
  expect(() => execute(old, 'more')).toThrow('최대 10개')
  expect(execute(old, 'edit 3 fixed').document.items[2]?.text).toBe('fixed')
})

test('validates restored documents and prevents ambiguous or unsupported state', () => {
  expect(decodeDocument(undefined)).toEqual({ version: 1, nextId: 1, items: [] })
  const valid = { version: 1, nextId: 4, items: [{ id: 3, text: 'memo', checked: null }] }
  // A plain memo saved by the earlier version comes back as an unchecked todo.
  expect(decodeDocument(valid)).toEqual({ ...valid, items: [{ id: 3, text: 'memo', checked: false }] })
  const todo = { version: 1, nextId: 4, items: [{ id: 3, text: 'memo', checked: true }] }
  expect(decodeDocument(todo)).toEqual(todo)
  for (const bad of [null, {}, { ...valid, version: 2 }, { ...valid, nextId: 3 }, { ...valid, items: [valid.items[0], valid.items[0]] }, { ...valid, items: [{ id: 3, text: '', checked: null }] }, { ...valid, items: [{ id: 3, text: 'x', checked: 'yes' }] }, { ...valid, items: [{ id: 3, text: '\x1b[31mred', checked: null }] }]) {
    expect(() => decodeDocument(bad)).toThrow()
  }
})

test('moveItem swaps a memo with its neighbour and leaves the ends as they are', () => {
  const doc = { version: 1 as const, nextId: 4, items: [1, 2, 3].map(id => ({ id, text: `m${id}`, checked: false })) }
  expect(moveItem(doc, 2, -1).document.items.map(m => m.id)).toEqual([2, 1, 3])
  expect(moveItem(doc, 2, 1).document.items.map(m => m.id)).toEqual([1, 3, 2])
  expect(moveItem(doc, 1, -1).changed).toBe(false)
  expect(moveItem(doc, 3, 1).changed).toBe(false)
  expect(() => moveItem(doc, 9, 1)).toThrow()
})
