# Project Roadmap — Book-Sourced Chess Puzzles

## Tasks

### Phase 1 — Schemas & Core Puzzle Domain
- [x] **T01 — Extend Zod schemas for puzzles and backup payload**
  - Files: `src/core/validation/schemas.ts`, `src/core/validation/security.ts`
  - Spec: Add `'puzzle'` to `CardKindSchema`. Add `PuzzleMoveSchema` (`{ uci?, san, altSans?, altUcis? }`), `PuzzleRecordSchema` (`id`, `packId`, `number`, `chapter`, `fen`, `positionKey`, `sideToMove`, `prompt`, `solutionUcis`, `solutionSans`, `altUcisByPly?`, `explanation?`, `themes?`, `pageRef?`, `status: 'unsolved' | 'solved' | 'failed'`, `lastAttemptedAt?`), `PuzzlePackSchema` (`id`, `title`, `author?`, `description?`, `source: 'bundled' | 'imported'`, `puzzleCount`, `chapters`, `createdAt`, `updatedAt`), and `PuzzlePackFileSchema` (portable JSON format). Update `BackupPayloadSchema` with optional `puzzlePacks` (max 200, default `[]`) and `puzzles` (max 50_000, default `[]`) so v1 backups remain 100% compatible. Enforce strict string/array bounds matching `security.ts`.
  - Done: `npm run build` and `npm test` pass with new schemas exported and typed.

- [x] **T02 — Implement core puzzle pack validator and session evaluator**
  - Files: `src/core/puzzles/puzzlePack.ts`, `src/core/puzzles/puzzleSession.ts`, `src/core/engine/stockfishWorker.ts`, `src/core/chess/positionKey.ts`, `src/core/scheduler/fsrs.ts`, `tests/unit/puzzles.test.ts`
  - Spec: Create pure-TS `src/core/puzzles/puzzlePack.ts` (`validateAndNormalizePuzzlePack(raw, opts?)` returning normalized pack + puzzles or structured errors `{ puzzleNumber, pageRef, reason }`, validating FENs and walking solution + even-ply alternatives with `chess.js`; `makePuzzleCardKey(puzzle)` using `makeCardKey('puzzle', puzzle.positionKey, puzzle.solutionUcis[0])`) and `src/core/puzzles/puzzleSession.ts` (`evaluatePuzzleMove(puzzle, plyIndex, playedUci)` returning `'solved' | 'advance' | 'book-alternate-solved' | 'non-book'`; `checkAlternateMoveWithEngine(engine, fen, bookUci, playedUci, opts?)` evaluating `multiPv: 4, depth: 12`, accepting forced mate `scoreCp >= 9000` or within `thresholdCp` 50cp, and falling back to evaluating post-`playedUci` vs post-`bookUci` if not in top-4). Add `tests/unit/puzzles.test.ts` covering pack validation, `evaluatePuzzleMove`, and mocked `EngineEvaluator` cases.
  - Done: `npm test` passes all unit tests including `tests/unit/puzzles.test.ts`.

### Phase 2 — Local Storage & Bundled Starter Pack
- [x] **T03 — Upgrade Dexie DB for puzzle packs, FSRS outcomes, and backup**
  - Files: `src/data/local/db.ts`, `src/core/puzzles/puzzlePack.ts`, `src/core/validation/schemas.ts`
  - Spec: Upgrade `ChessLabDB` with `this.version(2).stores({ puzzlePacks: 'id, source, updatedAt', puzzles: 'id, packId, [packId+chapter], [packId+number], positionKey' })`. Implement `ensureStarterPuzzlesSeeded()` (fetches `/puzzles/starter-tactics.json` once if `meta['starterPuzzlesSeeded'] !== '1'`, gracefully no-ops offline), `importPuzzlePackJson(rawJson, source?)` (size-checked with `MAX_BACKUP_BYTES`, `safeJsonParse`, `validateAndNormalizePuzzlePack`, transactional Dexie write), `deletePuzzlePack(packId)`, and `recordPuzzleOutcome(puzzle, { solvedCleanly, rating, durationMs })` (updates puzzle `status` + `lastAttemptedAt`, lazily creates `cardKind: 'puzzle'` `CardRecord`, schedules via `scheduleReview`, appends `reviewLog`, updates daily streak). Include `puzzlePacks` and `puzzles` in `exportBackupJson()` and `importBackupJson()`.
  - Done: `npm run build` and `npm test` pass cleanly.

