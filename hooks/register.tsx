import type { EngineInterface, Register, Timer } from 'claude-code'
import { MemoController } from './core/controller.ts'
import { cleanText } from './core/memo.ts'
import { BULLET, FOLD, buildView, cellWidth, fit, type MemoView } from './core/view.ts'
import { TIMER_IDLE, TIMER_MAX_MS, TM, describeDuration, formatRemaining, isTimerDone, isTimerIdle, isTimerRunning, parseDuration, remainingMs, setTimer, toggleTimer, type Countdown } from './core/timer.ts'

/** `/m 접기` folds the band to its title line, `/m 펼치기` opens it; the 🔽 🔼 button at the title's start does the same. */
const FOLD_WORDS = new Map<string, boolean>([['접기', true], ['fold', true], ['펼치기', false], ['unfold', false]])
/** `/m 타이머 취소` (and these) turns the timer off. */
const TIMER_OFF = new Set(['취소', '끄기', '끝', '리셋', 'cancel', 'off', 'reset', 'stop'])

/** Fewest columns of memo text a row keeps beside its buttons; narrower rows drop the buttons. */
const MIN_TEXT = 4
/** Columns the timer's field takes on the title line, and the length an empty field starts. */
const TIMER_FIELD = 7
const TIMER_DEFAULT = '25'
/** The progress bar on the title line: at most this wide, and left out when fewer columns are free. */
const BAR_MAX = 20
const BAR_MIN = 4
/** The add field on the title line: this wide at most; with fewer columns free it moves to a row of its own. */
const ADD_MAX = 30
const ADD_MIN = 10
/**
 * Columns the add field leaves for the timer at its widest without its bar ("⏲ 23:59:59 ⏸ ↺"), so the
 * field keeps one width (and place) whatever the timer is doing.
 */
const TIMER_RESERVE = 14
/** Extra columns between the title and the add field, beyond the line's one-column gap. */
const ADD_GAP = 1
/** A non-breaking space: the desktop app keeps it, where it squeezes plain spaces into one. */
const NBSP = '\u00a0'
/** The title's name. */
const LABEL = 'Pin-Memo'
/** The button right of the add field that turns the rows' ↑ ↓ on (위치변경) and off again (완료). */
const ARRANGE = { off: '위치변경', on: '완료' } as const
/** Columns the title line keeps for that button at its widest, with its gap, so 위치변경 ↔ 완료 never moves the add field. */
const ARRANGE_RESERVE = cellWidth(ARRANGE.off) + 1
/**
 * The space between memos on the desktop app, in rows: 0.55 (about 11px at a 20px line). None in the
 * terminal, where any gap costs a whole line.
 */
const ROW_GAP_DESKTOP = 0.55
/** The space under the title line on the desktop app, in rows: the same as between memos, so the list reads evenly. */
const TITLE_GAP_DESKTOP = ROW_GAP_DESKTOP

/** How often an idle session re-reads the shared list, so a change made elsewhere shows up. */
const POLL_MS = 4000

// Theme keys, so the band follows the light or dark theme. No background: it takes the surface's own.
const COLORS = { border: 'subtle', title: 'claude', text: 'text', error: 'error', track: 'promptBorder' } as const

function paint($: EngineInterface): void { try { $.ui.invalidate('ui.render') } catch { /* The next render still reads saved state. */ } }
function errorText(error: unknown): string { return cleanText(error instanceof Error ? error.message : String(error)) }
function notify($: EngineInterface, error: unknown): void {
  try { $.ui.toast(errorText(error)) } catch { /* Feedback must not affect persistence. */ }
}
function toast($: EngineInterface, text: string): void { try { $.ui.toast(text) } catch { /* Feedback is optional. */ } }
async function now($: EngineInterface): Promise<number | undefined> { try { return await $.clock.now() } catch { return undefined } }
function storage($: EngineInterface) { return { get: (key: string) => $.store.get(key), set: (key: string, value: unknown) => $.store.set(key, value) } }

