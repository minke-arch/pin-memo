import type { On } from 'claude-code'
import { test, expect } from 'claude-code/testing'

const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 60, scroll: { offset: 0, bodyRows: 9 }, view: {} }
const START = { cwd: '/repo', surface: 'terminal' as const, isInteractive: true }
function environment(on: On, options: { failWrite?: () => boolean; failInvalidate?: boolean; other?: boolean; now?: () => number } = {}) {
  const data = new Map<string, unknown>()
  on('store.get', (_$, e) => ({ value: data.get(e.key) }))
  on('store.set', (_$, e) => {
    if (options.failWrite?.()) throw new Error('disk full')
    data.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: undefined }
  })
  on('ui.invalidate', () => { if (options.failInvalidate) throw new Error('no UI'); return { value: undefined } })
  // The timer on the title line reads the time.
  on('clock.now', () => ({ value: options.now?.() ?? 1_000_000 }))
  on('session.start', () => ({ cwd: '/repo' }))
  on('ui.render', { component: 'AbovePrompt' }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    return options.other ? Box({ key: 'other', children: Text({ children: 'other mod' }) }) : Box({})
  })
  return data
}

test('registers pin and renders clickable todos on terminal and desktop', async ($, on) => {
  environment(on)
  const commands: string[] = []
  on('command.register', (_$, e) => { commands.push(e.name); return { value: { command: e.name } } })
  await $.session.start(START)
  expect(commands).toContain('m')
  expect((await $.command.run({ command: 'm', args: '배포 확인' } as never)).text).toContain('고정')
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'pin-memo', surface, component: 'AbovePrompt', props: BAND })
    // The name alone, no count.
    expect((await ui.find({ key: 'pin-title' }))?.text).toContain('Pin-Memo')
    expect((await ui.find({ key: 'pin-title' }))?.text).not.toMatch(/Pin-Memo\s*\d/)
    // A bullet, no number and no checkbox; no "(완료 n)" on the title.
    expect((await ui.find({ key: 'pin-row-1' }))?.text).toContain('> 배포 확인')
    expect(await ui.find({ key: 'pin-check-1' })).toBeUndefined()
    expect((await ui.find({ key: 'pin-title' }))?.text).not.toContain('완료')
    await ui.unmount()
  }
})

test('⧉ copies the full text on the surface pressed, on terminal and desktop', async ($, on) => {
  environment(on)
  const copies: { text: string; surface?: string }[] = []
  on('ui.copy', (_$, e) => { copies.push({ text: e.text, surface: e.surface }); return { value: { isCopied: true } } })
  const toasts: string[] = []
  on('ui.toast', (_$, e) => { toasts.push(e.text); return { value: undefined } })
  await $.session.start(START)
  await $.command.run({ command: 'm', args: '여러 줄\n메모' } as never)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'pin-memo', surface, component: 'AbovePrompt', props: BAND })
    expect((await ui.find({ key: 'pin-copy-1' }))?.text).toBe('⧉')
    await ui.press({ key: 'pin-copy-1' })
    expect(copies.at(-1)).toEqual({ text: '여러 줄\n메모', surface })
    expect(toasts.at(-1)).toContain('복사')
    // Copying changes nothing in the list.
    expect((await $.command.run({ command: 'm', args: 'list' } as never)).text).toBe('1 여러 줄\n메모')
    await ui.unmount()
  }
})

test('✕ on the last memo restarts numbering at 1, on terminal and desktop', async ($, on) => {
  environment(on)
  await $.session.start(START)
  for (const surface of ['terminal', 'desktop'] as const) {
    await $.command.run({ command: 'm', args: 'clear' } as never)
    for (const args of ['a', 'b', 'c']) await $.command.run({ command: 'm', args } as never)
    await $.command.run({ command: 'm', args: 'toggle 9' } as never).catch(() => undefined)
    const ui = await $.ui.mount({ plugin: 'pin-memo', surface, component: 'AbovePrompt', props: BAND })
    await ui.press({ key: 'pin-del-1' })
    await ui.press({ key: 'pin-del-2' })
    // Two memos gone, one left: numbering carries on.
    expect((await $.command.run({ command: 'm', args: 'd' } as never)).text).toBe('메모 #4 고정')
    await ui.redraw()
    await ui.press({ key: 'pin-del-3' })
    await ui.press({ key: 'pin-del-4' })
    // The list is empty now, so the next memo is #1.
    expect((await $.command.run({ command: 'm', args: 'e' } as never)).text).toBe('메모 #1 고정')
    await ui.unmount()
  }
})

