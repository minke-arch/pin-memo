export type Memo = { id: number; text: string; checked: boolean | null }
export type MemoDocument = { version: 1; nextId: number; items: Memo[] }
export type CommandResult = { document: MemoDocument; changed: boolean; text: string }

export function emptyDocument(): MemoDocument { return { version: 1, nextId: 1, items: [] } }

export function cleanText(text: string): string {
  return text.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '').trim()
}

// Local change: every memo is a checkbox todo. A leading `[ ]`, `[]` or `[x]` is still accepted
// and only sets the starting state; without one a new memo starts unchecked and an edit keeps its state.
function content(raw: string, current = false, cmd = 'm'): { text: string; checked: boolean } {
  const clean = cleanText(raw)
  const match = /^(?:-\s+)?\[([ xX]?)\](?:\s+|$)([\s\S]*)$/.exec(clean)
  const text = (match ? match[2]! : clean).trim()
  if (!text) throw new Error(`메모 내용을 입력하세요. /${cmd} help`)
  if (Array.from(text).length > 2000) throw new Error('메모는 최대 2,000자입니다.')
  return { text, checked: match ? match[1]!.toLowerCase() === 'x' : current }
}

export function decodeDocument(value: unknown): MemoDocument {
  if (value === undefined) return emptyDocument()
  const bad = () => { throw new Error('저장된 메모 형식이 올바르지 않습니다. /m clear로 초기화할 수 있습니다.') }
  if (!value || typeof value !== 'object') return bad()
  const v = value as Record<string, unknown>
  if (v.version !== 1 || !Number.isSafeInteger(v.nextId) || (v.nextId as number) < 1 || !Array.isArray(v.items) || v.items.length > 100) return bad()
  const ids = new Set<number>()
  const items: Memo[] = []
  for (const item of v.items) {
    if (!item || typeof item !== 'object') return bad()
    const m = item as Memo
    if (!Number.isSafeInteger(m.id) || m.id < 1 || m.id >= (v.nextId as number) || ids.has(m.id)
      || typeof m.text !== 'string' || !m.text || cleanText(m.text) !== m.text || Array.from(m.text).length > 2000
      || (m.checked !== null && typeof m.checked !== 'boolean')) return bad()
    ids.add(m.id)
    // Plain memos saved before the change come back as unchecked todos.
    items.push({ id: m.id, text: m.text, checked: m.checked ?? false })
  }
  return { version: 1, nextId: v.nextId as number, items }
}

/**
 * Most memos a list takes: adding stops here. A saved list may hold up to 100 (the limit before
 * 0.12.2), so a longer one still loads; it takes no new memo until it is under this again.
 */
export const MAX_ITEMS = 10

export const HELP = [
  '제목 줄 오른쪽 입력칸(좁으면 맨 아래)에 쓰고 Enter → 추가 (모든 세션 공유)',
  '각 줄의 ⧉ 복사 · ✎ 그 자리에서 고치기(Enter 저장) · ✕ 지우기 · 추가칸 옆 위치변경 → ↑ ↓ 로 순서 옮기기, 완료로 끝',
  '/m <할 일>              명령으로 추가',
  '/m edit <번호> <내용>   명령으로 고치기 (번호는 /m list 에서)',
  '/m 접기 · /m 펼치기     목록을 제목 한 줄로 접기 / 다시 펼치기 (제목 앞 🔽 🔼 클릭도 가능)',
  '/m list                 목록',
  '/m clear                전부 지우기, 1번부터 다시',
  '/m 타이머 25            25분 타이머 (1:30 · 90초 · 1시간도 가능). 제목 줄 ⏲ 누르고 입력해도 돼요',
  '/m 타이머               타이머 멈춤 ↔ 재개 · /m 타이머 취소 로 끄기',
].join('\n')

// Local change: deleting one memo is the ✕ button's job, not a command, so `/m remove 2`
// is no longer a command (it would be added as a todo named "remove 2").
// Deleting the last memo empties the list the way `/m clear` does, so numbering restarts at 1.
export function removeItem(doc: MemoDocument, id: number): CommandResult {
  if (!doc.items.some(m => m.id === id)) throw new Error(`메모 #${id}가 없습니다.`)
  const items = doc.items.filter(m => m.id !== id)
  if (!items.length) return { document: emptyDocument(), changed: true, text: `메모 #${id} 삭제. 다음 메모는 1번부터 시작합니다.` }
  return { document: { ...doc, items }, changed: true, text: `메모 #${id} 삭제` }
}
export function listText(doc: MemoDocument, cmd = 'm'): string {
  return doc.items.length ? doc.items.map(m => `${m.id} ${m.text}`).join('\n') : `메모가 없습니다. /${cmd} <할 일>`
}

/**
 * Adds the text as it is, with no command words read: what the band's own field sends, so a memo
 * that reads "clear" or "edit 3 x" is kept as written.
 */
