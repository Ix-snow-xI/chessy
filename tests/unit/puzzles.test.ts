import { describe, expect, it, vi } from 'vitest';
import type { EngineEvaluator } from '../../src/core/engine/stockfishWorker';
import {
  makePuzzleCardKey,
  selectDuePuzzles,
  validateAndNormalizePuzzlePack,
} from '../../src/core/puzzles/puzzlePack';
import {
  checkAlternateMoveWithEngine,
  evaluatePuzzleMove,
} from '../../src/core/puzzles/puzzleSession';
import { createNewCard } from '../../src/core/scheduler/fsrs';
import type { CardRecord, PuzzleRecord } from '../../src/core/validation/schemas';

// White to move: 1. Qxf7# (or 1. Bxf7+ Kxf7 2. Qe6+ ...; let's use a crisp tactical position)
// Position: White Ke1, Qd1, Bc4, Nf3; Black Ke8, Qd8, Bc5, Nc6, pawns a7..h7 except f7 undefended?
// Classic Scholar's mate setup: r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4
const SCHOLARS_MATE_FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4';

// Multi-ply tactical position: White Ke1, Qd1, Nf3, Bc4; Black Ke8, Qd8, Ra8, Nb8, pawns f7 etc.
// Simple 3-ply: 1. Bxf7+ Kxf7 2. Nxe5+
const MULTI_PLY_FEN = 'rnbqkbnr/pppp1ppp/8/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3';

