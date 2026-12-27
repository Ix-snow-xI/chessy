import { Chess } from 'chess.js';
import { applyUciMove, makeCardKey, positionKey } from '../chess/positionKey';
import { isCardDue } from '../scheduler/fsrs';
import {
  PuzzlePackFilePuzzleSchema,
  PuzzlePackFileSchema,
  PuzzlePackSchema,
  PuzzleRecordSchema,
  type CardRecord,
  type PuzzleMove,
  type PuzzlePack,
  type PuzzlePackFilePuzzle,
  type PuzzleRecord,
} from '../validation/schemas';

export interface PuzzleValidationError {
  puzzleNumber: number;
  pageRef?: string;
  reason: string;
}

export interface ValidatePuzzlePackOptions {
  source?: 'bundled' | 'imported';
  packId?: string;
  now?: Date;
}

export type ValidatePuzzlePackResult =
  | {
      ok: true;
      pack: PuzzlePack;
      puzzles: PuzzleRecord[];
      errors: [];
    }
  | {
      ok: false;
      errors: PuzzleValidationError[];
    };

function slugifyId(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function tryMoveSan(fen: string, san: string): string | null {
  const chess = new Chess(fen);
  try {
    const mv = chess.move(san);
    if (!mv) return null;
    return `${mv.from}${mv.to}${mv.promotion ?? ''}`;
  } catch {
    return null;
  }
}

function checkPromptSideToMove(prompt: string | undefined, turn: 'w' | 'b'): string | null {
  if (!prompt) return null;
  const mentionsWhite = /\bwhite to move\b/i.test(prompt);
  const mentionsBlack = /\bblack to move\b/i.test(prompt);
  if (mentionsWhite && !mentionsBlack && turn !== 'w') {
    return 'Prompt states White to move, but FEN side-to-move is Black (b).';
  }
  if (mentionsBlack && !mentionsWhite && turn !== 'b') {
    return 'Prompt states Black to move, but FEN side-to-move is White (w).';
  }
  return null;
}

type ValidatePuzzleLineResult =
  | {
      ok: true;
      posKey: string;
      sideToMove: 'w' | 'b';
      solutionUcis: string[];
      solutionSans: string[];
      altUcisByPly: Record<string, string[]> | undefined;
      normalizedMoves: PuzzleMove[];
    }
  | {
      ok: false;
      error: PuzzleValidationError;
    };

function validatePuzzleLine(
  puzzle: PuzzlePackFilePuzzle,
  puzzleNumber: number,
): ValidatePuzzleLineResult {
  const pageRef = puzzle.pageRef;
  let chess: Chess;
  let posKey: string;
  try {
    chess = new Chess(puzzle.fen);
    posKey = positionKey(puzzle.fen);
  } catch (err) {
    return {
      ok: false,
      error: {
        puzzleNumber,
        pageRef,
        reason: err instanceof Error ? `Invalid FEN: ${err.message}` : 'Invalid FEN.',
      },
    };
  }

  const sideToMove = chess.turn();
  const sideMismatch = checkPromptSideToMove(puzzle.prompt, sideToMove);
  if (sideMismatch) {
    return { ok: false, error: { puzzleNumber, pageRef, reason: sideMismatch } };
  }

  const solutionUcis: string[] = [];
  const solutionSans: string[] = [];
  const altMap: Record<string, string[]> = {};
  const normalizedMoves: PuzzleMove[] = [];

  for (let ply = 0; ply < puzzle.moves.length; ply++) {
    const moveSpec = puzzle.moves[ply];
    const currentFen = chess.fen();

    let mainMove;
    try {
      mainMove = chess.move(moveSpec.san);
    } catch {
      mainMove = null;
    }

    if (!mainMove) {
      return {
        ok: false,
        error: {
          puzzleNumber,
          pageRef,
          reason: `Illegal SAN move "${moveSpec.san}" at ply ${ply + 1}.`,
        },
      };
    }

    const mainUci = `${mainMove.from}${mainMove.to}${mainMove.promotion ?? ''}`;
    if (moveSpec.uci && moveSpec.uci !== mainUci) {
      return {
        ok: false,
        error: {
          puzzleNumber,
          pageRef,
          reason: `Move UCI "${moveSpec.uci}" does not match SAN "${moveSpec.san}" (${mainUci}) at ply ${ply + 1}.`,
        },
      };
    }

    const plyAlts = new Set<string>();
    for (const altUci of moveSpec.altUcis ?? []) {
      const validAlt = applyUciMove(currentFen, altUci)?.uci ?? null;
      if (!validAlt) {
        return {
          ok: false,
          error: {
            puzzleNumber,
            pageRef,
            reason: `Illegal alternate UCI move "${altUci}" at ply ${ply + 1}.`,
          },
        };
      }
      if (ply % 2 === 0 && validAlt !== mainUci) plyAlts.add(validAlt);
    }

    for (const altSan of moveSpec.altSans ?? []) {
      const validAlt = tryMoveSan(currentFen, altSan);
      if (!validAlt) {
        return {
          ok: false,
          error: {
            puzzleNumber,
            pageRef,
            reason: `Illegal alternate SAN move "${altSan}" at ply ${ply + 1}.`,
          },
        };
      }
      if (ply % 2 === 0 && validAlt !== mainUci) plyAlts.add(validAlt);
    }

    if (ply % 2 === 0 && plyAlts.size > 0) {
      altMap[String(ply)] = Array.from(plyAlts);
    }

    solutionUcis.push(mainUci);
    solutionSans.push(mainMove.san);
    normalizedMoves.push({
      ...moveSpec,
      san: mainMove.san,
      uci: moveSpec.uci ?? mainUci,
    });
  }

  return {
    ok: true,
    posKey,
    sideToMove,
    solutionUcis,
    solutionSans,
    altUcisByPly: Object.keys(altMap).length > 0 ? altMap : undefined,
    normalizedMoves,
  };
}

/** Validates and normalizes a single raw puzzle candidate against the schema and chess.js rules. */
export function validatePuzzleCandidate(
  rawPuzzle: unknown,
  fallbackNumber = 1,
): { ok: true; puzzle: PuzzlePackFilePuzzle } | { ok: false; error: PuzzleValidationError } {
  const rec = rawPuzzle && typeof rawPuzzle === 'object' ? (rawPuzzle as Record<string, unknown>) : null;
  const puzzleNumber =
    rec && typeof rec.number === 'number' && Number.isInteger(rec.number) && rec.number > 0
      ? rec.number
      : fallbackNumber;
  const pageRef = rec && typeof rec.pageRef === 'string' ? rec.pageRef : undefined;

  const parsed = PuzzlePackFilePuzzleSchema.safeParse(rawPuzzle);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const subPath = firstIssue ? firstIssue.path.join('.') : '';
    const msg = firstIssue ? firstIssue.message : 'Invalid puzzle schema';
    return {
      ok: false,
      error: {
        puzzleNumber,
        pageRef,
        reason: subPath ? `${subPath}: ${msg}` : msg,
      },
    };
  }

  const lineRes = validatePuzzleLine(parsed.data, parsed.data.number ?? puzzleNumber);
  if (!lineRes.ok) return lineRes;
  return {
    ok: true,
    puzzle: {
      ...parsed.data,
      moves: lineRes.normalizedMoves,
    },
  };
}