let controller: MemoController | undefined
let poll: Timer | undefined
/** Redraws the band once a second while the timer runs, in this session or another. */
let tick: Timer | undefined
/** What is typed in the timer's field after ⏲ was pressed in this session; undefined while it is closed. */
let timerDraft: string | undefined
/** The memo being fixed in place after ✎: its id and what is typed so far. */
let rowEdit: { id: number; draft: string } | undefined
/** What is typed in the add field, and a count that renews the field after each add so it starts empty. */
let addDraft = ''
let addRound = 0
/** Whether this session shows ↑ ↓ at the end of each row (위치변경 pressed, 완료 not yet). */
let arranging = false

function memos($: EngineInterface): MemoController {
  controller ??= new MemoController(storage($))
  return controller
}

function timerOf(): Countdown { return controller?.snapshot().timer ?? TIMER_IDLE }

function syncTicker($: EngineInterface, at: number | undefined): void {
  const t = timerOf()
  const running = at !== undefined ? isTimerRunning(t, at) : t.startedAt !== null
  if (running && !tick) { try { tick = $.clock.every(1000, () => { void onTick($) }) } catch { /* The 4-second poll still redraws. */ } }
  else if (!running && tick) { tick.cancel(); tick = undefined }
}

/** When the timer has run out, the first session to see it marks it announced and shows the toast. */
async function announce($: EngineInterface, at: number | undefined): Promise<void> {
  const t = timerOf()
  if (at === undefined || !isTimerDone(t, at) || t.notified) return
  try {
    const { before, after } = await memos($).updateTimer(c => isTimerDone(c, at) && !c.notified ? { ...c, notified: true } : undefined)
    if (!before.notified && after.notified) toast($, `${TM.done} ${describeDuration(after.duration)} 타이머가 끝났어요.`)
  } catch { /* Another session may still announce it. */ }
}

async function onTick($: EngineInterface): Promise<void> {
  const at = await now($)
  await announce($, at)
  paint($)
  syncTicker($, at)
}

async function refresh($: EngineInterface): Promise<void> {
  let changed = false
  try { if (await memos($).reload()) changed = true } catch { /* Shown as an error on the band by the controller. */ }
  const at = await now($)
  await announce($, at)
  if (changed) paint($)
  syncTicker($, at)
}

/** `/m 타이머 …`: undefined when the words are not a timer command, so they are added as a todo. */
async function timerCommand($: EngineInterface, rest: string): Promise<string | undefined> {
  const word = rest.trim()
  const at = await $.clock.now()
  if (!word) {
    const { before, after } = await memos($).updateTimer(t => isTimerIdle(t) || isTimerDone(t, at) ? undefined : toggleTimer(t, at))
    if (isTimerIdle(before)) return '타이머가 없습니다. /m 타이머 25 처럼 시간을 적어 주세요.'
    if (isTimerDone(before, at)) return '타이머가 이미 끝났습니다. /m 타이머 취소 로 끄거나 새 시간을 적어 주세요.'
    return after.startedAt === null ? `타이머를 멈췄습니다. 남은 시간 ${formatRemaining(remainingMs(after, at))}` : '타이머를 다시 시작했습니다.'
  }
  if (TIMER_OFF.has(word.toLowerCase())) {
    await memos($).updateTimer(() => TIMER_IDLE)
    return '타이머를 껐습니다.'
  }
  const duration = parseDuration(word)
  if (duration === undefined) return undefined
  if (duration < 1000) throw new Error('타이머는 1초 이상으로 적어 주세요.')
  if (duration > TIMER_MAX_MS) throw new Error('타이머는 최대 24시간입니다.')
  await memos($).updateTimer(() => setTimer(duration, at))
  return `${describeDuration(duration)} 타이머를 시작했습니다.`
}