- [x] **T04 — Add starter puzzle pack and CLI puzzle validator**
  - Files: `public/puzzles/starter-tactics.json`, `scripts/puzzles/validate.mjs`, `package.json`, `src/core/puzzles/puzzlePack.ts`
  - Spec: Create standalone Node ESM script `scripts/puzzles/validate.mjs` validating any puzzle pack JSON against Zod + `chess.js` (legal FEN, side-to-move, every solution and alternative move legal), printing pass summary (`✓ N/N puzzles valid`) or line-by-line error table and exiting 1 on error. Add `"validate-puzzles": "node scripts/puzzles/validate.mjs"` to `package.json`. Create `public/puzzles/starter-tactics.json` with 8–10 classic public-domain multi-move tactical puzzles across 2 chapters (`Chapter 1: Mate in 2`, `Chapter 2: Tactical Motifs`), each with prompt, multi-move solution, and short explanation.
  - Done: `npm run validate-puzzles -- public/puzzles/starter-tactics.json` exits 0 and reports all starter puzzles valid.

### Phase 3 — Puzzles UI, Offline Extractor & E2E
- [x] **T05 — Build PuzzlesView UI and wire into App sidebar**
  - Files: `src/features/puzzles/PuzzlesView.tsx`, `src/App.tsx`, `src/components/ChessBoard.tsx`, `src/features/openings/DrillView.tsx`, `src/data/local/db.ts`
  - Spec: Create `src/features/puzzles/PuzzlesView.tsx` with pack selector, Import JSON Pack (`<input type="file" accept=".json">`), Delete Pack button, Book Order vs Due Reviews (FSRS) mode toggle with due count badge, chapter selector, status filter (`All | Unsolved | Failed | Solved`), and progress bar. Render `ChessBoard` (`orientation = puzzle.sideToMove`) with `#number · Chapter · Prompt` header and optional `pageRef`. Play ~250ms opponent auto-reply on book moves; on non-book moves lazily instantiate `StockfishWorkerEngine` (ref-held, terminated on unmount) showing `"Checking alternate with Stockfish..."`, valid-alternate banner with `"Count as Solved"`, or wrong-move revert (`Again` FSRS) + `Hint` arrow + `Show Solution`. Show post-solve panel with book explanation, clickable solution move list, `Hard`/`Easy` FSRS overrides, and `Next Puzzle` (`Enter`). Update `src/App.tsx` to add `'puzzles'` to `Section`, call `ensureStarterPuzzlesSeeded()`, add sidebar `Puzzles` button (`Puzzle` icon) with live due count badge, and render `<PuzzlesView />`.
  - Done: `npm run build` and `npm test` pass with Puzzles tab wired and typechecked.

- [x] **T06 — Add offline PDF-to-JSON extraction CLI**
  - Files: `scripts/puzzles/extract-pdf.mjs`, `package.json`, `scripts/puzzles/validate.mjs`
  - Spec: Create standalone Node ESM CLI `scripts/puzzles/extract-pdf.mjs` accepting `--pdf`, `--title`, `--puzzles`, `--answers`, `--out`. Uses `pdftoppm` to render puzzle/answer pages to PNGs in a temp dir and `pdftotext` for selectable answer-key text. Calls Gemini API (`GEMINI_API_KEY` env var via native `fetch`) with structured JSON output to parse answer keys, reconstruct FENs + prompts from diagram PNGs, join by puzzle number, run `chess.js` self-check with up to 2 error-feedback retries per failing puzzle, write verified puzzles to `--out` and still-failing puzzles to `<out>.flagged.json`. Add `"extract-puzzles": "node scripts/puzzles/extract-pdf.mjs"` to `package.json`.
  - Done: `node --check scripts/puzzles/extract-pdf.mjs` and `npm run build` pass.

- [x] **T07 — Add Playwright E2E smoke test for Puzzles**
  - Files: `tests/e2e/flows.spec.ts`, `src/features/puzzles/PuzzlesView.tsx`, `src/App.tsx`
  - Spec: Add a Puzzles smoke flow in `tests/e2e/flows.spec.ts` (open Puzzles tab, solve a starter puzzle, verify progress increments, import a valid JSON pack). Run `npm run test:e2e` and verify all E2E tests pass.
  - Done: `npm run test:e2e` and `bash scripts/verify.sh` pass.

### Phase 4 — Opening Depth & Versioned Catalog Auto-Sync
- [x] **T08 — Extend Dutch Defense sidelines & add catalog depth unit test**
  - Files: `src/data/catalog/blackD4Flank.ts`, `tests/unit/catalog.test.ts`
  - Spec: Extend the 3 Dutch Defense 7-move branches (`7...Bg4`, `7...g6`, `7...Nc6`) in `src/data/catalog/blackD4Flank.ts` to 9–10 full moves with coaching comments and board annotations. Add `tests/unit/catalog.test.ts` parsing all 50 catalog openings via `parsePgnToTree` + `extractVariations` and asserting every leaf variation is `>= 16` ply (8 full moves).
  - Done: `npm test` passes including `tests/unit/catalog.test.ts` with all 50 openings >= 16 ply on every leaf variation.

