import type { EngineInterface, Register, Timer } from 'claude-code'
import { MemoController } from './core/controller.ts'
import { cleanText } from './core/memo.ts'
import { BOX, FOLD, box, buildView, cellWidth, fit } from './core/view.ts'

/** `/m 접기` folds the band to its title line, `/m 펼치기` opens it; the ▾ ▸ button does the same. */
const FOLD_WORDS = new Map<string, boolean>([['접기', true], ['fold', true], ['펼치기', false], ['unfold', false]])

/** Fewest columns of memo text a row keeps beside its buttons; narrower rows drop the buttons. */
const MIN_TEXT = 4

/** How often an idle session re-reads the shared list, so a change made elsewhere shows up. */
const POLL_MS = 4000

// Theme keys, so the band follows the light or dark theme. No background: it takes the surface's own.
const COLORS = { border: 'subtle', title: 'claude', text: 'text', error: 'error' } as const

function paint($: EngineInterface): void { try { $.ui.invalidate('ui.render') } catch { /* The next render still reads saved state. */ } }
function errorText(error: unknown): string { return cleanText(error instanceof Error ? error.message : String(error)) }
function notify($: EngineInterface, error: unknown): void {
  try { $.ui.toast(errorText(error)) } catch { /* Feedback must not affect persistence. */ }
}

let controller: MemoController | undefined
let poll: Timer | undefined
function memos($: EngineInterface): MemoController {
  controller ??= new MemoController({ get: key => $.store.get(key), set: (key, value) => $.store.set(key, value) })
  return controller
}
async function refresh($: EngineInterface): Promise<void> {
  try { if (await memos($).reload()) paint($) } catch { /* Shown as an error on the band by the controller. */ }
}

export const register: Register = on => {
  controller = undefined
  on('session.start', async ($, e, next) => {
    // Local change: the command is /m (was /pin), and every memo is a [ ] todo.
    try { await $.command.register({ name: 'm', description: '할 일 메모 추가 (모든 세션 공유). 체크·복사·고치기·지우기는 각 줄의 [ ] ⧉ ✎ ✕ 클릭, 접기는 ▾ 클릭 | 접기 | 펼치기 | list | clear | help', argumentHint: '<할 일>' }) } catch { /* Do not prevent session startup. */ }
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
      const fold = FOLD_WORDS.get((e.args ?? '').trim())
      if (fold !== undefined) {
        await memos($).setFolded(fold)
        paint($)
        return { text: fold ? '핀 메모를 접었습니다. /m 펼치기 또는 ▸ 클릭으로 다시 펼칩니다.' : '핀 메모를 펼쳤습니다.' }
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
      const view = buildView(snapshot?.document, snapshot?.error, e.props.bodyColumns, e.props.maxRows, snapshot?.folded)
      if (!view) return existing
      const { Box, Text, Button } = $.ui.resolve(e)
      // ▾ folds the band to its title line, ▸ opens it again; every session follows within seconds.
      const toggleFold = async () => {
        try { await memos($).setFolded(!view.folded) } catch (error) { notify($, error) }
        paint($)
      }
      const check = async (id: number) => {
        try { await memos($).run(`toggle ${id}`) } catch (error) { notify($, error) }
        paint($)
      }
      // ✎ puts "/m edit <id> <current text>" in the prompt box; the person fixes the text and presses Enter.
      const edit = async (id: number) => {
        const text = memos($).textOf(id)
        if (text === undefined) { notify($, new Error(`메모 #${id}가 없습니다.`)); return }
        try {
          const filled = await $.prompt.fill({ text: `/m edit ${id} ${text}`, mode: 'replace' })
          if (!filled.isFilled) notify($, new Error('입력창에 넣지 못했습니다. /m edit 번호 내용 으로 고쳐 주세요.'))
        } catch (error) { notify($, error) }
      }
      // ✕ deletes the memo at once.
      const remove = async (id: number) => {
        try { await memos($).remove(id) } catch (error) { notify($, error) }
        paint($)
      }
      // ⧉ copies the memo's full stored text (all lines) to the clipboard of the surface pressed on.
      const copy = async (id: number) => {
        const text = memos($).textOf(id)
        if (text === undefined) { notify($, new Error(`메모 #${id}가 없습니다.`)); return }
        try {
          const copied = await $.ui.copy({ text, surface: e.surface })
          try { $.ui.toast(copied.isCopied ? `메모 #${id} 복사했습니다.` : '복사하지 못했습니다.') } catch { /* Feedback is optional. */ }
        } catch (error) { notify($, error) }
      }
      // Room for the number, the four controls with their gaps, and at least MIN_TEXT columns of the memo.
      const controls = (id: number) => cellWidth(`${id} `) + cellWidth(`${BOX.off} ⧉ ✎ ✕`) + 4 + MIN_TEXT
      return <Box flexDirection="column">
        {existing}
        <Box key="pin-memo" flexDirection="column" width={e.props.bodyColumns}
          borderStyle={view.border ? 'round' : undefined} borderColor={COLORS.border}
          paddingX={view.border ? 1 : 0}>
          {/* The title takes the free space, so the fold button sits at the right end of the line. */}
          <Box key="pin-title" flexDirection="row" columnGap={1} width="100%">
            <Box key="pin-title-box" flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
              <Text key="pin-title-text" bold color={COLORS.title} wrap="truncate-end">{view.title}</Text>
            </Box>
            <Box key="pin-fold-box" flexShrink={0}>
              <Button key="pin-fold" plain dimColor onPress={async () => { await toggleFold() }}>{view.folded ? FOLD.folded : FOLD.open}</Button>
            </Box>
          </Box>
          {view.error ? <Box key="pin-error"><Text color={COLORS.error} wrap="truncate-end">{view.error}</Text></Box> : null}
          {view.rows.map(row => row.checked !== null && controls(row.id) <= view.innerWidth
            // One row: "번호 메모  [ ] ⧉ ✎ ✕". (A `<>` fragment is a column Box here, which would put
            // the controls on lines of their own.)
            ? <Box key={`pin-row-${row.id}`} flexDirection="row" columnGap={1} width="100%">
                {/* The memo gives way, the buttons never do: a long memo is cut short with "…" instead of
                    pushing ✕ past the edge (the desktop app would otherwise let the row overflow). */}
                <Box key={`pin-text-${row.id}`} flexShrink={1} minWidth={0} overflow="hidden">
                  <Text color={COLORS.text} dimColor={row.checked} strikethrough={row.checked} wrap="truncate-end">{fit(`${row.id} ${row.text}`, view.innerWidth - controls(row.id) + MIN_TEXT)}</Text>
                </Box>
                <Box key={`pin-controls-${row.id}`} flexDirection="row" columnGap={1} flexShrink={0}>
                  <Button key={`pin-check-${row.id}`} plain dimColor={row.checked} onPress={async () => { await check(row.id) }}>{box(row.checked)}</Button>
                  <Button key={`pin-copy-${row.id}`} plain dimColor onPress={async () => { await copy(row.id) }}>⧉</Button>
                  <Button key={`pin-edit-${row.id}`} plain dimColor onPress={async () => { await edit(row.id) }}>✎</Button>
                  <Button key={`pin-del-${row.id}`} plain dimColor onPress={async () => { await remove(row.id) }}>✕</Button>
                </Box>
              </Box>
            : <Box key={`pin-row-${row.id}`} flexDirection="row">
                <Text color={COLORS.text} dimColor={row.checked === true} strikethrough={row.checked === true} wrap="truncate-end">{row.prefix + row.text}</Text>
              </Box>)}
        </Box>
      </Box>
    } catch { return existing }
  })
}