function extractRawPuzzleMeta(
  raw: unknown,
  idx: number,
): { puzzleNumber: number; pageRef?: string } {
  if (raw && typeof raw === 'object' && 'puzzles' in raw) {
    const list = (raw as { puzzles?: unknown }).puzzles;
    if (Array.isArray(list)) {
      const item = list[idx];
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const puzzleNumber =
          typeof rec.number === 'number' && Number.isInteger(rec.number) && rec.number > 0
            ? rec.number
            : idx + 1;
        const pageRef = typeof rec.pageRef === 'string' && rec.pageRef ? rec.pageRef : undefined;
        return { puzzleNumber, pageRef };
      }
    }
  }
  return { puzzleNumber: idx + 1 };
}

/**
 * Validates and normalizes a puzzle pack JSON payload against the schema and chess.js rules,
 * walking the main solution line and validating even-ply alternate moves.
 */
export function validateAndNormalizePuzzlePack(
  raw: unknown,
  opts: ValidatePuzzlePackOptions = {},
): ValidatePuzzlePackResult {
  const parsed = PuzzlePackFileSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: PuzzleValidationError[] = parsed.error.issues.map((issue) => {
      if (issue.path[0] === 'puzzles' && typeof issue.path[1] === 'number') {
        const meta = extractRawPuzzleMeta(raw, issue.path[1]);
        const subPath = issue.path.slice(2).join('.');
        return {
          puzzleNumber: meta.puzzleNumber,
          pageRef: meta.pageRef,
          reason: subPath ? `${subPath}: ${issue.message}` : issue.message,
        };
      }
      const fieldPath = issue.path.join('.');
      return {
        puzzleNumber: 0,
        reason: fieldPath ? `${fieldPath}: ${issue.message}` : issue.message,
      };
    });
    return { ok: false, errors };
  }

  const file = parsed.data;
  const nowIso = (opts.now ?? new Date()).toISOString();
  const packId = opts.packId ?? file.id ?? (slugifyId(file.title) || 'puzzle-pack');
  const source = opts.source ?? 'imported';

  const errors: PuzzleValidationError[] = [];
  const puzzles: PuzzleRecord[] = [];
  const seenChapters = new Set<string>(file.chapters ?? []);
  const seenIds = new Set<string>();

  for (let i = 0; i < file.puzzles.length; i++) {
    const rawPuzzle = file.puzzles[i];
    const puzzleNumber = rawPuzzle.number ?? i + 1;
    const pageRef = rawPuzzle.pageRef;

    let posKey: string;
    let sideToMove: 'w' | 'b';
    let solutionUcis: string[];
    let solutionSans: string[];
    let altUcisByPly: Record<string, string[]> | undefined;

    // Bundled packs are build-verified by scripts/verify.sh; skip chess.js move replay when UCIs are pre-populated.
    const canFastPath =
      source === 'bundled' &&
      rawPuzzle.moves.every(
        (m) => m.uci !== undefined && !m.altSans?.length && !m.altUcis?.length,
      );

    if (canFastPath) {
      try {
        posKey = positionKey(rawPuzzle.fen);
      } catch (err) {
        errors.push({
          puzzleNumber,
          pageRef,
          reason: err instanceof Error ? `Invalid FEN: ${err.message}` : 'Invalid FEN.',
        });
        continue;
      }
      sideToMove = posKey.split(' ')[1] as 'w' | 'b';
      solutionUcis = rawPuzzle.moves.map((m) => m.uci!);
      solutionSans = rawPuzzle.moves.map((m) => m.san);
    } else {
      const lineRes = validatePuzzleLine(rawPuzzle, puzzleNumber);
      if (!lineRes.ok) {
        errors.push(lineRes.error);
        continue;
      }
      posKey = lineRes.posKey;
      sideToMove = lineRes.sideToMove;
      solutionUcis = lineRes.solutionUcis;
      solutionSans = lineRes.solutionSans;
      altUcisByPly = lineRes.altUcisByPly;
    }

    const chapter = rawPuzzle.chapter ?? 'General';
    seenChapters.add(chapter);

    let puzzleId = rawPuzzle.id ?? `${packId}-p${puzzleNumber}`;
    if (seenIds.has(puzzleId)) {
      puzzleId = `${puzzleId}-${i + 1}`;
    }
    seenIds.add(puzzleId);

    const recordCandidate: PuzzleRecord = {
      id: puzzleId,
      packId,
      number: puzzleNumber,
      chapter,
      difficulty: rawPuzzle.difficulty,
      fen: rawPuzzle.fen,
      positionKey: posKey,
      sideToMove,
      prompt: rawPuzzle.prompt ?? (sideToMove === 'w' ? 'White to move' : 'Black to move'),
      solutionUcis,
      solutionSans,
      altUcisByPly,
      explanation: rawPuzzle.explanation,
      themes: rawPuzzle.themes,
      pageRef,
      status: 'unsolved',
    };

    if (canFastPath && puzzleId.length <= 128 && packId.length >= 1 && packId.length <= 128) {
      puzzles.push(recordCandidate);
      continue;
    }

    const validatedRecord = PuzzleRecordSchema.safeParse(recordCandidate);
    if (!validatedRecord.success) {
      errors.push({
        puzzleNumber,
        pageRef,
        reason: validatedRecord.error.issues[0]?.message ?? 'Invalid normalized puzzle record.',
      });
      continue;
    }

    puzzles.push(validatedRecord.data);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const packResult = PuzzlePackSchema.safeParse({
    id: packId,
    title: file.title,
    author: file.author,
    description: file.description,
    source,
    puzzleCount: puzzles.length,
    chapters: Array.from(seenChapters),
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  if (!packResult.success) {
    return {
      ok: false,
      errors: packResult.error.issues.map((issue) => ({
        puzzleNumber: 0,
        reason: issue.message,
      })),
    };
  }

  return {
    ok: true,
    pack: packResult.data,
    puzzles,
    errors: [],
  };
}

/** Builds the canonical FSRS cardKey for a puzzle's first solution move. */
export function makePuzzleCardKey(
  puzzle: Pick<PuzzleRecord, 'positionKey' | 'solutionUcis'>,
): string {
  const firstUci = puzzle.solutionUcis[0];
  if (!firstUci) {
    throw new Error('Puzzle must have at least one solution move.');
  }
  return makeCardKey('puzzle', puzzle.positionKey, firstUci);
}

/**
 * Selects due puzzles deduplicated by canonical FSRS cardKey, preferring
 * attempted puzzles over unattempted ones and sorting by due timestamp.
 */
export function selectDuePuzzles<
  T extends Pick<PuzzleRecord, 'number' | 'positionKey' | 'solutionUcis' | 'status'>,
>(puzzles: readonly T[], cardsByKey: ReadonlyMap<string, CardRecord>, now = new Date()): T[] {
  const byKey = new Map<string, { puzzle: T; due: string }>();
  for (const puzzle of puzzles) {
    const key = makePuzzleCardKey(puzzle);
    const card = cardsByKey.get(key);
    if (!card || !isCardDue(card, now)) continue;
    const existing = byKey.get(key);
    if (!existing || (existing.puzzle.status === 'unsolved' && puzzle.status !== 'unsolved')) {
      byKey.set(key, { puzzle, due: card.due });
    }
  }

  return Array.from(byKey.values())
    .sort((a, b) => {
      const byDue = a.due.localeCompare(b.due);
      return byDue !== 0 ? byDue : a.puzzle.number - b.puzzle.number;
    })
    .map((entry) => entry.puzzle);
}