- [x] **T09 — Versioned catalog auto-sync preserving FSRS & user edits**
  - Files: `src/data/catalog/index.ts`, `src/data/local/db.ts`, `src/core/validation/schemas.ts`, `tests/unit/catalogSync.test.ts`
  - Spec: Add `CATALOG_VERSION` (`2`) in `src/data/catalog/index.ts`. In `ensureSeeded()`, compare stored `meta.catalogVersion` against `CATALOG_VERSION`; when outdated, auto-sync any bundled repertoire currently installed in `db.repertoires`. Implement `syncCatalogOpeningInRepertoire` so existing nodes matched by `(parentPositionKey, uci)` preserve user-customized `comment`, `arrows`, `highlights`, and `exercise` (add optional `userEdited?: boolean` set in `updateNodeContent`, keeping `BackupPayloadSchema` backwards-compatible with v1), leaving `db.cards` and `db.reviewLog` untouched. Add `tests/unit/catalogSync.test.ts` verifying stale repertoires auto-upgrade to 8+ moves while preserving existing FSRS `CardRecord` state and user-edited node comments/arrows.
  - Done: `npm test` and `bash scripts/verify.sh` pass with `tests/unit/catalogSync.test.ts` green.

### Phase 5 — Traps & Ideas Data Across All 50 Catalog Openings
- [x] **T10 — Extend CatalogOpening schema and populate whiteE4.ts traps & cheatSheets**
  - Files: `src/data/catalog/types.ts`, `src/data/catalog/index.ts`, `src/data/catalog/whiteE4.ts`, `tests/unit/catalog.test.ts`
  - Spec: Extend `CatalogOpening` in `src/data/catalog/types.ts` with `OpeningCheatSheet` (`yourGoals: string[]; watchOutFor: string[]; keySquaresOrPlans: string[]`), `OpeningTrap` (`title: string; kind: 'set' | 'avoid'; setupUcis: string[]; puzzlePly: number; expectedUci: string; explanation: string; arrows: Arrow[]`), plus temporarily optional `summary?: string`, `vibe?: string`, `cheatSheet?: OpeningCheatSheet`, `traps?: OpeningTrap[]`. Re-export these types from `src/data/catalog/index.ts`. Author curated `summary`, `vibe`, `cheatSheet`, and 2–4 authentic legal traps for every opening in `src/data/catalog/whiteE4.ts`. Extend `tests/unit/catalog.test.ts` to validate legal UCI/FEN moves (`isSafeUciFen`) and non-empty metadata for every populated opening.
  - Done: `npm test` and `bash scripts/verify.sh` pass with all `whiteE4.ts` openings validated.

- [x] **T11 — Author traps, cheatSheets, summaries, and vibes for whiteD4Flank.ts**
  - Files: `src/data/catalog/whiteD4Flank.ts`, `tests/unit/catalog.test.ts`
  - Spec: Author curated `summary`, `vibe`, `cheatSheet`, and 2–4 authentic legal `traps` (`kind: 'set' | 'avoid'`, legal `setupUcis` + `expectedUci`, coaching `explanation`, `arrows`) for every opening in `src/data/catalog/whiteD4Flank.ts`. Ensure `tests/unit/catalog.test.ts` validates every move and `isSafeUciFen`.
  - Done: `npm test` and `bash scripts/verify.sh` pass with all `whiteD4Flank.ts` openings validated.

- [x] **T12 — Author traps, cheatSheets, summaries, and vibes for blackE4.ts**
  - Files: `src/data/catalog/blackE4.ts`, `tests/unit/catalog.test.ts`
  - Spec: Author curated `summary`, `vibe`, `cheatSheet`, and 2–4 authentic legal `traps` (`kind: 'set' | 'avoid'`, legal `setupUcis` + `expectedUci`, coaching `explanation`, `arrows`) for every opening in `src/data/catalog/blackE4.ts`. Ensure `tests/unit/catalog.test.ts` validates every move and `isSafeUciFen`.
  - Done: `npm test` and `bash scripts/verify.sh` pass with all `blackE4.ts` openings validated.

- [x] **T13 — Author traps & cheatSheets for blackD4Flank.ts and require metadata**
  - Files: `src/data/catalog/blackD4Flank.ts`, `src/data/catalog/types.ts`, `tests/unit/catalog.test.ts`
  - Spec: Author curated `summary`, `vibe`, `cheatSheet`, and 2–4 authentic legal `traps` for every opening in `src/data/catalog/blackD4Flank.ts`. Make `summary`, `vibe`, `cheatSheet`, and `traps` required fields on `CatalogOpening` in `src/data/catalog/types.ts`. Assert in `tests/unit/catalog.test.ts` that all 50 openings have non-empty `summary`, `vibe`, `cheatSheet`, and 2–4 legal traps.
  - Done: `npm test` and `bash scripts/verify.sh` pass with all 50 openings strictly typed and validated.