test('✎ turns the row into a field: Enter or ✓ saves, ✕ cancels; ✕ on a row deletes, on terminal and desktop', async ($, on) => {
  environment(on)
  await $.session.start(START)
  for (const surface of ['terminal', 'desktop'] as const) {
    await $.command.run({ command: 'm', args: 'clear' } as never)
    await $.command.run({ command: 'm', args: '첫째  할 일\n둘째 줄' } as never)
    await $.command.run({ command: 'm', args: '지울 것' } as never)
    const ui = await $.ui.mount({ plugin: 'pin-memo', surface, component: 'AbovePrompt', props: BAND })
    expect((await ui.find({ key: 'pin-edit-1' }))?.text).toBe('✎')
    await ui.press({ key: 'pin-edit-1' })
    await ui.redraw()
    // The field holds the stored text, not the shortened one-line display.
    expect(((await ui.find({ key: 'pin-edit-input-1' }))?.props as { value?: string }).value).toBe('첫째  할 일\n둘째 줄')
    // The field reaches ✓: the whole row but the bullet, ✓ ✕ and the gaps.
    expect(((await ui.find({ key: 'pin-edit-box-1' }))?.props as { width?: number }).width ?? 0).toBeGreaterThan(30)
    await ui.press({ key: 'pin-cancel-1' })
    await ui.redraw()
    expect(await ui.find({ key: 'pin-edit-input-1' })).toBeUndefined()
    expect((await $.command.run({ command: 'm', args: 'list' } as never)).text).toContain('첫째  할 일')
    // Enter saves what was typed, as written.
    await ui.press({ key: 'pin-edit-1' })
    await ui.redraw()
    await $.ui.input({ plugin: 'pin-memo', key: 'pin-edit-input-1', text: 'clear', surface } as never)
    await ui.redraw()
    expect(await ui.find({ key: 'pin-edit-input-1' })).toBeUndefined()
    // ✓ saves the typed text too.
    await ui.press({ key: 'pin-edit-2' })
    await ui.redraw()
    await $.ui.input({ plugin: 'pin-memo', key: 'pin-edit-input-2', text: '고친 것', kind: 'change', surface } as never)
    await ui.press({ key: 'pin-save-2' })
    expect((await $.command.run({ command: 'm', args: 'list' } as never)).text).toBe('1 clear\n2 고친 것')
    await ui.redraw()
    await ui.press({ key: 'pin-del-2' })
    expect((await $.command.run({ command: 'm', args: 'list' } as never)).text).toBe('1 clear')
    await ui.redraw()
    expect(await ui.find({ key: 'pin-row-2' })).toBeUndefined()
    await ui.unmount()
  }
})

test('the field under the memos adds what is typed on Enter, command words included, and starts empty again', async ($, on) => {
  const data = environment(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  // With no memos the band still shows, so the first one can be added here.
  expect((await ui.find({ key: 'pin-title' }))?.text).toContain('Pin-Memo')
  await $.ui.input({ plugin: 'pin-memo', key: 'pin-add-input-0', text: '장보기' } as never)
  await ui.redraw()
  expect((await ui.find({ key: 'pin-row-1' }))?.text).toContain('> 장보기')
  // The field is drawn anew, empty.
  expect(await ui.find({ key: 'pin-add-input-0' })).toBeUndefined()
  expect(((await ui.find({ key: 'pin-add-input-1' }))?.props as { value?: string }).value).toBe('')
  await $.ui.input({ plugin: 'pin-memo', key: 'pin-add-input-1', text: 'clear' } as never)
  await ui.redraw()
  await $.ui.input({ plugin: 'pin-memo', key: 'pin-add-input-2', text: '   ' } as never)
  expect((data.get('pin-memo:global') as { items: { text: string }[] }).items.map(m => m.text)).toEqual(['장보기', 'clear'])
})

test('a long memo is cut short so all its buttons stay inside the band, on terminal and desktop', async ($, on) => {
  environment(on)
  await $.session.start(START)
  await $.command.run({ command: 'm', args: '하나둘 셋'.repeat(20) } as never)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'pin-memo', surface, component: 'AbovePrompt', props: BAND })
    for (const key of ['pin-copy-1', 'pin-edit-1', 'pin-del-1']) expect(await ui.find({ key })).toBeDefined()
    const text = (await ui.find({ key: 'pin-text-1' }))?.text ?? ''
    expect(text.endsWith('…')).toBe(true)
    // Bullet + memo + the buttons (room kept for all five) and their gaps fit the band's width (60; no border).
    expect(text.length + ' ↑ ↓ ⧉ ✎ ✕'.length).toBeLessThanOrEqual(60)
    expect((await ui.find({ key: 'pin-memo' }))?.props).not.toHaveProperty('borderStyle', 'round')
    await ui.unmount()
  }
})