describe('validateAndNormalizePuzzlePack', () => {
  it('normalizes valid packs, walks solutions + even-ply alternates, and builds card keys', () => {
    const fixedNow = new Date('2026-01-01T00:00:00.000Z');
    const result = validateAndNormalizePuzzlePack(
      {
        version: 1,
        title: 'Test Tactics Pack',
        author: 'Coach',
        puzzles: [
          {
            number: 10,
            chapter: 'Forks',
            difficulty: 'hard',
            pageRef: 'p. 12',
            fen: MULTI_PLY_FEN,
            moves: [
              { san: 'Bxf7+', altSans: ['Ng5'], altUcis: ['d2d3'] },
              { san: 'Kxf7' },
              { san: 'Nxe5+' },
            ],
            explanation: 'Wins a pawn and exposes the king.',
            themes: ['fork', 'sacrifice'],
          },
        ],
      },
      { source: 'bundled', now: fixedNow },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.pack).toMatchObject({
      id: 'test-tactics-pack',
      title: 'Test Tactics Pack',
      source: 'bundled',
      puzzleCount: 1,
      chapters: ['Forks'],
      createdAt: fixedNow.toISOString(),
    });

    expect(result.puzzles).toHaveLength(1);
    const puzzle = result.puzzles[0];
    expect(puzzle.number).toBe(10);
    expect(puzzle.difficulty).toBe('hard');
    expect(puzzle.sideToMove).toBe('w');
    expect(puzzle.solutionUcis).toEqual(['c4f7', 'e8f7', 'f3e5']);
    expect(puzzle.solutionSans).toEqual(['Bxf7+', 'Kxf7', 'Nxe5+']);
    expect(puzzle.altUcisByPly).toEqual({
      '0': ['d2d3', 'f3g5'],
    });
    expect(puzzle.status).toBe('unsolved');
    expect(makePuzzleCardKey(puzzle)).toBe(
      `puzzle:${puzzle.positionKey}:${puzzle.solutionUcis[0]}`,
    );
  });

  it('returns structured errors for invalid schema, FEN, illegal moves, mismatched UCI, and illegal alternates', () => {
    const badSchema = validateAndNormalizePuzzlePack({ title: '' });
    expect(badSchema.ok).toBe(false);
    if (!badSchema.ok) {
      expect(badSchema.errors[0].puzzleNumber).toBe(0);
    }

    const badChess = validateAndNormalizePuzzlePack({
      title: 'Broken Pack',
      puzzles: [
        {
          number: 2,
          pageRef: 'p. 4',
          // Missing black king
          fen: '8/8/8/8/8/8/8/4K3 w - - 0 1',
          moves: [{ san: 'Ke2' }],
        },
        {
          number: 3,
          pageRef: 'p. 5',
          fen: SCHOLARS_MATE_FEN,
          moves: [{ san: 'Qxh8#' }],
        },
        {
          number: 4,
          pageRef: 'p. 6',
          fen: SCHOLARS_MATE_FEN,
          moves: [{ san: 'Qxf7#', uci: 'f3e3' }],
        },
        {
          number: 5,
          pageRef: 'p. 7',
          fen: SCHOLARS_MATE_FEN,
          moves: [{ san: 'Qxf7#', altUcis: ['a1a8'] }],
        },
      ],
    });

    expect(badChess.ok).toBe(false);
    if (badChess.ok) return;
    expect(badChess.errors).toHaveLength(4);
    expect(badChess.errors[0]).toMatchObject({ puzzleNumber: 2, pageRef: 'p. 4' });
    expect(badChess.errors[1]).toMatchObject({ puzzleNumber: 3, pageRef: 'p. 5' });
    expect(badChess.errors[2]).toMatchObject({ puzzleNumber: 4, pageRef: 'p. 6' });
    expect(badChess.errors[3]).toMatchObject({ puzzleNumber: 5, pageRef: 'p. 7' });
  });

  it('rejects prompt side-to-move mismatch and illegal odd-ply alternates', () => {
    const res = validateAndNormalizePuzzlePack({
      title: 'Drift Check',
      puzzles: [
        {
          number: 1,
          fen: SCHOLARS_MATE_FEN,
          prompt: 'Black to move and mate',
          moves: [{ san: 'Qxf7#' }],
        },
        {
          number: 2,
          fen: MULTI_PLY_FEN,
          moves: [
            { san: 'Bxf7+' },
            { san: 'Kxf7', altUcis: ['a1a8'] },
            { san: 'Nxe5+' },
          ],
        },
      ],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toHaveLength(2);
    expect(res.errors[0].reason).toMatch(/White \(w\)/);
    expect(res.errors[1].reason).toMatch(/ply 2/i);
  });

  it('fast-paths bundled packs with pre-populated UCIs while still validating imported packs', () => {
    const fixedNow = new Date('2026-01-01T00:00:00.000Z');
    const prePopulatedPack = {
      version: 1 as const,
      id: 'pre-populated',
      title: 'Pre-populated Pack',
      puzzles: [
        {
          number: 1,
          fen: MULTI_PLY_FEN,
          moves: [
            { san: 'Bxf7+', uci: 'c4f7' },
            { san: 'Kxf7', uci: 'e8f7' },
            { san: 'Nxe5+', uci: 'f3e5' },
          ],
        },
      ],
    };

    const bundledResult = validateAndNormalizePuzzlePack(prePopulatedPack, {
      source: 'bundled',
      now: fixedNow,
    });
    const importedResult = validateAndNormalizePuzzlePack(prePopulatedPack, {
      source: 'imported',
      now: fixedNow,
    });
    expect(bundledResult.ok).toBe(true);
    expect(importedResult.ok).toBe(true);
    if (!bundledResult.ok || !importedResult.ok) return;
    expect(bundledResult.puzzles).toEqual(importedResult.puzzles);

    // Mismatched UCI is bypassed on trusted bundled fast-path, but rejected on imported packs.
    const mismatchedPack = {
      version: 1 as const,
      title: 'Mismatched Pack',
      puzzles: [
        {
          number: 1,
          fen: SCHOLARS_MATE_FEN,
          moves: [{ san: 'Qxf7#', uci: 'f3e3' }],
        },
      ],
    };
    expect(validateAndNormalizePuzzlePack(mismatchedPack, { source: 'bundled' }).ok).toBe(true);
    expect(validateAndNormalizePuzzlePack(mismatchedPack, { source: 'imported' }).ok).toBe(false);
  });
});

describe('evaluatePuzzleMove', () => {
  const puzzle = {
    solutionUcis: ['c4f7', 'e8f7', 'f3e5'],
    altUcisByPly: { '0': ['f3g5'], '2': ['d2d4'] },
  };

  it('distinguishes advance, solved, book-alternate-solved, and non-book', () => {
    expect(evaluatePuzzleMove(puzzle, 0, 'c4f7')).toBe('advance');
    expect(evaluatePuzzleMove(puzzle, 2, 'f3e5')).toBe('solved');
    expect(evaluatePuzzleMove(puzzle, 0, 'f3g5')).toBe('book-alternate-solved');
    expect(evaluatePuzzleMove(puzzle, 2, 'd2d4')).toBe('book-alternate-solved');
    expect(evaluatePuzzleMove(puzzle, 0, 'a2a3')).toBe('non-book');
    expect(evaluatePuzzleMove(puzzle, 5, 'c4f7')).toBe('non-book');
  });
});

describe('checkAlternateMoveWithEngine', () => {
  it('accepts moves within 50cp or forced mate from MultiPV=4 depth=12', async () => {
    const evaluate = vi.fn().mockResolvedValue([
      { multipv: 1, scoreCp: 320, bestMoveUci: 'c4f7' },
      { multipv: 2, scoreCp: 280, bestMoveUci: 'f3g5' },
      { multipv: 3, scoreCp: 120, bestMoveUci: 'd2d3' },
      { multipv: 4, scoreCp: 9960, bestMoveUci: 'f3f7' },
    ]);
    const engine: EngineEvaluator = { evaluate, terminate: vi.fn() };

    const within = await checkAlternateMoveWithEngine(
      engine,
      MULTI_PLY_FEN,
      'c4f7',
      'f3g5',
    );
    expect(evaluate).toHaveBeenCalledWith(MULTI_PLY_FEN, { depth: 12, multiPv: 4 });
    expect(within).toMatchObject({ accepted: true, reason: 'within-threshold', deltaCp: 40 });

    const worse = await checkAlternateMoveWithEngine(
      engine,
      MULTI_PLY_FEN,
      'c4f7',
      'd2d3',
    );
    expect(worse).toMatchObject({ accepted: false, reason: 'worse-than-book', deltaCp: 200 });

    const mate = await checkAlternateMoveWithEngine(
      engine,
      MULTI_PLY_FEN,
      'c4f7',
      'f3f7',
    );
    expect(mate).toMatchObject({ accepted: true, reason: 'forced-mate' });
  });

  it('falls back to evaluating post-playedUci vs post-bookUci when missing from top-4', async () => {
    const evaluate = vi
      .fn()
      // Initial MultiPV=4 call does not include playedUci ('d2d3')
      .mockResolvedValueOnce([{ multipv: 1, scoreCp: 200, bestMoveUci: 'c4f7' }])
      // Post-bookUci (opponent's eval is -180 -> bookScoreCp = +180)
      .mockResolvedValueOnce([{ multipv: 1, scoreCp: -180, bestMoveUci: 'e8f7' }])
      // Post-playedUci (opponent's eval is -150 -> playedScoreCp = +150, delta = 30 <= 50)
      .mockResolvedValueOnce([{ multipv: 1, scoreCp: -150, bestMoveUci: 'g8f6' }]);
    const engine: EngineEvaluator = { evaluate, terminate: vi.fn() };

    const res = await checkAlternateMoveWithEngine(
      engine,
      MULTI_PLY_FEN,
      'c4f7',
      'd2d3',
    );
    expect(evaluate).toHaveBeenCalledTimes(3);
    expect(res).toMatchObject({
      accepted: true,
      bookScoreCp: 180,
      playedScoreCp: 150,
      deltaCp: 30,
      reason: 'within-threshold',
    });
  });

  it('accepts immediate checkmate in fallback without evaluating terminal position', async () => {
    const evaluate = vi
      .fn()
      .mockResolvedValueOnce([{ multipv: 1, scoreCp: 150, bestMoveUci: 'c4b5' }])
      .mockResolvedValueOnce([{ multipv: 1, scoreCp: -150, bestMoveUci: 'a7a6' }]);
    const engine: EngineEvaluator = { evaluate, terminate: vi.fn() };

    const res = await checkAlternateMoveWithEngine(
      engine,
      SCHOLARS_MATE_FEN,
      'c4b5',
      'f3f7',
    );
    // Initial + post-book only (f3f7 is checkmate, no engine call needed)
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(res).toMatchObject({
      accepted: true,
      playedScoreCp: 10000,
      reason: 'forced-mate',
    });
  });

  it('rejects slower forced mates and accepts equal or faster mates when book is forced mate', async () => {
    const evaluate = vi.fn().mockResolvedValue([
      { multipv: 1, scoreCp: 9980, bestMoveUci: 'c4f7' },
      { multipv: 2, scoreCp: 9940, bestMoveUci: 'f3g5' },
      { multipv: 3, scoreCp: 9980, bestMoveUci: 'f3f7' },
      { multipv: 4, scoreCp: 9990, bestMoveUci: 'd1h5' },
    ]);
    const engine: EngineEvaluator = { evaluate, terminate: vi.fn() };

    const slower = await checkAlternateMoveWithEngine(engine, MULTI_PLY_FEN, 'c4f7', 'f3g5');
    expect(slower).toMatchObject({ accepted: false, reason: 'worse-than-book', deltaCp: 40 });

    const equal = await checkAlternateMoveWithEngine(engine, MULTI_PLY_FEN, 'c4f7', 'f3f7');
    expect(equal).toMatchObject({ accepted: true, reason: 'forced-mate', deltaCp: 0 });

    const faster = await checkAlternateMoveWithEngine(engine, MULTI_PLY_FEN, 'c4f7', 'd1h5');
    expect(faster).toMatchObject({ accepted: true, reason: 'forced-mate', deltaCp: -10 });
  });
});

describe('selectDuePuzzles', () => {
  it('deduplicates colliding cardKeys, prefers attempted puzzles over unsolved, and sorts by due then number', () => {
    const now = new Date('2026-06-01T12:00:00.000Z');
    const makePuzzle = (
      number: number,
      positionKey: string,
      uci: string,
      status: PuzzleRecord['status'],
    ): Pick<PuzzleRecord, 'number' | 'positionKey' | 'solutionUcis' | 'status'> => ({
      number,
      positionKey,
      solutionUcis: [uci],
      status,
    });

    const twinEarlyUnsolved = makePuzzle(10, 'pos-shared', 'c4f7', 'unsolved');
    const twinLateSolved = makePuzzle(500, 'pos-shared', 'c4f7', 'solved');
    const twinSecondFailed = makePuzzle(600, 'pos-shared', 'c4f7', 'failed');
    const distinctDueEarlier = makePuzzle(200, 'pos-other', 'd1h5', 'failed');
    const distinctNotDue = makePuzzle(5, 'pos-future', 'f3g5', 'solved');

    const sharedCard: CardRecord = {
      ...createNewCard('puzzle', 'pos-shared', 'c4f7', ['c4f7'], now),
      due: '2026-06-01T11:00:00.000Z',
    };
    const otherCard: CardRecord = {
      ...createNewCard('puzzle', 'pos-other', 'd1h5', ['d1h5'], now),
      due: '2026-06-01T10:00:00.000Z',
    };
    const futureCard: CardRecord = {
      ...createNewCard('puzzle', 'pos-future', 'f3g5', ['f3g5'], now),
      due: '2026-06-02T10:00:00.000Z',
    };

    const cardsByKey = new Map<string, CardRecord>([
      [sharedCard.cardKey, sharedCard],
      [otherCard.cardKey, otherCard],
      [futureCard.cardKey, futureCard],
    ]);

    const result = selectDuePuzzles(
      [distinctNotDue, twinEarlyUnsolved, distinctDueEarlier, twinLateSolved, twinSecondFailed],
      cardsByKey,
      now,
    );

    expect(result).toEqual([distinctDueEarlier, twinLateSolved]);
  });
});
