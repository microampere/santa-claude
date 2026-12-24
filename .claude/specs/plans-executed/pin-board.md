# Plan: pin-board mod for santa-claude

## Goal
Claude gives you a long answer on a, b and c. You pin b and c, work through a, then pick b off the board with its original details back in the chat.

## Principle
The board is yours. I pin only when told. I never suggest what's next, mark anything done, or change a pin.

## Pinning
- `/pin b and c`, or saying "pin b and c", pins each topic from my answer.
- A pin holds a title, a one-line summary by me, and my original text word for word. I point to the passages and the mod copies them, so nothing is retyped.
- If b is scattered through the answer, only the paragraphs about b are pinned.
- Pinning always opens the pane, even if you had closed it.

## Board
- Two groups: **Now** (items you're working on, more than one allowed) and **Pinned** (oldest first, flat list).
- Only a pinned item can become Now. The topic you start with doesn't appear unless you pinned it.
- Each item has a number, title and summary. **Show** expands the original text.
- Pinned items have **Work on this** and **Unpin**. Now items have **Done** and **Put back**.
- **Undo** restores the last item removed.

## Commands
- `/pin <topics>` pins something.
- `/pin-start <number or name>` moves a pinned item to Now and sends its text as your next message.
- `/pin-done <number or name>` clears an item, whether it's in Now or Pinned.
- With no name, or a name that fits several items, the last two list the choices and change nothing.
- Plain chat works too ("work on b", "b is done"), but you must name the item.

## Opening and closing
- A `📌 Pins (2)` button in its own row above the prompt opens and closes the pane. It shows only when the board has items.
- The pane closes by itself when the board is empty, unless there is something to undo.

## How long pins last
- `/clear` keeps the board. Claude Code gives the chat a new session ID on `/clear`, so the mod carries the board over to it.
- Closing and resuming a session brings its board back. A new session starts blank.
- Two open sessions never share pins.
- Pins are saved as plain text in your Claude config folder, not in any repo.

## Not included
- `/pins`, a keyboard shortcut, your own typed notes, nesting, reordering, reminders, or sharing between sessions.
- Changes to `setup.ps1`, `config/` or my-doc-bok.

## Steps
1. Update the santa-claude clone, which is behind GitHub, with a fast-forward-only pull. If that fails, I stop and tell you.
2. Write the spec in `.claude/specs/in-progress/pin-board.md`.
3. Build `plugins/pin-board/`, starting with the two riskiest parts: keeping the board through `/clear`, and copying original text exactly.
4. Write tests for every button and command, Undo, exact copying, `/clear`, resume, and a blank new session.
5. Run `claude plugin validate`, the type check and `claude plugin test`. All must pass.
6. Add pin-board to `marketplace.json` and the README.
7. Have a fresh subagent check the diff against the spec, then move the spec to `plans-executed/`.
8. You try it with `claude --plugin-dir C:\ws\santa-claude\plugins\pin-board`.
9. I show you the diff, and commit and push only after a separate yes. A push to `main` publishes it to your marketplace.

## Risks
- If `/clear` or exact copying doesn't work as documented, I stop and bring you options instead of quietly changing the design.
- Tests check the logic, not how it looks in your terminal. Step 8 covers that.
- When you pin by chat rather than `/pin`, the pane needs about 144 columns to open by itself. Below that, click the Pins button.

## Implementation notes
- Board (`items`, `nextId`, `undo`) is mirrored in `$.state` (drawing) and `$.store` under `board:<sessionId>` (persistence).
- `session.load`: a swap with no session id (/clear, /branch) copies the board to the new id; a resume loads that id's board.
- Model tools: `pin` (title, summary, passages given as verbatim start/end anchors the mod slices from my answers) and `move` (work / done by name).
- All anchors are resolved before anything is added; one miss pins nothing and tells the model to retry.

## Outcome
- A command hook cannot submit a prompt directly, so `/pin` and `/pin-start` send it from a zero-delay timer.
- Anchors that occur more than once are refused. Names match whole words.
- The test kit cannot answer `session.load`; the /clear and resume test calls the hook over a stand-in engine. Not yet tried live.
- Known limit: if the pane is closed and the board is empty, Undo cannot be reached until something new is pinned.