test('위치변경 shows ↑ ↓ after ✕ on each row (none past the ends); they move the memo; 완료 hides them, on terminal and desktop', async ($, on) => {
  environment(on)
  await $.session.start(START)
  await $.command.run({ command: 'm', args: 'clear' } as never)
  await $.command.run({ command: 'm', args: '첫째' } as never)
  // One memo: nothing to arrange, no button.
  let ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  expect(await ui.find({ key: 'pin-arrange' })).toBeUndefined()
  await ui.unmount()
  for (const text of ['둘째', '셋째']) await $.command.run({ command: 'm', args: text } as never)
  for (const surface of ['terminal', 'desktop'] as const) {
    ui = await $.ui.mount({ plugin: 'pin-memo', surface, component: 'AbovePrompt', props: BAND })
    // The button sits right of the add field; the arrows wait for it.
    const title = JSON.stringify(await ui.find({ key: 'pin-title' }))
    expect(title.indexOf('pin-add')).toBeLessThan(title.indexOf('pin-arrange'))
    expect((await ui.find({ key: 'pin-arrange' }))?.text).toBe('위치변경')
    // Bordered on the desktop app only.
    expect(((await ui.find({ key: 'pin-arrange-box' }))?.props as { borderStyle?: string }).borderStyle).toBe(surface === 'desktop' ? 'round' : undefined)
    // No padding above or below it, so the title line keeps its height.
    expect(((await ui.find({ key: 'pin-arrange-box' }))?.props as { paddingY?: number }).paddingY).toBe(0)
    expect(await ui.find({ key: 'pin-down-1' })).toBeUndefined()
    await ui.press({ key: 'pin-arrange' })
    await ui.redraw()
    expect((await ui.find({ key: 'pin-arrange' }))?.text).toBe('완료')
    expect(await ui.find({ key: 'pin-up-1' })).toBeUndefined()
    expect(await ui.find({ key: 'pin-down-1' })).toBeDefined()
    expect(await ui.find({ key: 'pin-up-3' })).toBeDefined()
    expect(await ui.find({ key: 'pin-down-3' })).toBeUndefined()
    // The arrows come after ✕.
    const row = JSON.stringify(await ui.find({ key: 'pin-row-2' }))
    expect(row.indexOf('pin-del-2')).toBeLessThan(row.indexOf('pin-up-2'))
    expect(row.indexOf('pin-up-2')).toBeLessThan(row.indexOf('pin-down-2'))
    await ui.press({ key: 'pin-arrange' })
    await ui.redraw()
    expect((await ui.find({ key: 'pin-arrange' }))?.text).toBe('위치변경')
    expect(await ui.find({ key: 'pin-down-1' })).toBeUndefined()
    await ui.unmount()
  }
  ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  await ui.press({ key: 'pin-arrange' })
  await ui.redraw()
  await ui.press({ key: 'pin-down-1' })
  await ui.redraw()
  expect((await $.command.run({ command: 'm', args: 'list' } as never)).text).toBe('2 둘째\n1 첫째\n3 셋째')
  await ui.press({ key: 'pin-up-3' })
  await ui.redraw()
  expect((await $.command.run({ command: 'm', args: 'list' } as never)).text).toBe('2 둘째\n3 셋째\n1 첫째')
  // Now last, 1 has no ↓; 2 leads and has no ↑.
  expect(await ui.find({ key: 'pin-down-1' })).toBeUndefined()
  expect(await ui.find({ key: 'pin-up-2' })).toBeUndefined()
  // Folding ends arranging.
  await ui.press({ key: 'pin-fold' })
  await ui.redraw()
  expect(await ui.find({ key: 'pin-arrange' })).toBeUndefined()
  await ui.press({ key: 'pin-fold' })
  await ui.redraw()
  expect((await ui.find({ key: 'pin-arrange' }))?.text).toBe('위치변경')
  await ui.unmount()
})

