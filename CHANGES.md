# Changes from the original

This is a modified version of `pin-memo` 0.1.2 by YeonwooSung
(https://github.com/YeonwooSung/my-claude-code-mods/tree/main/pin-memo), licensed under the
Apache License 2.0 (see `LICENSE`). The files below were changed by minke-arch in November 2026.

## Behaviour

- **One shared list.** Memos are stored under a single key in the mod's store instead of one
  list per folder and session. Every session sees the same list; it is re-read when a session
  starts, at each turn, before every change, and every 4 seconds while idle.
- **Command is `/m`** (was `/pin`).
- **Every memo is a checkbox todo.** No `[ ]` marker is needed; `[x]` still adds a checked one.
  Plain memos saved by the original load as unchecked todos. `edit` keeps the check state.
- **Buttons on each row:** `[  ]` check, `⧉` copy the full text, `✎` put `/m edit <id> <text>`
  in the prompt box, `✕` delete. `/m remove` and `/m add` were removed; a command word only
  acts in its exact shape, anything else is added as a todo.
- **`/m clear` restarts numbering at 1**, and so does deleting the last memo with `✕`.
- **Theme colors.** The band uses theme keys and no fixed background, so it follows a light or
  dark theme. The empty checkbox uses non-breaking spaces so the desktop app keeps its width.
- **Folding.** A `▾` button at the right end of the title line folds the band to its title line (count and done
  count, no border), `▸` opens it again; `/m 접기` and `/m 펼치기` do the same. The state is
  stored under its own key, shared by every session and kept across restarts.
- **Long memos are cut short** with `…` so the buttons always stay inside the band.

## Files

- `hooks/register.tsx`, `hooks/core/controller.ts`, `hooks/core/memo.ts`, `hooks/core/view.ts`: changed as above.
- `tests/`: updated and added tests for the behaviour above.
- `README.md`, `docs/usage.png`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`: rewritten or added for this repository.
