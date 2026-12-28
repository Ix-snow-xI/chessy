# Chess Lab — Ponytail Audit & Fix Plan

**What this repo does:** Chess Lab is a local-first chess trainer PWA for opening lines, tactical puzzles, and personal game mistakes. It stores all user data in browser `IndexedDB` (Dexie), schedules spaced-repetition reviews with `FSRS`, and evaluates positions locally using a Stockfish 19 Lite `WASM` `Web Worker`.

**Assumed load:** Single user in a desktop or mobile browser (including multi-tab and offline PWA sessions) with up to 50 catalog openings (~2,500 move nodes), 5,331 bundled Polgar puzzles (`2.8 MB` JSON), 5,000+ `FSRS` cards, 15,000–25,000 `reviewLog` entries, and 50-game Chess.com / Lichess batch imports.

---

## Must Fix

### 1. Non-book move freezes the board on the landing screen
- **Files:** `src/features/openings/LessonView.tsx:L318-L353`, `src/components/ChessBoard.tsx:L170-L193`
- **What this is:** The opening study board where the user clicks or drags repertoire moves.
- **Problem:** Playing any legal chess move outside the repertoire (e.g. `1. d4` in the Italian Game) updates Chessground's internal DOM and flips its movable side to Black. `LessonView.handleBoardMove` ignores non-matching UCI moves without changing `fen` or incrementing `resetNonce`, so `ChessBoard`'s `useEffect` never re-runs: the pawn stays stuck on `d4` and White pieces become unmovable.
- **Fix:** Add `const [resetNonce, setResetNonce] = useState(0)` in `LessonView`, pass `resetNonce={resetNonce}` to `<ChessBoard />`, and call `else setResetNonce((n) => n + 1)` in `handleBoardMove` when `!matched`.
- **If skipped:** Playing one off-book move on the default landing screen visually corrupts and locks the board.

### 2. Hint or wrong move yanks the active puzzle away in `Unsolved` and `Due Reviews`
- **Files:** `src/features/puzzles/PuzzlesView.tsx:L364-L374`, `src/features/puzzles/PuzzlesView.tsx:L531-L568`, `src/features/puzzles/PuzzlesView.tsx:L590-L604`
- **What this is:** The puzzle filter and review loop that records failures when pressing Hint (`H`) or playing a wrong move.
- **Problem:** `recordFailureOnce` immediately writes `status: 'failed'` and reschedules `State.Review` cards +10m (`State.Relearning` > 2m `LEARN_AHEAD_MS`). Dexie `useLiveQuery` updates ~5ms later, removing the active puzzle from `filteredPuzzles` while `postSolve` is still `null`. The `L364-L374` `useEffect` immediately resets attempt state and jumps to `filteredPuzzles[0]`, wiping the Hint arrow or error message mid-attempt. Additionally, clicking `Next Puzzle` after viewing `Solution` when `findIndex === -1` jumps backward to index `0`.
- **Fix:** Keep `activePuzzleId` pinned while `packPuzzles.some((p) => p.id === activePuzzleId)` (only auto-select `filteredPuzzles[0]` when `activePuzzleId === null` or after explicit filter/pack/mode change or `Next Puzzle`), and in `handleNextPuzzle` fall back to `filteredPuzzles.find((p) => p.number > currentNumber) ?? filteredPuzzles[0]` when `findIndex === -1`.
- **If skipped:** Hint and retry are broken whenever the `Unsolved` filter or `Due Reviews` mode is active.