test('🔽 folds the band to its title line and 🔼 opens it again, on terminal and desktop', async ($, on) => {
  const data = environment(on)
  await $.session.start(START)
  await $.command.run({ command: 'm', args: 'clear' } as never)
  await $.command.run({ command: 'm', args: '첫째' } as never)
  await $.command.run({ command: 'm', args: '[x] 둘째' } as never)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'pin-memo', surface, component: 'AbovePrompt', props: BAND })
    expect((await ui.find({ key: 'pin-fold' }))?.text).toBe('🔽')
    // The button leads the title, in place of a pin; the timer's ⏲ sits at the right end.
    expect((await ui.find({ key: 'pin-title' }))?.text).toMatch(/^\s*🔽\s*Pin-Memo/)
    expect((await ui.find({ key: 'pin-title' }))?.text?.trimEnd().endsWith('⏲')).toBe(true)
    expect(await ui.find({ key: 'pin-row-1' })).toBeDefined()
    await ui.press({ key: 'pin-fold' })
    await ui.redraw()
    // Folded: the title with its counts stays, the rows and their buttons go.
    expect((await ui.find({ key: 'pin-fold' }))?.text).toBe('🔼')
    expect((await ui.find({ key: 'pin-title' }))?.text).toContain('Pin-Memo')
    expect(await ui.find({ key: 'pin-add' })).toBeDefined()
    expect(await ui.find({ key: 'pin-row-1' })).toBeUndefined()
    expect(await ui.find({ key: 'pin-del-2' })).toBeUndefined()
    expect(data.get('pin-memo:folded')).toBe(true)
    // Folding changes nothing in the list.
    expect((await $.command.run({ command: 'm', args: 'list' } as never)).text).toBe('1 첫째\n2 둘째')
    await ui.press({ key: 'pin-fold' })
    await ui.redraw()
    expect((await ui.find({ key: 'pin-fold' }))?.text).toBe('🔽')
    expect(await ui.find({ key: 'pin-row-2' })).toBeDefined()
    expect(data.get('pin-memo:folded')).toBe(false)
    await ui.unmount()
  }
})

test('/m 접기 and /m 펼치기 fold and open the band; other words after them are todos', async ($, on) => {
  environment(on)
  await $.session.start(START)
  await $.command.run({ command: 'm', args: '할 일' } as never)
  const ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await $.command.run({ command: 'm', args: '접기' } as never)).text).toContain('접었습니다')
  await ui.redraw()
  expect(await ui.find({ key: 'pin-row-1' })).toBeUndefined()
  // Adding while folded keeps it folded; the count on the title still grows.
  expect((await $.command.run({ command: 'm', args: '접기 전에 할 일' } as never)).text).toBe('메모 #2 고정')
  await ui.redraw()
  expect((await ui.find({ key: 'pin-title' }))?.text).toContain('Pin-Memo')
  expect((await $.command.run({ command: 'm', args: '펼치기' } as never)).text).toContain('펼쳤습니다')
  await ui.redraw()
  expect(await ui.find({ key: 'pin-row-2' })).toBeDefined()
})

test('the fold state is shared: another session folding shows up at the next turn', async ($, on) => {
  const data = environment(on)
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  await $.session.start(START)
  await $.command.run({ command: 'm', args: 'mine' } as never)
  const ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await ui.find({ key: 'pin-row-1' })).toBeDefined()
  data.set('pin-memo:folded', true)
  await $.turn.start({ text: 'hello', turnId: 't1' })
  await ui.redraw()
  expect(await ui.find({ key: 'pin-row-1' })).toBeUndefined()
  expect((await ui.find({ key: 'pin-fold' }))?.text).toBe('🔼')
})

test('a row too narrow for the buttons still shows its text', async ($, on) => {
  environment(on)
  await $.session.start(START)
  await $.command.run({ command: 'm', args: 'abc' } as never)
  const ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'terminal', component: 'AbovePrompt', props: { ...BAND, bodyColumns: 12 } })
  expect(await ui.find({ key: 'pin-del-1' })).toBeUndefined()
  expect((await ui.find({ key: 'pin-row-1' }))?.text).toBe('> abc')
})

test('preserves downstream tree and yields band to surveys', async ($, on) => {
  environment(on, { other: true })
  await $.session.start(START)
  await $.command.run({ command: 'm', args: 'memo' } as never)
  const ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await ui.find({ key: 'other' }))?.text).toBe('other mod')
  expect(await ui.find({ key: 'pin-title' })).toBeDefined()
  await ui.redraw({ ...BAND, hasSurvey: true })
  expect(await ui.find({ key: 'pin-title' })).toBeUndefined()
  expect((await ui.find({ key: 'other' }))?.text).toBe('other mod')
})

