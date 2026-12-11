import type { On } from 'claude-code'
import { test, expect } from 'claude-code/testing'
import { TIMER_KEY } from '../hooks/core/controller.ts'

const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 70, scroll: { offset: 0, bodyRows: 9 }, view: {} }
const START = { cwd: '/repo', surface: 'desktop' as const, isInteractive: true }
function environment(on: On, data: Map<string, unknown>, clock: { now: number }) {
  on('store.get', (_$, e) => ({ value: data.get(e.key) }))
  on('store.set', (_$, e) => { data.set(e.key, JSON.parse(JSON.stringify(e.value))); return { value: undefined } })
  on('ui.invalidate', () => ({ value: undefined }))
  on('clock.now', () => ({ value: clock.now }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('session.start', () => ({ cwd: '/repo' }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('ui.render', { component: 'AbovePrompt' }, async ($, e) => $.ui.resolve(e).Box({}))
}
const width = async (ui: { find(q: { key: string }): Promise<{ props?: unknown } | undefined> }, key: string) =>
  ((await ui.find({ key }))?.props as { width?: number } | undefined)?.width

test('/m 타이머 starts a countdown on the title line, pauses, ends with ⏰ and clears with ✓', async ($, on) => {
  const data = new Map<string, unknown>()
  const clock = { now: 1_000_000 }
  environment(on, data, clock)
  const toasts: string[] = []
  on('ui.toast', (_$, e) => { toasts.push(String((e as { text?: unknown }).text ?? e)); return { value: undefined } })
  await $.session.start(START)
  expect((await $.command.run({ command: 'm', args: '타이머 1:00' } as never)).text).toContain('1분 타이머')
  // Not a length: added as a todo, as before.
  expect((await $.command.run({ command: 'm', args: '타이머 사기' } as never)).text).toContain('고정')
  const ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  // On the title line, with no row of its own.
  expect((await ui.find({ key: 'pin-title' }))?.text).toContain('01:00')
  clock.now += 30_000
  await ui.redraw()
  expect((await ui.find({ key: 'pin-timer' }))?.text).toContain('00:30')
  await ui.press({ key: 'pin-timer-toggle' })
  clock.now += 100_000
  await ui.redraw()
  expect((await ui.find({ key: 'pin-timer' }))?.text).toContain('00:30')
  // Folded, it stays on the title line.
  await ui.press({ key: 'pin-fold' })
  await ui.redraw()
  expect((await ui.find({ key: 'pin-timer' }))?.text).toContain('00:30')
  expect((await $.command.run({ command: 'm', args: '타이머' } as never)).text).toContain('다시 시작')
  clock.now += 31_000
  await $.turn.start({ text: 'x', turnId: 't1' })
  await ui.redraw()
  expect((await ui.find({ key: 'pin-timer' }))?.text).toContain('⏰ 끝')
  expect((data.get(TIMER_KEY) as { notified: boolean }).notified).toBe(true)
  expect(toasts.join('\n')).toContain('타이머가 끝났어요')
  await ui.press({ key: 'pin-timer-ack' })
  await ui.redraw()
  expect(await ui.find({ key: 'pin-timer-ack' })).toBeUndefined()
  expect(await ui.find({ key: 'pin-timer-open' })).toBeDefined()
  expect((await $.command.run({ command: 'm', args: '타이머 99시간' } as never)).text).toContain('최대 24시간')
})

test('⏲ opens a field: type a length, then ▶ or Enter starts it; ✕ closes it', async ($, on) => {
  const data = new Map<string, unknown>()
  const clock = { now: 1_000_000 }
  environment(on, data, clock)
  const toasts: string[] = []
  on('ui.toast', (_$, e) => { toasts.push(String((e as { text?: unknown }).text ?? e)); return { value: undefined } })
  await $.session.start(START)
  await $.command.run({ command: 'm', args: '할 일' } as never)
  const ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  expect(await ui.find({ key: 'pin-timer-input' })).toBeUndefined()
  await ui.press({ key: 'pin-timer-open' })
  await ui.redraw()
  expect(await ui.find({ key: 'pin-timer-input' })).toBeDefined()
  await ui.press({ key: 'pin-timer-cancel' })
  await ui.redraw()
  expect(await ui.find({ key: 'pin-timer-input' })).toBeUndefined()
  // Typed, then ▶.
  await ui.press({ key: 'pin-timer-open' })
  await ui.redraw()
  await $.ui.input({ plugin: 'pin-memo', key: 'pin-timer-input', text: '2', kind: 'change' } as never)
  await ui.press({ key: 'pin-timer-start' })
  await ui.redraw()
  expect((data.get(TIMER_KEY) as { duration: number }).duration).toBe(120_000)
  expect((await ui.find({ key: 'pin-timer' }))?.text).toContain('02:00')
  expect(await ui.find({ key: 'pin-timer-input' })).toBeUndefined()
  // Enter in the field starts it too; a length it cannot read keeps the field open with a note.
  await ui.press({ key: 'pin-timer-reset' })
  await ui.redraw()
  await ui.press({ key: 'pin-timer-open' })
  await ui.redraw()
  await $.ui.input({ plugin: 'pin-memo', key: 'pin-timer-input', text: '사과' } as never)
  expect(toasts.join('\n')).toContain('알아듣지 못했어요')
  await $.ui.input({ plugin: 'pin-memo', key: 'pin-timer-input', text: '1:30' } as never)
  await ui.redraw()
  expect((data.get(TIMER_KEY) as { duration: number }).duration).toBe(90_000)
  // Empty starts the default 25 minutes.
  await ui.press({ key: 'pin-timer-reset' })
  await ui.redraw()
  await ui.press({ key: 'pin-timer-open' })
  await ui.redraw()
  await ui.press({ key: 'pin-timer-start' })
  expect((data.get(TIMER_KEY) as { duration: number }).duration).toBe(25 * 60_000)
})

test('the bar starts full and empties from the right; it fits the room left and drops out when narrow', async ($, on) => {
  const data = new Map<string, unknown>()
  const clock = { now: 1_000_000 }
  environment(on, data, clock)
  await $.session.start(START)
  await $.command.run({ command: 'm', args: '할 일' } as never)
  await $.command.run({ command: 'm', args: '타이머 10' } as never)
  const wide = await $.ui.mount({ plugin: 'pin-memo', surface: 'desktop', component: 'AbovePrompt', props: { ...BAND, bodyColumns: 90 } })
  expect(await width(wide, 'pin-timer-bar')).toBe(20)
  // At the start the colored part fills the bar.
  expect(await width(wide, 'pin-timer-bar-left')).toBe(20)
  expect(await wide.find({ key: 'pin-timer-bar-used' })).toBeUndefined()
  clock.now += 5 * 60_000
  await wide.redraw()
  expect(await width(wide, 'pin-timer-bar-left')).toBe(10)
  expect(await wide.find({ key: 'pin-timer-bar-used' })).toBeDefined()
  // The add field shares the title line with the bar.
  expect(await wide.find({ key: 'pin-add' })).toBeDefined()
  expect(await wide.find({ key: 'pin-rows' })).toBeDefined()
  await wide.unmount()
  // Narrower: the bar keeps what it can, and the add field moves to a row under the memos.
  const mid = await $.ui.mount({ plugin: 'pin-memo', surface: 'desktop', component: 'AbovePrompt', props: { ...BAND, bodyColumns: 36 } })
  const w = await width(mid, 'pin-timer-bar') ?? 0
  expect(w).toBeGreaterThanOrEqual(4)
  expect(w).toBeLessThan(20)
  expect(await width(mid, 'pin-add')).toBe('100%' as never)
  await mid.unmount()
  const narrow = await $.ui.mount({ plugin: 'pin-memo', surface: 'desktop', component: 'AbovePrompt', props: { ...BAND, bodyColumns: 28 } })
  expect(await narrow.find({ key: 'pin-timer-bar' })).toBeUndefined()
  expect((await narrow.find({ key: 'pin-timer' }))?.text).toContain('05:00')
})

test('the fold button leads the title, the add field follows the title at one width, and it keeps working while folded', async ($, on) => {
  const data = new Map<string, unknown>()
  environment(on, data, { now: 5 })
  await $.session.start(START)
  const ui = await $.ui.mount({ plugin: 'pin-memo', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  // On the title line: 🔽 first, then the title, then the field, no row of its own.
  const title = JSON.stringify(await ui.find({ key: 'pin-title' }))
  expect(title.indexOf('pin-fold')).toBeLessThan(title.indexOf('pin-title-box'))
  expect(title.indexOf('pin-title-box')).toBeLessThan(title.indexOf('pin-add'))
  expect(await width(ui, 'pin-add')).toBe(30)
  // Its width stays the same whatever the timer does, so it never moves.
  await ui.press({ key: 'pin-timer-open' })
  await ui.redraw()
  expect(await width(ui, 'pin-add')).toBe(30)
  await ui.press({ key: 'pin-timer-start' })
  await ui.redraw()
  expect(await width(ui, 'pin-add')).toBe(30)
  await ui.press({ key: 'pin-timer-reset' })
  await ui.redraw()
  await $.ui.input({ plugin: 'pin-memo', key: 'pin-add-input-0', text: '첫째' } as never)
  await ui.press({ key: 'pin-fold' })
  await ui.redraw()
  await $.ui.input({ plugin: 'pin-memo', key: 'pin-add-input-1', text: '접고 넣은 것' } as never)
  await ui.redraw()
  expect((await ui.find({ key: 'pin-title' }))?.text).toContain('Pin-Memo')
  expect((await $.command.run({ command: 'm', args: 'list' } as never)).text).toBe('1 첫째\n2 접고 넣은 것')
})