### 3. Switching openings after "Drill this line" silently discards all `FSRS` reviews
- **Files:** `src/App.tsx:L52`, `src/App.tsx:L385-L389`, `src/App.tsx:L925-L941`, `src/features/openings/DrillView.tsx:L146-L151`, `src/features/openings/DrillView.tsx:L212-L238`
- **What this is:** Targeted single-line Free Run triggered via "Drill this line" in `LessonView`.
- **Problem:** Clicking another opening in the sidebar updates `selectedId` in `App.tsx` without clearing `drillLeafId`. `DrillView` sees the stale `targetLeafId` from the previous opening and sets `isFreeRun = true`, while `selectedEntry` evaluates to `null` (hiding the Free Run badge/exit button and falling back to real `FSRS` due cards in `startNextLine`). Because `isFreeRun` remains `true`, `commitAndAdvance` skips `recordCardReview`.
- **Fix:** Reset `setDrillLeafId(null)` whenever `selectedId` changes in `App.tsx`, and in `DrillView.tsx` reset `selectedVariationId = null` and `isFreeRun = false` if `targetLeafId` is not present in `variations`.
- **If skipped:** Users switching openings after "Drill this line" lose all subsequent opening drill reviews without warning.

### 4. Slow forced mate (e.g. Mate in 6) passes Mate-in-1 / Mate-in-2 puzzles
- **Files:** `src/core/puzzles/puzzleSession.ts:L86-L107`
- **What this is:** Stockfish alternate-move evaluator accepting non-book winning moves in tactical puzzles.
- **Problem:** `classifyScores` unconditionally accepts `playedScoreCp >= FORCED_MATE_CP` (`9000`), and `parseUciInfoLine` encodes each extra mate move as only `10` centipawns (`10000 - mateIn * 10`), so `deltaCp <= 50` also accepts mates up to 5 moves slower. Missing Mate in 1/2 and playing a Mate in 6 is graded as a clean first-try solve.
- **Fix:** When `bookScoreCp >= FORCED_MATE_CP`, accept only `playedScoreCp >= bookScoreCp` (equal or faster mate); apply `playedScoreCp >= FORCED_MATE_CP` and `deltaCp <= thresholdCp` only when `bookScoreCp < FORCED_MATE_CP`.
- **If skipped:** The 4,461 Mate-in-1/2/3 puzzles in the bundled Polgar 5334 pack accept missed, slower mates.

