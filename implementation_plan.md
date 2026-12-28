# Opening Experience Redesign Plan

Aligns all four areas resolved during `/grill-me` while respecting `src/core/` pure-TS rules, FSRS `makeCardKey` invariants, and v1 `BackupPayloadSchema` compatibility.

---

## 1. 8–12 Move Depth Guarantee & Seamless Catalog Auto-Sync

> [!IMPORTANT]
> 363 of 366 catalog variations already reach 8–13 moves; stale 3–6 move Alekhine lines came from `ensureSeeded()` skipping updates on already-seeded IndexedDB databases.

- **Extend remaining short sidelines ([blackD4Flank.ts](file:///Users/xeyyam/Documents/chess-project/src/data/catalog/blackD4Flank.ts#L1499-L1640))**:
  - Extend the 3 Dutch Defense 7-move branches (`7...Bg4`, `7...g6`, `7...Nc6`) to 9–10 full moves with coaching comments and board annotations.
  - Add a unit test in `tests/unit/` parsing all 50 catalog openings via `parsePgnToTree` + `extractVariations` and asserting **every leaf variation is `>= 16` ply (8 full moves)**.
- **Versioned Auto-Sync Preserving FSRS & User Edits ([db.ts](file:///Users/xeyyam/Documents/chess-project/src/data/local/db.ts#L179-L368))**:
  - Add `CATALOG_VERSION` in `src/data/catalog/index.ts`.
  - During `ensureSeeded()`, compare stored `meta.catalogVersion` against `CATALOG_VERSION`. When outdated, automatically sync any bundled repertoire currently installed in `db.repertoires`.
  - Update `importRepertoireFromPgn` / `syncCatalogOpeningInRepertoire` so existing nodes matched by `(parentPositionKey, uci)` preserve user-customized `comment`, `arrows`, `highlights`, and `exercise` (detected by comparing against previous or non-bundled edits, or a lightweight `userEdited?: boolean` flag on `updateNodeContent`), while leaving `db.cards` and `db.reviewLog` untouched.

---

## 2. New "Traps & Ideas" Tab (`Learn → Traps & Ideas → Practice`)

```mermaid
flowchart LR
  Learn["1. Learn (Chapters)"] --> Traps["2. Traps & Ideas"]
  Traps --> Practice["3. Practice (Spaced Repetition)"]
```

- **Catalog Data Schema ([types.ts](file:///Users/xeyyam/Documents/chess-project/src/data/catalog/types.ts))**:
  - Extend `CatalogOpening` (static catalog metadata, zero DB/backup schema breakage) with:
    - `summary`: 1-sentence plain-English hook for non-technical players.
    - `vibe`: short friendly style badge (e.g., `"Counterattacking"`, `"Classic Attack"`, `"Rock Solid"`).
    - `cheatSheet`: `{ whiteGoals / yourGoals: string[]; watchOutFor: string[]; keySquaresOrPlans: string[] }`.
    - `traps`: 2–4 curated `OpeningTrap` entries per opening (`title`, `kind: 'set' | 'avoid'`, `setupUcis` / `pgn`, `puzzlePly`, `expectedUci`, `explanation`, `arrows`).
  - Author curated `summary`, `vibe`, `cheatSheet`, and 2–4 authentic opening traps across all 50 catalog openings (validated in Vitest for legal moves & `isSafeUciFen`).
- **`TrapsIdeasView.tsx` (`src/features/openings/TrapsIdeasView.tsx`)**:
  - **Interactive "Watch & Punish" Traps**: pick a trap card (`Trap You Set` vs `Trap to Avoid`), watch the board auto-play up to the opponent's greedy mistake / bait, and play the winning refutation (or safe dodge) on `ChessBoard` with instant feedback, arrows, and plain-English explanation. No extra FSRS cards added to daily review queue.
  - **Quick-Glance Cheat Sheet**: scannable 3-column/card overview of main plans, piece targets, and common pitfalls.
  - Graceful fallback note for custom user-imported PGNs that aren't in the bundled 50-opening catalog.

---

## 3. Natural Line Choosing in Learn Mode ([LessonView.tsx](file:///Users/xeyyam/Documents/chess-project/src/features/openings/LessonView.tsx))

- **Remove Disconnected Navigation**: Delete the bottom `Choose Continuation` card and partial `Line Path` box, and remove the hidden variation dropdown.
- **Always-Visible Chapter List**:
  - Compact scrollable chapter list at the top of the right panel showing all named variations (`Main Line`, `Four Pawns Attack`, etc.) with move preview + progress bar.
  - **Initial load**: selecting an opening opens **Main Line at the start (before move 1 / move 1 ready)** so newcomers start cleanly from the beginning.
  - **Switching chapters**: clicking another chapter jumps directly to that chapter's split move while keeping earlier shared moves visible and clickable in the move strip.
- **Full Interactive Move Strip + Crossroads Cues**:
  - Display the active chapter's **entire 8–12 move sequence** upfront as paired numbered moves (`1. e4 Nf6  2. e5 Nd5 ...`), distinguishing shared stem moves from chapter-specific moves.
  - At split points where other chapters branch off, show a subtle inline branch badge + colored candidate arrow on the board so switching branches in context is 1 click.
  - Step smoothly with `←` / `→` or board play; reaching the last move of a chapter displays **"Practice this chapter"** + **"Next chapter →"** actions.

---

## 4. Friendlier Library Cards & Humanized Opening UI

- **Library Modal Cards ([OpeningCatalogModal.tsx](file:///Users/xeyyam/Documents/chess-project/src/features/openings/OpeningCatalogModal.tsx))**:
  - **Keep existing top search & filter bar intact** (`Side`, `Category`, `Status`, `Tags`, `Add All`).
  - **Lightweight Static SVG `MiniBoard` (`src/components/MiniBoard.tsx`)**: pure SVG FEN thumbnail (~50 lines, zero Chessground instances) rendering each opening's signature tabiya position oriented for the opening's color.
  - **Progressive Disclosure Card Layout**:
    - Mini-board thumbnail + Opening Title + Color indicator + friendly `vibe` badge + `"N chapters"` & `"M traps"` pill.
    - 1-line plain-English `summary` instead of dense variation lists.
    - Collapsible **"Details & chapters"** toggle revealing the variation chips, full theoretical description, and ECO code (`C60–C99`) only when wanted.
- **Humanized Opening Screen Labels ([App.tsx](file:///Users/xeyyam/Documents/chess-project/src/App.tsx), [RepertoireQueue.tsx](file:///Users/xeyyam/Documents/chess-project/src/components/RepertoireQueue.tsx), [LessonView.tsx](file:///Users/xeyyam/Documents/chess-project/src/features/openings/LessonView.tsx))**:
  - Top mode tabs reordered & renamed: **`Learn`** → **`Traps & Ideas`** → **`Practice`** (replacing `Drill (FSRS)`).
  - Header badge softened from `FSRS v4` to `Offline Trainer` (or subtle subtitle), sidebar heading renamed from `Repertoire Queue` to **`My Openings`**, welcome banner copy simplified to plain English, and `Ply N` replaced with **`Move N`**.

---

## 5. Tests & Verification

- **Unit Tests (`tests/unit/`)**:
  - Catalog integrity test verifying all 50 openings have `>= 8` full moves on every variation, valid `summary`/`vibe`/`cheatSheet`, and legal UCI/FEN moves on every trap.
  - DB auto-sync test verifying stale v1 repertoires auto-upgrade to 8+ moves while preserving existing FSRS `CardRecord` state and user-edited node comments/arrows.
- **E2E Tests ([flows.spec.ts](file:///Users/xeyyam/Documents/chess-project/tests/e2e/flows.spec.ts))**:
  - Update selectors for `Practice` tab, always-visible Chapter list + Full Move Strip (replacing `Choose Continuation`), and add coverage for `Traps & Ideas` interactive trap solving + progressive-disclosure Library cards.
- **Final Gate**: Run `bash scripts/verify.sh` and confirm `VERIFY_OK`.