test('one list is shared by new sessions, /clear and other folders', async ($, on) => {
  environment(on)
  on('session.end', () => ({ sessionId: 'old' }))
  await $.session.start(START)
  await $.command.run({ command: 'm', args: 'saved' } as never)
  await $.session.end({ reason: 'clear', sessionId: 'old', resume: { id: 'old' } } as never)
  await $.session.start({ ...START, cwd: '/somewhere/else' })
  expect((await $.command.run({ command: 'm', args: 'list' } as never)).text).toContain('saved')
})

test('a change written by another session shows up at the next turn', async ($, on) => {
  const data = environment(on)
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  await $.session.start(START)
  await $.command.run({ command: 'm', args: 'mine' } as never)
  const ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await ui.find({ text: /elsewhere/ })).toBeUndefined()
  data.set('pin-memo:global', { version: 1, nextId: 3, items: [{ id: 1, text: 'mine', checked: null }, { id: 2, text: 'elsewhere', checked: null }] })
  await $.turn.start({ text: 'hello', turnId: 't1' })
  await ui.redraw()
  expect(await ui.find({ text: /elsewhere/ })).toBeDefined()
})

test('failed write keeps previous checkbox and returns error; invalidation failure does not lose notes', async ($, on) => {
  let fail = false
  environment(on, { failWrite: () => fail, failInvalidate: true })
  await $.session.start(START)
  await $.command.run({ command: 'm', args: '[ ] safe' } as never)
  fail = true
  expect((await $.command.run({ command: 'm', args: 'check 1' } as never)).text).toContain('저장하지 못')
  expect((await $.command.run({ command: 'm', args: 'list' } as never)).text).toContain('safe')
  fail = false
  expect((await $.command.run({ command: 'm', args: 'check 1' } as never)).text).toContain('변경')
})

test('rapid concurrent pin commands all persist instead of cancelling each other', async ($, on) => {
  environment(on)
  await $.session.start(START)
  const results = await Promise.all(['first', 'second', 'third'].map(args => $.command.run({ command: 'm', args } as never)))
  for (const result of results) expect(result.text).toContain('고정')
  const list = (await $.command.run({ command: 'm', args: 'list' } as never)).text
  expect(list).toContain('first')
  expect(list).toContain('second')
  expect(list).toContain('third')
})

test('a damaged saved document is shown as an error and cleared only explicitly', async ($, on) => {
  // Only the shared list is damaged; the fold state and the timer read as empty.
  let value: unknown = { version: 2 }
  on('store.get', (_$, e) => ({ value: e.key === 'pin-memo:global' ? value : undefined }))
  on('store.set', (_$, e) => { if (e.key === 'pin-memo:global') value = e.value; return { value: undefined } })
  on('session.start', () => ({ cwd: '/repo' }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.render', { component: 'AbovePrompt' }, async ($, e) => $.ui.resolve(e).Box({}))
  await $.session.start(START)
  const ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await ui.find({ key: 'pin-error' }))?.text).toContain('불러오지 못')
  expect((await $.command.run({ command: 'm', args: 'accidental overwrite' } as never)).text).toContain('불러오지 못')
  expect(value).toEqual({ version: 2 })
  await $.command.run({ command: 'm', args: 'clear' } as never)
  expect(value).toEqual({ version: 1, nextId: 1, items: [] })
  await ui.redraw()
  // The band stays, empty, with its field to add a memo.
  expect(await ui.find({ key: 'pin-error' })).toBeUndefined()
  expect(await ui.find({ key: 'pin-add' })).toBeDefined()
})

test('turn lifecycle observations preserve downstream inputs and answers', async ($, on) => {
  environment(on)
  let calls = 0
  on('turn.start', (_$, e) => { calls++; expect(e.text).toBe('unchanged prompt'); return { turnId: e.turnId } })
  await $.session.start(START)
  expect(await $.turn.start({ text: 'unchanged prompt', turnId: 't1' })).toEqual({ turnId: 't1' })
  expect(calls).toBe(1)
})

test('downstream turn errors propagate without a second execution', async ($, on) => {
  environment(on)
  let turns = 0
  on('turn.start', () => { turns++; throw new Error('downstream failed') })
  await $.session.start(START)
  await expect($.turn.start({ text: 'test', turnId: 't1' })).rejects.toThrow()
  expect(turns).toBe(1)
})
