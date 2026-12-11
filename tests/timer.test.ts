import { test, expect } from 'claude-code/testing'
import { TIMER_IDLE, decodeTimer, describeDuration, formatRemaining, isTimerDone, isTimerIdle, isTimerRunning, parseDuration, progressBar, remainingMs, setTimer, toggleTimer } from '../hooks/core/timer.ts'
import { MemoController, STORE_KEY, TIMER_KEY } from '../hooks/core/controller.ts'

test('reads minutes, m:ss, h:mm:ss and Korean or English units', () => {
  expect(parseDuration('25')).toBe(25 * 60_000)
  expect(parseDuration('2.5')).toBe(150_000)
  expect(parseDuration('1:30')).toBe(90_000)
  expect(parseDuration('1:00:00')).toBe(3600_000)
  expect(parseDuration('90초')).toBe(90_000)
  expect(parseDuration('10분')).toBe(600_000)
  expect(parseDuration('1시간')).toBe(3600_000)
  expect(parseDuration('1시간 30분')).toBe(5400_000)
  expect(parseDuration('2분30초')).toBe(150_000)
  expect(parseDuration('45s')).toBe(45_000)
  expect(parseDuration('사기')).toBeUndefined()
  expect(parseDuration('1:75')).toBeUndefined()
})

test('counts down across pause and resume, ends at zero and never goes below', () => {
  let t = setTimer(60_000, 1_000)
  expect(isTimerRunning(t, 1_000)).toBe(true)
  expect(remainingMs(t, 31_000)).toBe(30_000)
  t = toggleTimer(t, 31_000)
  expect(t.startedAt).toBeNull()
  expect(remainingMs(t, 999_000)).toBe(30_000)
  t = toggleTimer(t, 100_000)
  expect(remainingMs(t, 110_000)).toBe(20_000)
  expect(isTimerDone(t, 130_000)).toBe(true)
  expect(remainingMs(t, 500_000)).toBe(0)
  expect(isTimerRunning(t, 130_000)).toBe(false)
  // A finished timer is not paused or resumed by ⏸ ▶.
  expect(toggleTimer(t, 200_000)).toBe(t)
  expect(toggleTimer(TIMER_IDLE, 1)).toBe(TIMER_IDLE)
})

test('formats the time left, the bar and the length', () => {
  expect(formatRemaining(0)).toBe('00:00')
  expect(formatRemaining(59_001)).toBe('01:00')
  expect(formatRemaining(25 * 60_000)).toBe('25:00')
  expect(formatRemaining(3_725_000)).toBe('1:02:05')
  const t = setTimer(100_000, 0)
  expect(progressBar(t, 50_000, 10)).toBe('▓▓▓▓▓░░░░░')
  expect(progressBar(t, 0, 4)).toBe('░░░░')
  expect(progressBar(t, 200_000, 4)).toBe('▓▓▓▓')
  expect(describeDuration(90_000)).toBe('1분 30초')
  expect(describeDuration(3900_000)).toBe('1시간 5분')
})

test('a damaged or missing saved timer reads as no timer', () => {
  expect(isTimerIdle(decodeTimer(undefined))).toBe(true)
  expect(isTimerIdle(decodeTimer({ duration: 'x' }))).toBe(true)
  expect(decodeTimer({ duration: 60_000, elapsed: 90_000, startedAt: 5, notified: true })).toEqual({ duration: 60_000, elapsed: 60_000, startedAt: 5, notified: true })
})

test('the timer is saved under its own key and shared by every controller', async () => {
  const data = new Map<string, unknown>()
  const storage = { get: async (k: string) => data.get(k), set: async (k: string, v: unknown) => { data.set(k, JSON.parse(JSON.stringify(v))) } }
  const a = new MemoController(storage)
  const b = new MemoController(storage)
  await a.updateTimer(() => setTimer(60_000, 10))
  expect(await b.reload()).toBe(true)
  expect(b.snapshot().timer.duration).toBe(60_000)
  // Leaving it as it is writes nothing.
  data.delete(TIMER_KEY)
  await b.updateTimer(() => undefined)
  expect(data.has(TIMER_KEY)).toBe(false)
  expect(data.has(STORE_KEY)).toBe(false)
})