### 5. Exported backups exceed `10 MB` or `4,000`-char schema caps and fail to restore
- **Files:** `src/data/local/db.ts:L335-L347`, `src/data/local/db.ts:L604-L630`, `src/core/games/bookDeviation.ts:L62-L69`
- **What this is:** Full JSON backup export (`exportBackupJson`) and schema-validated restore (`importBackupJson`).
- **Problem:**
  1. `exportBackupJson` pretty-prints (`JSON.stringify(payload, null, 2)`) all 5,331 Polgar puzzles (`3.58 MB`) + cards (`2.84 MB`) + `reviewLog` (`4.01 MB` at 15k reviews, <8% of schema's 200k cap) = `>10 MB`, causing `importBackupJson` to reject the app's own backup (`MAX_BACKUP_BYTES = 10 MB`).
  2. `updateNodeContent` writes `comment`, `arrows`, and `highlights` without checking `MAX_COMMENT_LENGTH` (`4,000`) or `.max(64)`, and `findFirstBookDeviation` prepends `"Repertoire plays ... "` (~44 chars) onto a 4,000-char comment, producing a 4,044-char `sourceMeta.note` that fails `BackupPayloadSchema.parse` on restore.
- **Fix:** Switch `exportBackupJson` to compact `JSON.stringify(payload)` (~35% smaller), validate `NodeRecordSchema` bounds in `updateNodeContent`, and `.slice(0, MAX_COMMENT_LENGTH)` on `note` in `bookDeviation.ts`.
- **If skipped:** Active users or users with long lesson comments produce backups that cannot be restored.

### 6. Backup restore drops study streak and permanently hides bundled puzzles on v1 backups
- **Files:** `src/data/local/db.ts:L625-L650`
- **What this is:** `importBackupJson` database replacement transaction.
- **Problem:** `db.meta` is neither exported nor updated on restore. Restoring onto a new device loses `streak` and `lastStudyDate`. Restoring a v1 backup clears `puzzlePacks` and `puzzles` to `[]` while leaving `starterPuzzlesSeeded_v2` and `polgar5334Seeded_v2` set in `db.meta`, preventing bundled puzzles from ever re-seeding.
- **Fix:** Include `db.meta` in `importBackupJson`'s transaction: recompute `streak` and `lastStudyDate` from `parsed.reviewLog` (preserving v1 `BackupPayloadSchema` compatibility), set `seeded = 'true'`, and when `parsed.puzzlePacks.length === 0`, delete `*Seeded_v2` keys and invoke `void ensureStarterPuzzlesSeeded()`.
- **If skipped:** Device migration wipes study streaks; restoring a v1 backup permanently empties the Puzzles tab.

### 7. Clean solves lost on reload/close/Backup + missing `Space`/`2`/`3`/`4` puzzle shortcuts
- **Files:** `src/features/puzzles/PuzzlesView.tsx:L321-L330`, `src/features/puzzles/PuzzlesView.tsx:L617-L623`, `src/features/puzzles/PuzzlesView.tsx:L1392-L1431`, `src/features/openings/DrillView.tsx:L162-L164`, `src/App.tsx:L661`, `src/App.tsx:L1026-L1035`
- **What this is:** Post-solve rating window (`Good`/`Hard`/`Easy`) before persisting `FSRS` reviews.
- **Problem:**
  1. Clean puzzle solves defer `recordPuzzleOutcome` in memory until clicking `Next Puzzle` or React unmount; reloading/closing the tab or clicking `Backup` while on the post-solve screen loses the solve, `FSRS` update, and streak. Similarly, toggling `drillMode` in `DrillView` recreates `startNextLine` and wipes `pendingFeedback` without saving.
  2. Shortcuts modal advertises `Space` (advance) and `2`/`3`/`4` (Hard/Good/Easy) for `"Puzzles, Drill & Mistakes"`, but `PuzzlesView` only handles `Enter`, and clicking `Hard` or `Easy` cannot toggle back to `Good` (`3`).
- **Fix:** Persist clean solves immediately (or flush on `pagehide`, mode/tab switch, and before `exportBackupJson`), handle `Space`/`2`/`3`/`4` in `PuzzlesView` `postSolve`, and allow re-clicking `Hard`/`Easy` (or pressing `3`) to select `Good`.
- **If skipped:** Closing the browser after solving the last puzzle loses progress, misclicked ratings cannot revert to Good, and advertised shortcuts fail.

### 8. File uploads read entire files into memory before checking byte limits
- **Files:** `src/App.tsx:L313-L325`, `src/features/openings/ImportPgnModal.tsx:L46-L54`, `src/features/puzzles/PuzzlesView.tsx:L637-L664`, `src/data/local/db.ts:L465`
- **What this is:** Local file upload handlers for Backup JSON, `.pgn`, and Puzzle Pack JSON.
- **Problem:** All 3 inputs call `await file.text()` (and `ImportPgnModal` copies the full string into a controlled `<textarea>`) before checking `file.size`. In addition, `importPuzzlePackJson` checks `MAX_BACKUP_BYTES` (`10 MB`) instead of the unused `MAX_PUZZLE_PACK_BYTES` (`5 MB`), disagreeing with `scripts/puzzles/validate.mjs` (`5 MB`).
- **Fix:** Check `file.size` against `MAX_BACKUP_BYTES`, `MAX_PGN_BYTES`, and `MAX_PUZZLE_PACK_BYTES` on the `File` object before calling `file.text()`, and use `MAX_PUZZLE_PACK_BYTES` in `db.ts:L465`.
- **If skipped:** Picking an oversized file freezes or OOM-crashes the browser tab; 5–10 MB puzzle packs pass UI import but fail CLI validation.

### 9. Line-Walk drill never follows due opponent sidelines after the anchor move
- **Files:** `src/core/chess/drillPlanner.ts:L99-L106`, `src/core/chess/drillPlanner.ts:L130-L141`
- **What this is:** Drill planner extending a line forward from the earliest due user move (`anchor`).
- **Problem:** Forward extension selects `const dueChild = children.find((c) => isNodeDue(c)); const next = dueChild ?? children[0];`. Because every child of a user move is an opponent reply (`isUserMove === false`), `isNodeDue` always returns `false`, so `dueChild` is always `undefined` at opponent forks and the planner always walks `children[0]` even when due cards sit in `children[1]`.
- **Fix:** Precompute a bottom-up `hasDueInSubtree = new Set<string>()` across `nodes` and choose `children.find((c) => hasDueInSubtree.has(c.id)) ?? children[0]`.
- **If skipped:** Line-Walk ignores due sidelines beneath any due root/prefix move, forcing extra fragmented drill runs.

### 10. Custom-`[FEN]` / Chess960 games crash book-deviation scan and invert move colors in `PGN` import
- **Files:** `src/core/games/bookDeviation.ts:L45-L76`, `src/core/games/gameFetcher.ts:L69-L90`, `src/core/games/gameFetcher.ts:L135-L160`, `src/core/chess/pgnImport.ts:L306-L323`
- **What this is:** Chess.com/Lichess game fetching, book-deviation scanning, and custom-FEN `PGN` importing.
- **Problem:**
  1. Neither `fetchChessComGames` nor `fetchLichessGames` filters non-standard variants (`rules !== 'chess'`, `variant !== 'standard'`). `findFirstBookDeviation` parses custom `[FEN]` headers in `game.loadPgn(pgn)` but replays moves on `new Chess()` (standard start FEN) without `try/catch`, throwing `Error: Invalid move` uncaught.
  2. `pgnImport.ts` hardcodes `rootCursor.ply = 0` regardless of `[FEN]`, giving Black's first move `ply = 1` (odd) and rendering Black moves as White (`1. Nf6`) and White replies as Black (`1... e5`) across `variations.ts`, `LessonView`, and `DrillView`.
- **Fix:** Filter standard chess variants in `gameFetcher.ts`, initialize `replay` from `game.getHeaders().FEN` inside `try/catch` in `bookDeviation.ts`, and compute initial `ply` from `startFen` side-to-move and fullmove number in `pgnImport.ts`.
- **If skipped:** One Chess960/thematic game in recent history crashes mistake scanning; Black-to-move `[FEN]` study chapters invert move numbers and colors.

### 11. Daily study streak uses UTC midnight instead of local calendar date
- **Files:** `src/data/local/db.ts:L104-L121`
- **What this is:** Consecutive-day study streak calculation in `updateDailyStreak`.
- **Problem:** `todayDateKey` uses `date.toISOString().slice(0, 10)` (UTC). A user in `UTC-5` studying at 6:00 PM Monday (`Dec 28 UTC`) and 8:00 PM Tuesday (`Dec 30 UTC`) has their streak reset to `1`; studying at 6:30 PM and 7:15 PM on the same evening increments streak twice in 45 minutes.
- **Fix:** Format local `YYYY-MM-DD` using `getFullYear()`, `getMonth() + 1`, and `getDate()`, and compute yesterday via `new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)`.
- **If skipped:** Non-UTC users randomly lose streaks or double-count single evening sessions.

---

## Should Fix

### 12. Concurrent Stockfish evaluations race and mix engine lines across positions
- **Files:** `src/core/engine/stockfishWorker.ts:L116-L180`, `src/core/engine/stockfishWorker.ts:L191-L198`
- **What this is:** `StockfishWorkerEngine.evaluate()` `Web Worker` communication protocol.
- **Problem:** Concurrent `evaluate()` calls on a shared worker attach multiple `message` listeners simultaneously, overwrite the single `this.activeReject` slot, and post `position`/`go` mid-search without `stop`, resolving both Promises with mixed `MultiPvLine[]` when the first `bestmove` arrives. Also, `this.activeReject` is set before `assertSafeUciFen(fen)` runs, and `uciToSan` calls `chess.move(...)` without `try/catch`.
- **Fix:** Serialize `evaluate()` calls via `private queue = Promise.resolve()`, validate `assertSafeUciFen(fen)` before setting `activeReject`, and wrap `uciToSan`'s `chess.move` in `try/catch` (falling back to raw `uci`).
- **If skipped:** Overlapping engine requests mix evaluations from different FENs or throw uncaught move errors.

### 13. 70 duplicate positions in `5334.json` skew Due counts and double-grade shared cards
- **Files:** `public/puzzles/5334.json`, `src/features/puzzles/PuzzlesView.tsx:L282-L317`, `src/App.tsx:L222-L227`
- **What this is:** Puzzle `FSRS` card keying via `makeCardKey('puzzle', positionKey(fen), firstUci)`.
- **Problem:** `public/puzzles/5334.json` has 5,331 puzzles across 5,261 unique `(positionKey, firstUci)` keys (70 collisions across chapters). `App.tsx` counts unique due `CardRecord`s (`1`), whereas `PuzzlesView.tsx` counts all puzzles sharing that due `cardKey` (`2+`), causing sidebar vs header badge mismatches and queuing unattempted twin puzzles that grade the same `FSRS` card twice in one session.
- **Fix:** Deduplicate `dueCountInPack` and `viewMode === 'due'` `filteredPuzzles` by `cardKey` in `PuzzlesView.tsx` (preferring attempted puzzles over `unsolved`).
- **If skipped:** Due badges disagree and colliding cards get double-graded during due reviews.

### 14. Copyrighted `5.2 MB` book PDF and `2.8 MB` duplicate JSON committed to git
- **Files:** `puzzle_books/5334.pdf`, `puzzle_books/5334.json`, `.gitignore`
- **What this is:** Tracked source assets in `puzzle_books/` under a `GPL-3.0-or-later` repository.
- **Problem:** `puzzle_books/5334.pdf` (`5.2 MB` full PDF of Polgar's commercial book) and `puzzle_books/5334.json` (`2.8 MB`, byte-identical to `public/puzzles/5334.json`) are tracked in git.
- **Fix:** Run `git rm -r --cached puzzle_books/` and add `puzzle_books/` to `.gitignore`.
- **If skipped:** Copyright/DMCA takedown risk on public hosting plus `8.0 MB` of unnecessary repository bloat.

### 15. 2.5s–8s main-thread freeze on first visit re-validating 5,331 bundled puzzles
- **Files:** `src/data/local/db.ts:L531-L548`, `src/core/puzzles/puzzlePack.ts:L126-L265`
- **What this is:** First-boot seeding of `/puzzles/5334.json` via `ensureStarterPuzzlesSeeded()`.
- **Problem:** `validateAndNormalizePuzzlePack` runs synchronously on the main UI thread, replaying 16,800 plies via `new Chess(fen)` + `chess.move(san)` and running 5,331 `PuzzleRecordSchema.safeParse` calls (~2.5s blocking CPU on desktop M-series Mac, ~5–10s on mobile), even though `public/puzzles/5334.json` is already build-verified by `scripts/verify.sh` and pre-populates `"uci"` on every move.
- **Fix:** Fast-path trusted `source === 'bundled'` packs when `uci` is already populated on all moves (or run normalization inside a `Web Worker` / chunked batches), dropping main-thread blocking below 80ms.
- **If skipped:** Every new visitor experiences a multi-second total UI freeze right after first paint.

### 16. Duplicate full-table `IndexedDB` reads (`2 × 5,339` puzzles) per solve + unindexed DB mutations
- **Files:** `src/App.tsx:L170-L172`, `src/features/puzzles/PuzzlesView.tsx:L183-L188`, `src/data/local/db.ts:L247-L265`, `src/data/local/db.ts:L381`, `src/data/local/db.ts:L416`
- **What this is:** Live `IndexedDB` queries and mutation helpers in `App.tsx`, `PuzzlesView.tsx`, and `db.ts`.
- **Problem:**
  1. Both `App.tsx` and `PuzzlesView.tsx` subscribe separately to `useLiveQuery(() => db.puzzles.toArray())`, deserializing >10,600 `PuzzleRecord` objects and recomputing 5,339 card keys on every single puzzle outcome write.
  2. `upsertMistakeCards` loads `await db.cards.toArray()` instead of `db.cards.bulkGet(keys)`; `resolveRepertoireConflictsInDb` loads `await db.nodes.toArray()` instead of using the `parentPositionKey` index; `addCatalogOpeningsToRepertoire` runs 48 separate serial transactions scanning `db.cards` primary keys 48 times.
- **Fix:** Query `db.puzzles.where('packId').equals(selectedPackId)` in `PuzzlesView` (sharing due summary with `App`), use `db.cards.bulkGet` and `db.nodes.where('parentPositionKey').anyOf(...)`, and execute `addCatalogOpeningsToRepertoire` in a single transaction.
- **If skipped:** Noticeable GC/IndexedDB serialization jank on mobile after every puzzle solve and linear slowdown as tables grow.

### 17. Offline `PWA` service worker omits `/puzzles/*.json`
- **Files:** `vite.config.ts:L77-L80`, `src/data/local/db.ts:L531-L548`
- **What this is:** Workbox service-worker caching config for offline `PWA` installations.
- **Problem:** `workbox.globPatterns` (`**/*.{js,css,html,ico,png,svg,wasm}`) excludes `.json`, so going offline before background puzzle seeding finishes (or clearing IndexedDB while offline) causes `fetch('/puzzles/...')` to fail silently and leaves `Puzzles` empty.
- **Fix:** Add `puzzles/starter-tactics.json` to precache and include `.json` in `globPatterns` (both packs fit under the 5 MB `maximumFileSizeToCacheInBytes` limit) or add a `StaleWhileRevalidate` runtime cache rule for `/puzzles/*.json`.
- **If skipped:** Offline `PWA` users can land on `"No puzzle packs loaded"`.

### 18. `E2E` suite broken on `main`; DB mutations, worker protocol, and top UI regressions lack tests
- **Files:** `tests/e2e/flows.spec.ts:L423`, `tests/e2e/flows.spec.ts:L469-L471`, `scripts/verify.sh:L1-L15`, `tests/unit/`
- **What this is:** Playwright `E2E` browser tests and Vitest unit test coverage.
- **Problem:** `npm run test:e2e` currently fails on `main` because `flows.spec.ts` asserts removed `<h2>Puzzles</h2>` and old puzzle prompt header text from before commit `a624b5a`. Meanwhile, unit tests mock Dexie methods via `vi.spyOn`, leaving `recordCardReview`, `updateDailyStreak` (non-UTC), `StockfishWorkerEngine` concurrency, and Findings #1–#3 without regression tests.
- **Fix:** Update the 2 stale locators in `tests/e2e/flows.spec.ts`, add 1 E2E test covering Findings #1–#3, and add unit tests for `updateDailyStreak` local-midnight boundaries and `StockfishWorkerEngine` queued `evaluate()`.
- **If skipped:** Broken E2E tests hide real UI regressions on `main`.

### 19. Unused `stockfish` npm package (`196 MB`) + ~735 lines of duplicated validator, scripts, and UI chrome
- **Files:** `package.json:L25`, `scripts/puzzles/validate.mjs:L8-L311`, `docs/roadmap-automation/scripts/*`, `src/App.tsx:L338-L466`, `src/App.tsx:L712-L826`, `src/features/puzzles/PuzzlesView.tsx:L808-L1064`, `src/features/mistakes/MistakesView.tsx:L419-L498`
- **What this is:** Dead dependency and duplicated validation, script, and component code.
- **Problem:**
  1. `"stockfish": "^19.0.2"` (`196 MB` in `node_modules`) has zero imports anywhere (app uses static `public/engine/stockfish-19-lite-single.{js,wasm}`).
  2. `scripts/puzzles/validate.mjs` duplicates ~240 lines of `src/core/` schemas and `chess.js` move checks (and has already drifted: CLI checks prompt side-to-move vs FEN turn and odd-ply alternates, browser `puzzlePack.ts` does not).
  3. `docs/roadmap-automation/scripts/{auto_next_task.py,next_task.py}` are byte-identical copies of `scripts/*.py` (-198 lines), plus a dead stub `verify.sh` (-14 lines).
  4. Top Telemetry Header is copy-pasted 3× (~170 lines), Repertoire Queue 2× (~90 lines), and `applyUciMove` / `tryMoveUci` 6× (~55 lines).
- **Fix:** `npm uninstall stockfish`; share core puzzle validation (porting `checkPromptSideToMove` into `puzzlePack.ts`) and `applyUciMove`; delete `docs/roadmap-automation/scripts/*`; extract `<TelemetryHeader />` and `<RepertoireQueue />`.
- **If skipped:** `196 MB` unnecessary install size and divergent bug behavior across copied modules.

---

## Nice to Have

### 20. Browser globals inside `src/core/` + dead exports and unbundled fonts
- **Files:** `src/core/sound.ts:L1-L76`, `src/core/engine/stockfishWorker.ts:L71-L189`, `src/core/games/gameFetcher.ts:L14-L15`, `src/data/seed/starters.ts:L7`, `src/core/scheduler/fsrs.ts:L109-L129`, `src/index.css:L7-L9`
- **What this is:** `AGENTS.md` Rule 1 boundary (`src/core/` must have zero React/DOM dependencies), unused exports, and CSS font declarations.
- **Problem:** `src/core/sound.ts` accesses `window.AudioContext` and `localStorage` directly, and `StockfishWorkerEngine` calls `new Worker(...)` inside `src/core/engine/stockfishWorker.ts`. `DEFAULT_CHESSCOM_USER`, `DEFAULT_LICHESS_USER`, `StarterCourse`, and `replayReviewLog` have zero app callers (-29 lines), and `src/index.css` references `Space Grotesk`, `Inter`, and `JetBrains Mono` without bundling font files (while CSP `font-src 'self'` blocks external font CDNs).
- **Fix:** Move `sound.ts` and `StockfishWorkerEngine` browser worker glue to `src/lib/` (keeping pure engine/FSRS/chess logic in `src/core/`), remove dead exports, and either bundle `.woff2` fonts or trim unbundled font family names.
- **If skipped:** Browser globals stay inside `src/core/`, breaking pure-Node testability of mute/worker state.

---

## Additional Minor Fixes

- **Empty castling field passes `SAFE_UCI_FEN_RE`** (`src/core/validation/security.ts:L20-L21`, `scripts/puzzles/validate.mjs:L11-L12`): `(?:-|K?Q?k?q?)` matches `""` on double-space FENs (`"... w  - 0 1"`), crashing `new Chess(fen)` downstream. Change to `(?:-|(?! )K?Q?k?q?)`.
- **Cancelling `ImportPgnModal` conflict screen leaves unpruned opening in DB; `LessonView.saveEditor` swallows validation errors** (`src/features/openings/ImportPgnModal.tsx:L64-L83`, `src/features/openings/LessonView.tsx:L240-L264`): Delete `conflictResult.repertoire.id` if the user cancels the conflict screen (or dry-run `importPgnToNodes` first), and wrap `saveEditor` in `try/catch` showing `editorError`.
- **`extract-pdf.mjs` invalid default model and unbatched multi-page answer key** (`scripts/puzzles/extract-pdf.mjs:L8`, `scripts/puzzles/extract-pdf.mjs:L304-L318`): Change `DEFAULT_MODEL` from nonexistent `'gemini-3.8-flash'` to `'gemini-2.5-flash'`, batch selectable-text `answerPages` 1–3 pages per Gemini call, and check `finishReason === 'MAX_TOKENS'`.
- **Pass-through catalog wrapper files** (`src/data/catalog/whiteOpenings.ts`, `src/data/catalog/blackOpenings.ts`): Inline both 1-expression array spreads directly into `src/data/catalog/index.ts` (-14 lines, -2 files).

---

## Summary

- **Verdict:** Fix **#1–#7** and **#14** first — board lockups on the default screen, silently dropped `FSRS` drill/puzzle reviews, unrestorable backups, and the tracked `5.2 MB` commercial PDF carry immediate user and repository risk.
- **Lean potential:** `-780` source/script lines (`-142,676` lines including duplicate `puzzle_books/5334.json`), `-1` npm dependency (`stockfish`, `-196 MB` in `node_modules`), `-8.0 MB` git blobs.
