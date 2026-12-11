import { addItem, decodeDocument, editItem, emptyDocument, execute, moveItem, removeItem, type MemoDocument, type CommandResult } from './memo.ts'
import { decodeTimer, TIMER_IDLE, type Countdown } from './timer.ts'

export type Storage = { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> }

/** One list shared by every session and folder on this computer. */
export const STORE_KEY = 'pin-memo:global'
/** Whether the band is folded to its title line. Shared like the list, and kept across restarts. */
export const FOLD_KEY = 'pin-memo:folded'
/** The countdown timer on the title line. Shared like the list, so every session shows the same time. */
export const TIMER_KEY = 'pin-memo:timer'

/** Where one controller keeps its list and fold state, and whether it also keeps the timer (`clocks`). */
export type ControllerKeys = { list: string; fold: string; clocks: boolean }
export const SHARED_KEYS: ControllerKeys = { list: STORE_KEY, fold: FOLD_KEY, clocks: true }

function message(error: unknown): string { return error instanceof Error ? error.message : String(error) }

export class MemoController {
  private document?: MemoDocument
  private error?: string
  private folded = false
  private timer: Countdown = TIMER_IDLE
  private signature = ''
  private tail: Promise<unknown> = Promise.resolve()
  constructor(private readonly store: Storage, readonly keys: ControllerKeys = SHARED_KEYS) {}

  /** Runs one store operation at a time so a reload never lands between a read and its write. */
  private queue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work)
    this.tail = result.then(() => undefined, () => undefined)
    return result
  }

  private async read(): Promise<void> {
    // A failed read of the fold state keeps the last one; it never blocks the list.
    try { this.folded = (await this.store.get(this.keys.fold)) === true } catch { /* Keep the last state. */ }
    if (this.keys.clocks) {
      try { this.timer = decodeTimer(await this.store.get(TIMER_KEY)) } catch { /* Keep the last state. */ }
    }
    let saved: unknown
    try { saved = await this.store.get(this.keys.list) }
    catch (error) {
      // A failed read keeps the last good list on screen.
      this.error = `메모를 불러오지 못했습니다: ${message(error)}`
      return
    }
    try {
      this.document = decodeDocument(saved)
      this.error = undefined
    } catch (error) {
      this.document = undefined
      this.error = `메모를 불러오지 못했습니다: ${message(error)}`
    }
  }

  private changedSince(before: string): boolean {
    this.signature = JSON.stringify([this.document ?? null, this.error ?? null, this.folded, this.timer])
    return this.signature !== before
  }

  /** Re-reads the shared list (another session may have changed it). True when what is shown changed. */
  reload(): Promise<boolean> {
    return this.queue(async () => {
      const before = this.signature
      await this.read()
      return this.changedSince(before)
    })
  }

  snapshot(): { document?: MemoDocument; error?: string; folded: boolean; timer: Countdown } {
    return { document: this.document ? decodeDocument(this.document) : undefined, error: this.error, folded: this.folded, timer: this.timer }
  }

  /**
   * Reads the latest timer, applies change (set, pause, resume, reset, mark announced) and saves it
   * for every session. `change` returns undefined to leave it as it is (nothing is written).
   */
  updateTimer(change: (t: Countdown) => Countdown | undefined): Promise<{ before: Countdown; after: Countdown }> {
    return this.queue(async () => {
      const before = this.signature
      try { this.timer = decodeTimer(await this.store.get(TIMER_KEY)) } catch { /* Change the last one seen. */ }
      const previous = this.timer
      const next = change(previous)
      if (next === undefined) { this.changedSince(before); return { before: previous, after: previous } }
      try { await this.store.set(TIMER_KEY, next) }
      catch (error) {
        this.changedSince(before)
        throw new Error(`타이머를 저장하지 못했습니다: ${message(error)}`)
      }
      this.timer = next
      this.changedSince(before)
      return { before: previous, after: next }
    })
  }

  /** Folds the band to its title line, or opens it again (the ▾ ▸ button, /m 접기, /m 펼치기). */
  setFolded(folded: boolean): Promise<void> {
    return this.queue(async () => {
      const before = this.signature
      try { await this.store.set(this.keys.fold, folded) }
      catch (error) {
        this.changedSince(before)
        throw new Error(`접기 상태를 저장하지 못했습니다: ${message(error)}`)
      }
      this.folded = folded
      this.changedSince(before)
    })
  }

  /** Reads the latest list, applies the command and saves, so changes from other sessions are kept. */
  run(args: string): Promise<CommandResult> {
    return this.change(args.trim() === 'clear', doc => execute(doc, args, 'm'))
  }

  /** Adds the text as written (the band's field): no command words are read. */
  add(text: string): Promise<CommandResult> {
    return this.change(false, doc => addItem(doc, text, 'm'))
  }

  /** Replaces one memo's text as written (the band's ✎ field). */
  edit(id: number, text: string): Promise<CommandResult> {
    return this.change(false, doc => editItem(doc, id, text))
  }

  /** Moves one memo a place up or down (the ↑ ↓ buttons). */
  move(id: number, step: -1 | 1): Promise<CommandResult> {
    return this.change(false, doc => moveItem(doc, id, step))
  }

  /** Deletes one memo (the ✕ button). Same read-change-save path as a command. */
  remove(id: number): Promise<CommandResult> {
    return this.change(false, doc => removeItem(doc, id))
  }

  /** The text of one memo as stored, for the ✎ button to put in the prompt box. */
  textOf(id: number): string | undefined {
    return this.document?.items.find(m => m.id === id)?.text
  }

  private change(mayRecover: boolean, apply: (doc: MemoDocument) => CommandResult): Promise<CommandResult> {
    return this.queue(async () => {
      const before = this.signature
      await this.read()
      if (!this.document && !mayRecover) { this.changedSince(before); throw new Error(this.error ?? '메모를 불러오는 중입니다.') }
      const recovering = !this.document
      const result = apply(this.document ?? emptyDocument())
      if (result.changed || recovering) {
        try { await this.store.set(this.keys.list, result.document) }
        catch (error) {
          this.error = `메모를 저장하지 못했습니다: ${message(error)}`
          this.changedSince(before)
          throw new Error(this.error)
        }
        this.document = result.document
        this.error = undefined
      }
      this.changedSince(before)
      return result
    })
  }
}
