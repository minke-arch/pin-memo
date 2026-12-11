# Changes from the original

This is a modified version of `pin-memo` 0.1.2 by YeonwooSung
(https://github.com/YeonwooSung/my-claude-code-mods/tree/main/pin-memo), licensed under the
Apache License 2.0 (see `LICENSE`). The files below were changed by minke-arch in November 2026.

## Behaviour

- **One shared list.** Memos are stored under a single key in the mod's store instead of one
  list per folder and session. Every session sees the same list; it is re-read when a session
  starts, at each turn, before every change, and every 4 seconds while idle.
- **Command is `/m`** (was `/pin`).
- **(0.11) No checkbox, a bullet, and adding and fixing on the band.** Each memo shows as `• 메모 ⧉ ✎ ✕`:
  no number, no checkbox, no "(완료 n)" on the title. A field under each section's memos adds what is
  typed on Enter, as written (no command words read). `✎` turns the row into a field holding the full
  text; Enter or `✓` saves, `✕` cancels. The band shows even with no memos, so the first can be added.
- **Every memo is a checkbox todo.** (Until 0.11.) No `[ ]` marker is needed; `[x]` still adds a checked one.
  Plain memos saved by the original load as unchecked todos. `edit` keeps the check state.
- **Buttons on each row:** `[  ]` check, `⧉` copy the full text, `✎` put `/m edit <id> <text>`
  in the prompt box, `✕` delete. `/m remove` and `/m add` were removed; a command word only
  acts in its exact shape, anything else is added as a todo.
- **`/m clear` restarts numbering at 1**, and so does deleting the last memo with `✕`.
- **Theme colors.** The band uses theme keys and no fixed background, so it follows a light or
  dark theme. The empty checkbox uses non-breaking spaces so the desktop app keeps its width.
- **Folding.** A `▾` button right after the done count on the title line folds the band to its title line (count and done
  count, no border), `▸` opens it again; `/m 접기` and `/m 펼치기` do the same. The state is
  stored under its own key, shared by every session and kept across restarts.
- **Timer.** At the right end of the title line: `⏲` opens a field for the length (minutes, or
  `1:30`, `90초`, `1시간 30분`; empty is 25 minutes), started by `▶` or Enter, closed by `✕`.
  Running it reads `⏲ ▇▇▇░░ 12:48 ⏸ ↺`, folded or not, shared by every session; the bar is drawn
  with colored boxes, takes only the columns the title leaves (at most 20) and drops out on a
  narrow band. At the end one session shows a toast and `⏰ 끝` stays until `✓`. `/m 타이머 25`,
  `/m 타이머` (pause or resume) and `/m 타이머 취소` do the same from the prompt. (The stopwatch of
  0.8 was removed.)
- **(0.12) Title line.** The title reads `📌 Pin-Memo n`. The add field sits on the title line
  between the title and ▾, at one width whatever the timer does (a row under the memos when the line
  is too narrow), so it costs no row; it works folded too. The timer's bar starts full and empties from the right. Memos sit a
  little apart on the desktop app (0.28 rows, about 30% under the "xs" step); none in the terminal.
  The session group list (`/s`) of 0.9–0.11 was removed.
- **(0.12.1) No border.** The band drops its rounded border and padding, so the memos get the
  two rows and four columns it took.
- **(0.12.2) At most 10 memos** (was 100). A saved list longer than that still loads and can be
  fixed or emptied; it takes no new memo until it is under 10.
- **(0.12.6) Title gap.** On the desktop app the title line sits 0.4 rows above the memos, so the
  add field no longer touches the first memo; none when folded or in the terminal.
- **(0.12.7) Wide edit field.** The field `✎` opens takes the whole row up to `✓ ✕`. (0.12.9: a one-line memo opens a plain field with no `rows`, built like
  the add field; `rows` made the desktop app draw a text area of its own narrow width.) On the desktop
  app the field itself still draws at the app's own fixed width (about 20 characters): the Box around it
  reaches `✓`, but an `Input` has no width of its own to set, so only the terminal gets the wide field.
- **(0.12.11) Fold button at the title's start.** `🔽` in place of the `📌` folds the band, `🔼` opens
  it again; an emoji is bigger to hit than the old `▾ ▸`, which are gone from after the add field.
- **(0.12.12) Moving memos.** `↑ ↓` before `⧉ ✎ ✕` on each row swap the memo with the one above or
  below (the first row has no `↑`, the last no `↓`); every session follows. No dragging: a mod's
  elements have no drag events.
- **(0.12.13) 위치변경 button.** `↑ ↓` show only after pressing `위치변경`, right of the add field (two
  memos or more, unfolded); they sit at the end of each row, after `✕`. `완료` hides them, and so does folding.
- **(0.12.14) Title without a count.** The title reads `Pin-Memo` alone; the add field follows it one column
  closer (`ADD_GAP` 4 → 1), and `위치변경` has a rounded border on the desktop app.
- **(0.12.15) Tight border.** The desktop app pads a bordered Box by default (md top and bottom, lg at the
  sides); `위치변경` sets `paddingY` 0 and `paddingX` 0.5, so its border hugs the word and adds no height.
- **(0.12.16) Memo spacing.** The gap between memos on the desktop app is 0.4 rows (was 0.28).
- **(0.12.17) `>` mark.** Each memo starts with `>` in place of the `•` bullet.
- **(0.12.18) More memo spacing.** The gap between memos on the desktop app is 0.55 rows (was 0.4).
- **(0.12.19) Title gap to match.** The gap under the title line is the memos' gap, 0.55 rows (was 0.4).
- **Long memos are cut short** with `…` so the buttons always stay inside the band.

## Files

- `hooks/register.tsx`, `hooks/core/controller.ts`, `hooks/core/memo.ts`, `hooks/core/view.ts`: changed as above; `hooks/core/timer.ts`: added.
- `tests/`: updated and added tests for the behaviour above.
- `README.md`, `docs/demo.gif`, `docs/demo.mp4`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`: rewritten or added for this repository.