export const register: Register = on => {
  controller = undefined
  timerDraft = undefined
  rowEdit = undefined
  addDraft = ''
  tick?.cancel(); tick = undefined
  on('session.start', async ($, e, next) => {
    // Local change: the command is /m (was /pin). Adding and fixing memos is also done on the band itself.
    try { await $.command.register({ name: 'm', description: '할 일 메모 추가 (모든 세션 공유). 제목 줄 오른쪽 입력칸에서도 추가돼요. 복사·고치기·지우기는 각 줄의 ⧉ ✎ ✕, 접기는 제목 앞 🔽 | 타이머 25 | 접기 | 펼치기 | list | clear | help', argumentHint: '<할 일>' }) } catch { /* Do not prevent session startup. */ }
    await refresh($)
    paint($)
    poll?.cancel()
    try { poll = $.clock.every(POLL_MS, () => { void refresh($) }) } catch { /* Turns and commands still refresh. */ }
    return next(e)
  })
  on('turn.start', async ($, e, next) => {
    await refresh($)
    return next(e)
  })
  on('command.run', { command: 'm' }, async ($, e) => {
    try {
      const args = (e.args ?? '').trim()
      const fold = FOLD_WORDS.get(args)
      if (fold !== undefined) {
        await memos($).setFolded(fold)
        paint($)
        return { text: fold ? '핀 메모를 접었습니다. /m 펼치기 또는 🔼 클릭으로 다시 펼칩니다.' : '핀 메모를 펼쳤습니다.' }
      }
      const timer = /^(?:타이머|timer)(?:\s+([\s\S]*))?$/i.exec(args)
      if (timer) {
        const text = await timerCommand($, timer[1] ?? '')
        if (text !== undefined) {
          syncTicker($, await now($))
          paint($)
          return { text }
        }
      }
      const result = await memos($).run(e.args ?? '')
      paint($)
      return { text: result.text }
    } catch (error) {
      paint($)
      return { text: errorText(error) }
    }
  })
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const existing = await next(e)
    if (e.props.hasSurvey || (e.surface !== 'terminal' && e.surface !== 'desktop')) return existing
    try {
      const snapshot = controller?.snapshot()
      // Without a clock the times show what was counted before the current run; the band still draws.
      const tm = snapshot?.timer ?? TIMER_IDLE
      const at = (await now($)) ?? tm.startedAt ?? 0
      const timerOn = !isTimerIdle(tm)
      const timerDone = timerOn && isTimerDone(tm, at)
      const sharedFolded = snapshot?.folded ?? false

      // The timer at the right end of the title line, folded or not: "⏲" closed, "⏲ [25분] ▶ ✕" while its
      // length is typed, "⏲ ▇▇▇▇░░ 12:48 ⏸ ↺" running, "⏰ 끝 ✓" at the end.
      if (timerOn) timerDraft = undefined
      const editing = !timerOn && timerDraft !== undefined
      const timerText = timerDone ? `${TM.done} 끝` : timerOn ? formatRemaining(remainingMs(tm, at)) : ''
      const timerButtons = timerDone ? [TM.ack] : timerOn ? [TM.start, TM.reset] : editing ? [TM.start, '✕'] : []
      const timerFixed = (timerDone ? 0 : cellWidth(TM.icon)) + (timerText ? 1 + cellWidth(timerText) : 0)
        + (editing ? 1 + TIMER_FIELD : 0) + timerButtons.reduce((n, b) => n + 1 + cellWidth(b), 0)
      // No border: the band uses its whole width and height for the memos (a border cost two rows and four columns).
      const width = e.props.bodyColumns
      // The title line: "🔽 Pin-Memo [+ 할 일 추가] (위치변경) ……… ⏲ bar 12:48 ⏸ ↺". The add field sits right after
      // the title at one width that leaves the timer its widest, so it never moves as the timer changes;
      // with fewer than ADD_MIN columns for it, it takes a row below. The bar takes what is left, never
      // more, so the title line never runs past the band's edge.
      const inner = width
      const titleFull = cellWidth(LABEL)
      // 위치변경 shows only with two memos or more, unfolded; its room is kept only then.
      const canArrange = !sharedFolded && (snapshot?.document?.items.length ?? 0) >= 2
      const arrangeRoom = canArrange ? ARRANGE_RESERVE : 0
      const addRoom = Math.min(ADD_MAX, inner - titleFull - 1 - ADD_GAP - 2 - 2 - arrangeRoom - TIMER_RESERVE - 1)
      const addWidth = addRoom >= ADD_MIN ? addRoom : 0
      const barRoom = inner - titleFull - (addWidth ? addWidth + 1 + ADD_GAP : 0) - 2 - 2 - arrangeRoom - timerFixed - 1
      const barWidth = timerOn && !timerDone && barRoom >= BAR_MIN ? Math.min(BAR_MAX, barRoom) : 0
      const view = buildView(snapshot?.document, snapshot?.error, width, e.props.maxRows, sharedFolded, timerFixed + (barWidth ? barWidth + 1 : 0) + (addWidth ? addWidth + 1 + ADD_GAP : 0) + 2 + arrangeRoom, true, LABEL, false)
      if (!view) return existing
      const { Box, Text, Button, Input } = $.ui.resolve(e)
      const shared = memos($)
      // The colored part is the time left: full at the start, it empties from the right.
      const barFill = (w: number) => tm.duration > 0 ? Math.max(0, Math.min(w, Math.round(w * remainingMs(tm, at) / tm.duration))) : 0

      // 🔽 folds the band to its title line, 🔼 opens it again; every session follows within seconds.
      const toggleFold = async (folded: boolean) => {
        try { await shared.setFolded(!folded) } catch (error) { notify($, error) }
        if (!folded) arranging = false
        paint($)
      }
      // 위치변경 shows ↑ ↓ at the end of every row, 완료 hides them.
      if (!canArrange) arranging = false
      const toggleArrange = () => { arranging = !arranging; paint($) }
      // ⏲ opens the field; ▶ or Enter starts the length typed (minutes, or 1:30, 90초 ...); ✕ closes it.
      const openTimer = (open: boolean) => {
        timerDraft = open ? '' : undefined
        paint($)
      }
      const startTimer = async (typed: string | undefined) => {
        const word = (typed ?? '').trim() || TIMER_DEFAULT
        const duration = parseDuration(word)
        if (duration === undefined || duration < 1000 || duration > TIMER_MAX_MS) {
          toast($, `타이머 시간을 알아듣지 못했어요: "${word}". 25 · 1:30 · 90초처럼 적어 주세요 (최대 24시간).`)
          return
        }
        try {
          const t = await $.clock.now()
          await shared.updateTimer(() => setTimer(duration, t))
          timerDraft = undefined
        } catch (error) { notify($, error) }
        syncTicker($, await now($))
        paint($)
      }
      const timer = async (change: 'toggle' | 'reset') => {
        try {
          const t = await $.clock.now()
          await shared.updateTimer(current => change === 'reset' ? TIMER_IDLE : toggleTimer(current, t))
        } catch (error) { notify($, error) }
        syncTicker($, await now($))
        paint($)
      }
      // The add field adds what is typed, as written, on Enter.
      const add = async (text: string) => {
        if (!text.trim()) return
        try {
          await shared.add(text)
          addDraft = ''
          addRound++
        } catch (error) { notify($, error) }
        paint($)
      }
      // ✎ turns the row into a field holding the memo's full text; Enter or ✓ saves it, ✕ leaves it as it was.
      const startEdit = (id: number) => {
        const text = shared.textOf(id)
        if (text === undefined) { notify($, new Error('메모를 찾지 못했습니다.')); return }
        rowEdit = { id, draft: text }
        paint($)
      }
      const saveEdit = async (id: number, text: string) => {
        try {
          await shared.edit(id, text)
          rowEdit = undefined
        } catch (error) { notify($, error) }
        paint($)
      }
      const cancelEdit = () => { rowEdit = undefined; paint($) }
      // ✕ deletes the memo at once.
      const remove = async (id: number) => {
        try { await shared.remove(id) } catch (error) { notify($, error) }
        paint($)
      }
      // ↑ ↓ swap the memo with the one above or below it.
      const move = async (id: number, step: -1 | 1) => {
        try { await shared.move(id, step) } catch (error) { notify($, error) }
        paint($)
      }
      // ⧉ copies the memo's full stored text (all lines) to the clipboard of the surface pressed on.
      const copy = async (id: number) => {
        const text = shared.textOf(id)
        if (text === undefined) { notify($, new Error(`메모 #${id}가 없습니다.`)); return }
        try {
          const copied = await $.ui.copy({ text, surface: e.surface })
          toast($, copied.isCopied ? '메모를 복사했습니다.' : '복사하지 못했습니다.')
        } catch (error) { notify($, error) }
      }
      // The rows sit in a column with a small gap on the desktop app (ROW_GAP_DESKTOP), none in the terminal.
      // Room for the bullet, the controls with their gaps (↑ ↓ too while arranging), and at least MIN_TEXT columns of the memo.
      const controls = cellWidth(`${BULLET} `) + cellWidth(arranging ? '⧉ ✎ ✕ ↑ ↓' : '⧉ ✎ ✕') + 3 + MIN_TEXT
      const k = 'pin'
      const rows = (v: MemoView) => v.rows.map((row, at) => {
        if (rowEdit?.id === row.id) {
          const edit = rowEdit
          // The field takes every column up to ✓: the band minus the bullet, ✓ ✕ and the three gaps. Built like
          // the add field (a fixed-width row holding a growing Box), which the desktop app draws at its width.
          const editWidth = Math.max(MIN_TEXT, v.innerWidth - cellWidth(BULLET) - cellWidth('✓ ✕') - 3)
          // `rows` only for a memo of several lines: with it the desktop app draws a text area of its own
          // fixed width, so a one-line memo leaves it out and gets the plain field that fills its Box.
          const lines = Math.min(4, edit.draft.split('\n').length)
          // Fixing one memo in place: "> [ 내용 ] ✓ ✕".
          return <Box key={`${k}-row-${row.id}`} flexDirection="row" columnGap={1} width="100%">
            <Text key={`${k}-bullet-${row.id}`} color={COLORS.text}>{BULLET}</Text>
            <Box key={`${k}-edit-box-${row.id}`} flexDirection="row" width={editWidth} flexShrink={0} minWidth={0}>
              <Box key={`${k}-edit-grow-${row.id}`} flexGrow={1} flexShrink={1} minWidth={0}>
                {lines > 1
                  ? <Input key={`${k}-edit-input-${row.id}`} value={edit.draft} autoFocus rows={lines}
                      onInput={value => { if (rowEdit === edit) edit.draft = value }}
                      onSubmit={async value => { await saveEdit(row.id, value) }} />
                  : <Input key={`${k}-edit-input-${row.id}`} value={edit.draft} autoFocus
                      onInput={value => { if (rowEdit === edit) edit.draft = value }}
                      onSubmit={async value => { await saveEdit(row.id, value) }} />}
              </Box>
            </Box>
            <Box key={`${k}-edit-controls-${row.id}`} flexDirection="row" columnGap={1} flexShrink={0}>
              <Button key={`${k}-save-${row.id}`} plain onPress={async () => { await saveEdit(row.id, edit.draft) }}>✓</Button>
              <Button key={`${k}-cancel-${row.id}`} plain dimColor onPress={async () => { cancelEdit() }}>✕</Button>
            </Box>
          </Box>
        }
        return controls <= v.innerWidth
          // One row: "> 메모  ⧉ ✎ ✕", and "⧉ ✎ ✕ ↑ ↓" while arranging: the first row has no ↑, the last no ↓. (A `<>` fragment is a column Box here, which would put
          // the controls on lines of their own.)
          ? <Box key={`${k}-row-${row.id}`} flexDirection="row" columnGap={1} width="100%">
              {/* The memo gives way, the buttons never do: a long memo is cut short with "…" instead of
                  pushing ✕ past the edge (the desktop app would otherwise let the row overflow). */}
              <Box key={`${k}-text-${row.id}`} flexShrink={1} minWidth={0} overflow="hidden">
                <Text color={COLORS.text} wrap="truncate-end">{fit(`${BULLET} ${row.text}`, v.innerWidth - controls + MIN_TEXT)}</Text>
              </Box>
              <Box key={`${k}-controls-${row.id}`} flexDirection="row" columnGap={1} flexShrink={0}>
                <Button key={`${k}-copy-${row.id}`} plain dimColor onPress={async () => { await copy(row.id) }}>⧉</Button>
                <Button key={`${k}-edit-${row.id}`} plain dimColor onPress={async () => { startEdit(row.id) }}>✎</Button>
                <Button key={`${k}-del-${row.id}`} plain dimColor onPress={async () => { await remove(row.id) }}>✕</Button>
                {arranging && at > 0 ? <Button key={`${k}-up-${row.id}`} plain onPress={async () => { await move(row.id, -1) }}>↑</Button> : null}
                {arranging && at < v.rows.length - 1 ? <Button key={`${k}-down-${row.id}`} plain onPress={async () => { await move(row.id, 1) }}>↓</Button> : null}
              </Box>
            </Box>
          : <Box key={`${k}-row-${row.id}`} flexDirection="row">
              <Text color={COLORS.text} wrap="truncate-end">{row.prefix + row.text}</Text>
            </Box>
      })
      // The add field: on the title line's right side while it fits, else on a row under the memos.
      const addField = (w: number | undefined) =>
        <Box key="pin-add" flexDirection="row" width={w ?? '100%'} flexShrink={0} minWidth={0} marginLeft={w ? ADD_GAP : 0}>
          <Box key="pin-add-box" flexGrow={1} flexShrink={1} minWidth={0}>
            <Input key={`pin-add-input-${addRound}`} placeholder="+ 할 일 추가 (Enter)" value={addDraft}
              onInput={value => { addDraft = value }}
              onSubmit={async value => { await add(value) }} />
          </Box>
        </Box>

      return <Box flexDirection="column">
        {existing}
        <Box key="pin-memo" flexDirection="column" width={width} rowGap={e.surface === 'desktop' && !view.folded ? TITLE_GAP_DESKTOP : 0}
          borderStyle={view.border ? 'round' : undefined} borderColor={COLORS.border}
          paddingX={view.border ? 1 : 0}>
          {/* The fold button leads (an emoji, so it is big enough to hit), then the title at its own width and
              the add field; an empty growing box pushes the timer to the right end. */}
          <Box key="pin-title" flexDirection="row" columnGap={1} width="100%">
            <Box key="pin-fold-box" flexShrink={0}>
              <Button key="pin-fold" plain onPress={async () => { await toggleFold(view.folded) }}>{view.folded ? FOLD.folded : FOLD.open}</Button>
            </Box>
            <Box key="pin-title-box" flexShrink={1} minWidth={0} overflow="hidden">
              <Text key="pin-title-text" bold color={COLORS.title} wrap="truncate-end">{view.title}</Text>
            </Box>
            {addWidth ? addField(addWidth) : null}
            {canArrange
              // A rounded border on the desktop app, so it reads as a button; none in the terminal, where it would cost two rows.
              // The desktop app pads a bordered Box by default (md top and bottom, lg at the sides): paddingY 0 and a
              // half-cell at the sides keep the border tight around the word, so the title line grows no taller.
              ? <Box key="pin-arrange-box" flexShrink={0} borderStyle={e.surface === 'desktop' ? 'round' : undefined} borderColor={COLORS.border} paddingX={e.surface === 'desktop' ? 0.5 : 0} paddingY={0}>
                  <Button key="pin-arrange" plain dimColor={!arranging} onPress={async () => { toggleArrange() }}>{arranging ? ARRANGE.on : ARRANGE.off}</Button>
                </Box>
              : null}
            <Box key="pin-gap" flexGrow={1} />
            <Box key="pin-timer" flexDirection="row" columnGap={1} flexShrink={1} minWidth={0} overflow="hidden">
              {timerDone ? null
                : timerOn ? <Text key="pin-timer-icon" color={COLORS.title} dimColor={tm.startedAt === null}>{TM.icon}</Text>
                : <Button key="pin-timer-open" plain dimColor={!editing} onPress={async () => { openTimer(!editing) }}>{TM.icon}</Button>}
              {/* The bar is drawn with colored boxes, not block characters, whose width the desktop app's font
                  does not keep; it is clipped at its own width, so it never pushes past the edge. */}
              {barWidth
                ? <Box key="pin-timer-bar" flexDirection="row" width={barWidth} flexShrink={1} minWidth={0} overflow="hidden">
                    {barFill(barWidth) > 0 ? <Box key="pin-timer-bar-left" width={barFill(barWidth)} flexShrink={0} backgroundColor={tm.startedAt === null ? COLORS.border : COLORS.title}><Text>{NBSP}</Text></Box> : null}
                    {barFill(barWidth) < barWidth ? <Box key="pin-timer-bar-used" flexGrow={1} backgroundColor={COLORS.track}><Text>{NBSP}</Text></Box> : null}
                  </Box>
                : null}
              {timerText ? <Text key="pin-timer-time" bold color={timerDone ? COLORS.error : COLORS.title} dimColor={!timerDone && tm.startedAt === null} wrap="truncate-end">{timerText}</Text> : null}
              {editing
                ? <Box key="pin-timer-field" width={TIMER_FIELD} flexShrink={0}>
                    <Input key="pin-timer-input" placeholder={`${TIMER_DEFAULT}분`} value={timerDraft} autoFocus
                      onInput={value => { timerDraft = value }}
                      onSubmit={async value => { await startTimer(value) }} />
                  </Box>
                : null}
              {editing ? <Button key="pin-timer-start" plain onPress={async () => { await startTimer(timerDraft) }}>{TM.start}</Button> : null}
              {editing ? <Button key="pin-timer-cancel" plain dimColor onPress={async () => { openTimer(false) }}>✕</Button> : null}
              {timerDone ? <Button key="pin-timer-ack" plain dimColor onPress={async () => { await timer('reset') }}>{TM.ack}</Button> : null}
              {timerOn && !timerDone ? <Button key="pin-timer-toggle" plain dimColor onPress={async () => { await timer('toggle') }}>{tm.startedAt === null ? TM.start : TM.pause}</Button> : null}
              {timerOn && !timerDone ? <Button key="pin-timer-reset" plain dimColor onPress={async () => { await timer('reset') }}>{TM.reset}</Button> : null}
            </Box>
          </Box>
          {view.error ? <Box key="pin-error"><Text color={COLORS.error} wrap="truncate-end">{view.error}</Text></Box> : null}
          {view.rows.length ? <Box key="pin-rows" flexDirection="column" rowGap={e.surface === 'desktop' ? ROW_GAP_DESKTOP : 0} width="100%">{rows(view)}</Box> : null}
          {!addWidth && !view.folded ? addField(undefined) : null}
        </Box>
      </Box>
    } catch { return existing }
  })
}
