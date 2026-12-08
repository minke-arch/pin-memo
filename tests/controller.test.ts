import { test, expect } from 'claude-code/testing'
import { FOLD_KEY, MemoController, STORE_KEY } from '../hooks/core/controller.ts'

function memory() {
  const data = new Map<string, unknown>()
  return { data, get: async (k: string) => data.get(k), set: async (k: string, v: unknown) => { data.set(k, JSON.parse(JSON.stringify(v))) } }
}

test('two controllers on one store share one list', async () => {
  const storage = memory()
  const a = new MemoController(storage)
  const b = new MemoController(storage)
  await a.run('[ ] shared')
  expect(await b.reload()).toBe(true)
  expect(b.snapshot().document?.items).toEqual([{ id: 1, text: 'shared', checked: false }])
  expect(await b.reload()).toBe(false)
  expect([...storage.data.keys()]).toEqual([STORE_KEY])
})

test('a command reads the latest list first, so another session’s change is kept', async () => {
  const storage = memory()
  const a = new MemoController(storage)
  const b = new MemoController(storage)
  await a.reload()
  await b.reload()
  await a.run('from a')
  await b.run('from b')
  await a.run('check 99').catch(() => undefined)
  expect(a.snapshot().document?.items.map(m => m.text)).toEqual(['from a', 'from b'])
})

test('serializes rapid mutations and keeps state when a write fails', async () => {
  const storage = memory()
  let fail = false
  const c = new MemoController({ get: storage.get, set: async (k, v) => { if (fail) throw new Error('disk full'); await storage.set(k, v) } })
  await c.run('[ ] task')
  await Promise.all([c.run('toggle 1'), c.run('toggle 1'), c.run('other')])
  expect(c.snapshot().document?.items).toEqual([{ id: 1, text: 'task', checked: false }, { id: 2, text: 'other', checked: false }])
  fail = true
  await expect(c.run('check 1')).rejects.toThrow('저장하지 못')
  expect(c.snapshot().document?.items[0]?.checked).toBe(false)
  fail = false
  await c.run('check 1')
  expect(c.snapshot().document?.items[0]?.checked).toBe(true)
})

test('the fold state is saved apart from the list and shared by every controller', async () => {
  const storage = memory()
  const a = new MemoController(storage)
  const b = new MemoController(storage)
  await a.run('task')
  await b.reload()
  expect(b.snapshot().folded).toBe(false)
  await a.setFolded(true)
  expect(a.snapshot().folded).toBe(true)
  expect(await b.reload()).toBe(true)
  expect(b.snapshot().folded).toBe(true)
  expect(storage.data.get(STORE_KEY)).toEqual({ version: 1, nextId: 2, items: [{ id: 1, text: 'task', checked: false }] })
  expect(storage.data.get(FOLD_KEY)).toBe(true)
  let fail = true
  const c = new MemoController({ get: storage.get, set: async (k, v) => { if (fail) throw new Error('disk full'); await storage.set(k, v) } })
  await c.reload()
  await expect(c.setFolded(false)).rejects.toThrow('저장하지 못')
  expect(c.snapshot().folded).toBe(true)
  fail = false
})

test('a failed read keeps the last good list and shows an error', async () => {
  const storage = memory()
  let fail = false
  const c = new MemoController({ get: async k => { if (fail) throw new Error('busy'); return storage.get(k) }, set: storage.set })
  await c.run('kept')
  fail = true
  expect(await c.reload()).toBe(true)
  expect(c.snapshot().document?.items[0]?.text).toBe('kept')
  expect(c.snapshot().error).toContain('불러오지 못')
})

test('a damaged list is only replaced by an explicit clear', async () => {
  const storage = memory()
  storage.data.set(STORE_KEY, { version: 2 })
  const c = new MemoController(storage)
  await c.reload()
  expect(c.snapshot().error).toContain('불러오지 못')
  await expect(c.run('overwrite')).rejects.toThrow('불러오지 못')
  expect(storage.data.get(STORE_KEY)).toEqual({ version: 2 })
  await c.run('clear')
  expect(storage.data.get(STORE_KEY)).toEqual({ version: 1, nextId: 1, items: [] })
  expect(c.snapshot().error).toBeUndefined()
})
