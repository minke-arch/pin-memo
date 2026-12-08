import { decodeDocument, emptyDocument, execute, removeItem, type MemoDocument, type CommandResult } from './memo.ts'

export type Storage = { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> }

/** One list shared by every session and folder on this computer. */
export const STORE_KEY = 'pin-memo:global'
/** Whether the band is folded to its title line. Shared like the list, and kept across restarts. */
export const FOLD_KEY = 'pin-memo:folded'

function message(error: unknown): string { return error instanceof Error ? error.message : String(error) }

export class MemoController {
  private document?: MemoDocument
  private error?: string
  private folded = false
  private signature = ''
  private tail: Promise<unknown> = Promise.resolve()
  constructor(private readonly store: Storage) {}

  /** Runs one store operation at a time so a reload never lands between a read and its write. */
  private queue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work)
    this.tail = result.then(() => undefined, () => undefined)
    return result
  }

  private async read(): Promise<void> {
    // A failed read of the fold state keeps the last one; it never blocks the list.
    try { this.folded = (await this.store.get(FOLD_KEY)) === true } catch { /* Keep the last state. */ }
    let saved: unknown
    try { saved = await this.store.get(STORE_KEY) }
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
    this.signature = JSON.stringify([this.document ?? null, this.error ?? null, this.folded])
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

  snapshot(): { document?: MemoDocument; error?: string; folded: boolean } {
    return { document: this.document ? decodeDocument(this.document) : undefined, error: this.error, folded: this.folded }
  }

  /** Folds the band to its title line, or opens it again (the ▾ ▸ button, /m 접기, /m 펼치기). */
  setFolded(folded: boolean): Promise<void> {
    return this.queue(async () => {
      const before = this.signature
      try { await this.store.set(FOLD_KEY, folded) }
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
    return this.change(args.trim() === 'clear', doc => execute(doc, args))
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
        try { await this.store.set(STORE_KEY, result.document) }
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
