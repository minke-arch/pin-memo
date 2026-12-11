/**
 * The countdown timer. Stored as plain numbers so every session shows the same time: `duration` is the length set, `elapsed` what was counted before the last start,
 * `startedAt` when the current run began (null while paused). `notified` is set once the end has
 * been announced, so the toast shows once.
 */
export type Countdown = { duration: number; elapsed: number; startedAt: number | null; notified: boolean }

export const TIMER_IDLE: Countdown = { duration: 0, elapsed: 0, startedAt: null, notified: false }

/** The signs on the progress row and the title line. */
export const TM = { icon: '⏲', done: '⏰', start: '▶', pause: '⏸', reset: '↺', ack: '✓', full: '▓', empty: '░' } as const

/** The longest timer: 24 hours. */
export const TIMER_MAX_MS = 24 * 3600_000

export function decodeTimer(value: unknown): Countdown {
  if (!value || typeof value !== 'object') return TIMER_IDLE
  const { duration, elapsed, startedAt, notified } = value as Record<string, unknown>
  const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0
  const d = Math.min(num(duration), TIMER_MAX_MS)
  if (!d) return TIMER_IDLE
  return {
    duration: d,
    elapsed: Math.min(num(elapsed), d),
    startedAt: typeof startedAt === 'number' && Number.isFinite(startedAt) ? startedAt : null,
    notified: notified === true,
  }
}

export const isTimerIdle = (t: Countdown) => t.duration === 0
export const isTimerRunning = (t: Countdown, now: number) => t.startedAt !== null && !isTimerDone(t, now)

/** Milliseconds counted so far, never past the duration; a clock that went backwards never makes it shrink. */
export function timerElapsed(t: Countdown, now: number): number {
  return Math.min(t.duration, t.elapsed + (t.startedAt === null ? 0 : Math.max(0, now - t.startedAt)))
}
export function remainingMs(t: Countdown, now: number): number { return Math.max(0, t.duration - timerElapsed(t, now)) }
export function isTimerDone(t: Countdown, now: number): boolean { return t.duration > 0 && remainingMs(t, now) === 0 }

export function setTimer(duration: number, now: number): Countdown {
  return { duration, elapsed: 0, startedAt: now, notified: false }
}

/** ▶ ⏸: pauses a running timer, resumes a paused one; a finished or idle one stays as it is. */
export function toggleTimer(t: Countdown, now: number): Countdown {
  if (isTimerIdle(t) || isTimerDone(t, now)) return t
  return t.startedAt === null ? { ...t, startedAt: now } : { ...t, elapsed: timerElapsed(t, now), startedAt: null }
}

/**
 * Reads "25" (minutes, decimals allowed), "1:30" (m:ss), "1:00:00" (h:mm:ss), or a number with
 * 분/초/시간 or m/s/h after it. Undefined when the text is none of these.
 */
export function parseDuration(text: string): number | undefined {
  const raw = text.trim().replace(/\s+/g, '')
  let ms: number | undefined
  let m: RegExpExecArray | null
  if ((m = /^(\d+(?:\.\d+)?)(분|m|min)?$/i.exec(raw))) ms = Number(m[1]) * 60_000
  else if ((m = /^(\d+(?:\.\d+)?)(초|s|sec)$/i.exec(raw))) ms = Number(m[1]) * 1000
  else if ((m = /^(\d+(?:\.\d+)?)(시간|h)$/i.exec(raw))) ms = Number(m[1]) * 3600_000
  else if ((m = /^(\d+)시간(?:(\d+)분)?(?:(\d+)초)?$/.exec(raw))) ms = Number(m[1]) * 3600_000 + Number(m[2] ?? 0) * 60_000 + Number(m[3] ?? 0) * 1000
  else if ((m = /^(\d+)분(\d+)초$/.exec(raw))) ms = Number(m[1]) * 60_000 + Number(m[2]) * 1000
  else if ((m = /^(\d{1,3}):([0-5]\d)$/.exec(raw))) ms = (Number(m[1]) * 60 + Number(m[2])) * 1000
  else if ((m = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(raw))) ms = ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000
  if (ms === undefined || !Number.isFinite(ms)) return undefined
  return Math.round(ms / 1000) * 1000
}

/** "mm:ss" under an hour, "h:mm:ss" from then on; counts up to the next whole second. */
export function formatRemaining(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000)
  const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`
}

/** A bar `width` cells wide, filled for the share of the time that has passed. */
export function progressBar(t: Countdown, now: number, width: number): string {
  if (width <= 0) return ''
  const filled = t.duration > 0 ? Math.round(width * timerElapsed(t, now) / t.duration) : 0
  return TM.full.repeat(filled) + TM.empty.repeat(width - filled)
}

/** How a timer's length reads in a message: "25분", "1분 30초", "1시간 5분". */
export function describeDuration(ms: number): string {
  const total = Math.round(ms / 1000)
  const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60
  return [h ? `${h}시간` : '', m ? `${m}분` : '', s ? `${s}초` : ''].filter(Boolean).join(' ') || '0초'
}