export function addItem(doc: MemoDocument, raw: string, cmd = 'm'): CommandResult {
  const text = cleanText(raw)
  if (!text) throw new Error('메모 내용을 입력하세요.')
  if (Array.from(text).length > 2000) throw new Error('메모는 최대 2,000자입니다.')
  if (doc.items.length >= MAX_ITEMS) throw new Error(`핀 메모는 최대 ${MAX_ITEMS}개입니다. ✕로 하나 지우고 추가해 주세요.`)
  if (doc.nextId >= Number.MAX_SAFE_INTEGER) throw new Error('메모 번호 한도를 초과했습니다.')
  return { document: { ...doc, nextId: doc.nextId + 1, items: [...doc.items, { id: doc.nextId, text, checked: false }] }, changed: true, text: `메모 #${doc.nextId} 고정` }
}

/** Replaces one memo's text as it is (the band's ✎ field). */
export function editItem(doc: MemoDocument, id: number, raw: string): CommandResult {
  const item = doc.items.find(m => m.id === id)
  if (!item) throw new Error(`메모 #${id}가 없습니다.`)
  const text = cleanText(raw)
  if (!text) throw new Error('메모 내용을 입력하세요. 지우려면 ✕를 누르세요.')
  if (Array.from(text).length > 2000) throw new Error('메모는 최대 2,000자입니다.')
  if (text === item.text) return { document: doc, changed: false, text: `메모 #${id} 그대로` }
  return { document: { ...doc, items: doc.items.map(m => m.id === id ? { ...m, text } : m) }, changed: true, text: `메모 #${id} 변경` }
}

/** Moves one memo a place up (`-1`) or down (`1`), swapping it with its neighbour (the band's ↑ ↓). */
export function moveItem(doc: MemoDocument, id: number, step: -1 | 1): CommandResult {
  const at = doc.items.findIndex(m => m.id === id)
  if (at < 0) throw new Error(`메모 #${id}가 없습니다.`)
  const to = at + step
  if (to < 0 || to >= doc.items.length) return { document: doc, changed: false, text: `메모 #${id} 그대로` }
  const items = [...doc.items]
  ;[items[at], items[to]] = [items[to]!, items[at]!]
  return { document: { ...doc, items }, changed: true, text: `메모 #${id} ${step < 0 ? '위로' : '아래로'}` }
}

// Local change: there is no `add`. A command word acts only in its exact shape: `list`, `help`
// and `clear` alone, `toggle|check|uncheck <번호>`, `edit <번호> <내용>`. Anything else, such as
// "clear 책상" or "edit 문서", is added as a todo, so no escape word is needed.
export function execute(doc: MemoDocument, args: string, cmd = 'm'): CommandResult {
  const raw = args.trim()
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(raw)
  const command = match?.[1] ?? 'list'
  const rest = match?.[2] ?? ''
  const unchanged = (text: string): CommandResult => ({ document: doc, changed: false, text })
  if ((command === 'help' || command === 'list') && !rest) return unchanged(command === 'help' ? HELP : listText(doc, cmd))
  if (command === 'clear' && !rest) {
    // Local change: emptying the list also starts numbering again from 1.
    return { document: emptyDocument(), changed: doc.items.length > 0 || doc.nextId !== 1, text: `핀 메모를 비웠습니다. 다음 메모는 1번부터 시작합니다.` }
  }
  const idMatch = /^(\d+)(?:\s+([\s\S]*))?$/.exec(rest)
  const isMark = ['toggle', 'check', 'uncheck'].includes(command) && idMatch !== null && !idMatch[2]
  const isEdit = command === 'edit' && idMatch !== null
  if (idMatch && (isMark || isEdit)) {
    // "edit 3" with nothing after it is almost surely a slip, not a todo named "edit 3".
    if (isEdit && !idMatch[2]) throw new Error(`고칠 내용을 함께 적어 주세요: /${cmd} edit 번호 내용 (✎를 누르면 채워져요)`)
    const id = Number(idMatch[1])
    const item = doc.items.find(m => m.id === id)
    if (!item) throw new Error(`메모 #${id}가 없습니다.`)
    const updated = command === 'edit' ? { ...item, ...content(idMatch[2]!, item.checked === true, cmd) }
      : { ...item, checked: command === 'toggle' ? !item.checked : command === 'check' }
    if (updated.text === item.text && updated.checked === item.checked) return unchanged(`메모 #${id} 상태 유지`)
    return { document: { ...doc, items: doc.items.map(m => m.id === id ? updated : m) }, changed: true, text: `메모 #${id} 변경` }
  }
  const memo = content(raw, false, cmd)
  if (doc.items.length >= MAX_ITEMS) throw new Error(`핀 메모는 최대 ${MAX_ITEMS}개입니다. ✕로 하나 지우고 추가해 주세요.`)
  if (doc.nextId >= Number.MAX_SAFE_INTEGER) throw new Error('메모 번호 한도를 초과했습니다.')
  return { document: { ...doc, nextId: doc.nextId + 1, items: [...doc.items, { id: doc.nextId, ...memo }] }, changed: true, text: `메모 #${doc.nextId} 고정` }
}