### Phase 6 — Traps & Ideas UI, Learn Redesign, Library Cards & E2E
- [x] **T14 — Add TrapsIdeasView and wire Traps & Ideas tab**
  - Files: `src/features/openings/TrapsIdeasView.tsx`, `src/App.tsx`, `src/data/catalog/index.ts`
  - Spec: Create `src/features/openings/TrapsIdeasView.tsx` with: (1) interactive "Watch & Punish" traps — pick a trap card (`Trap You Set` vs `Trap to Avoid`), auto-play `setupUcis` up to `puzzlePly`, let the user play `expectedUci` on `ChessBoard` with instant feedback, arrows, and plain-English explanation (no extra FSRS cards added); (2) scannable 3-column Cheat Sheet (`Your Goals`, `Watch Out For`, `Key Squares & Plans`); (3) graceful fallback note for custom user-imported PGNs not in the bundled catalog. Wire into `src/App.tsx` in order: `Learn` -> `Traps & Ideas` -> `Practice`.
  - Done: `npm run build`, `npm test`, and `bash scripts/verify.sh` pass with `Traps & Ideas` tab working.

- [x] **T15 — Redesign LessonView with chapter list and full interactive move strip**
  - Files: `src/features/openings/LessonView.tsx`
  - Spec: Remove the disconnected bottom `Choose Continuation` card, partial `Line Path` box, and hidden variation dropdown. Add a compact scrollable always-visible chapter list at the top of the right panel showing all named variations with move preview and progress bar. Opening an opening starts on the Main Line at move 1 ready; clicking another chapter jumps directly to that chapter's split move while keeping earlier shared moves visible and clickable. Display the active chapter's full 8–12 move sequence upfront as paired numbered moves (`1. e4 Nf6  2. e5 Nd5 ...`), distinguishing shared stem moves from chapter-specific moves. At split points where other chapters branch off, show a subtle inline branch badge + colored candidate arrow on the board for 1-click switching. Keep `←`/`→` stepping and board play; reaching the last move shows `"Practice this chapter"` and `"Next chapter →"` actions.
  - Done: `npm run build`, `npm test`, and `bash scripts/verify.sh` pass with redesigned `LessonView`.

- [x] **T16 — Add MiniBoard SVG thumbnail, progressive Library cards, and humanized labels**
  - Files: `src/components/MiniBoard.tsx`, `src/features/openings/OpeningCatalogModal.tsx`, `src/App.tsx`, `src/components/RepertoireQueue.tsx`, `src/features/openings/LessonView.tsx`
  - Spec: Create pure-SVG `src/components/MiniBoard.tsx` (~50 lines, zero Chessground instances) rendering a FEN thumbnail oriented for the opening's color. Update `OpeningCatalogModal.tsx` keeping the top search & filter bar intact; each card shows `MiniBoard` tabiya thumbnail, Opening Title, color indicator, friendly `vibe` badge, `"N chapters"` & `"M traps"` pill, 1-line `summary`, and collapsible `"Details & chapters"` toggle revealing variation chips, full theoretical description, and ECO code. Humanize UI labels across `App.tsx`, `RepertoireQueue.tsx`, and `LessonView.tsx`: mode tabs `Learn` -> `Traps & Ideas` -> `Practice` (replacing `Drill (FSRS)`), header badge softened from `FSRS v4` to `Offline Trainer`, sidebar heading renamed from `Repertoire Queue` to `My Openings`, welcome banner copy simplified to plain English, and `Ply N` replaced with `Move N`.
  - Done: `npm run build`, `npm test`, and `bash scripts/verify.sh` pass with `MiniBoard`, progressive cards, and humanized labels.

- [ ] **T17 — Update and expand Playwright E2E tests for redesigned opening flow**
  - Files: `tests/e2e/flows.spec.ts`
  - Spec: Update E2E selectors for `Practice` tab, always-visible chapter list + full move strip (replacing `Choose Continuation`), and humanized labels (`My Openings`, `Move N`). Add E2E coverage for `Traps & Ideas` interactive trap solving and progressive-disclosure Library cards (`Details & chapters` toggle + `MiniBoard`). Run `npm run test:e2e` and `bash scripts/verify.sh` until `VERIFY_OK`.
  - Done: `npm run test:e2e` and `bash scripts/verify.sh` pass with `VERIFY_OK`.
