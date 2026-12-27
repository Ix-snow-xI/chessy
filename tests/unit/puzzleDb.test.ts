import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  db,
  deletePuzzlePack,
  ensureStarterPuzzlesSeeded,
  exportBackupJson,
  importBackupJson,
  importPuzzlePackJson,
  recordCardReview,
  recordPuzzleOutcome,
  resolveRepertoireConflictsInDb,
  updateNodeContent,
  upsertMistakeCards,
} from '../../src/data/local/db';
import { MAX_COMMENT_LENGTH, MAX_PUZZLE_PACK_BYTES } from '../../src/core/validation/security';

const SAMPLE_PACK_JSON = JSON.stringify({
  version: 1,
  id: 'starter-tactics',
  title: 'Starter Tactics',
  puzzles: [
    {
      number: 1,
      chapter: 'Mates',
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
      moves: [{ san: 'Qxf7#', altSans: ['Qh5'] }],
    },
  ],
});

describe('puzzle DB helpers', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('validates size and structure in importPuzzlePackJson and writes transactionally', async () => {
    const oversized = 'a'.repeat(MAX_PUZZLE_PACK_BYTES + 1);
    await expect(importPuzzlePackJson(oversized)).rejects.toThrow(/maximum allowed size/i);

    await expect(importPuzzlePackJson('{"__proto__":{}}')).rejects.toThrow(/Disallowed JSON key/);

    await expect(importPuzzlePackJson(JSON.stringify({ title: '' }))).rejects.toThrow();

    const getPack = vi.spyOn(db.puzzlePacks, 'get').mockResolvedValue(undefined);
    const putPack = vi.spyOn(db.puzzlePacks, 'put').mockResolvedValue('starter-tactics');
    const delPuzzles = vi.fn().mockResolvedValue(0);
    const eqPuzzles = vi.fn().mockReturnValue({ delete: delPuzzles });
    vi.spyOn(db.puzzles, 'where').mockReturnValue({ equals: eqPuzzles } as never);
    const bulkPutPuzzles = vi.spyOn(db.puzzles, 'bulkPut').mockResolvedValue('starter-tactics-p1');
    vi.spyOn(db, 'transaction').mockImplementation((async (...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>;
      return fn();
    }) as never);

    const out = await importPuzzlePackJson(SAMPLE_PACK_JSON, 'bundled');
    expect(out.pack.id).toBe('starter-tactics');
    expect(out.pack.source).toBe('bundled');
    expect(out.puzzleCount).toBe(1);
    expect(getPack).toHaveBeenCalledWith('starter-tactics');
    expect(putPack).toHaveBeenCalledTimes(1);
    expect(eqPuzzles).toHaveBeenCalledWith('starter-tactics');
    expect(bulkPutPuzzles).toHaveBeenCalledTimes(1);
  });

  it('ensureStarterPuzzlesSeeded no-ops offline and seeds once when online', async () => {
    vi.spyOn(db.meta, 'get').mockResolvedValue(undefined);
    const putMeta = vi.spyOn(db.meta, 'put').mockResolvedValue('starterPuzzlesSeeded');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    await expect(ensureStarterPuzzlesSeeded()).resolves.toBeUndefined();
    expect(putMeta).not.toHaveBeenCalled();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve(new Response(SAMPLE_PACK_JSON, { status: 200 })),
      ),
    );
    vi.spyOn(db.puzzlePacks, 'get').mockResolvedValue(undefined);
    vi.spyOn(db.puzzlePacks, 'put').mockResolvedValue('starter-tactics');
    vi.spyOn(db.puzzles, 'where').mockReturnValue({
      equals: vi.fn().mockReturnValue({ delete: vi.fn().mockResolvedValue(0) }),
    } as never);
    vi.spyOn(db.puzzles, 'bulkPut').mockResolvedValue('starter-tactics-p1');
    vi.spyOn(db, 'transaction').mockImplementation((async (...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>;
      return fn();
    }) as never);

    await ensureStarterPuzzlesSeeded();
    expect(putMeta).toHaveBeenCalledWith({ key: 'starterPuzzlesSeeded_v2', value: '1' });
    expect(putMeta).toHaveBeenCalledWith({ key: 'polgar5334Seeded_v2', value: '1' });
  });

  it('recordPuzzleOutcome updates puzzle status, creates puzzle card, logs review, and updates streak', async () => {
    const updatePuzzle = vi.spyOn(db.puzzles, 'update').mockResolvedValue(1);
    vi.spyOn(db.cards, 'get').mockResolvedValue(undefined);
    const putCard = vi.spyOn(db.cards, 'put').mockResolvedValue('k');
    const addLog = vi.spyOn(db.reviewLog, 'add').mockResolvedValue('id');
    vi.spyOn(db.meta, 'get').mockResolvedValue(undefined);
    const bulkPutMeta = vi.spyOn(db.meta, 'bulkPut').mockResolvedValue('streak');
    vi.spyOn(db, 'transaction').mockImplementation((async (...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>;
      return fn();
    }) as never);

    const card = await recordPuzzleOutcome(
      {
        id: 'starter-tactics-p1',
        positionKey: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq -',
        solutionUcis: ['f3f7'],
        altUcisByPly: { '0': ['f3h5'] },
      },
      { solvedCleanly: true, rating: 3, durationMs: 2400 },
    );

    expect(card.cardKind).toBe('puzzle');
    expect(card.acceptedUcis).toEqual(['f3f7', 'f3h5']);
    expect(card.reps).toBe(1);
    expect(updatePuzzle).toHaveBeenCalledWith(
      'starter-tactics-p1',
      expect.objectContaining({ status: 'solved', lastAttemptedAt: expect.any(String) }),
    );
    expect(addLog).toHaveBeenCalledWith(
      expect.objectContaining({ cardKind: 'puzzle', rating: 3, durationMs: 2400 }),
    );
    expect(putCard).toHaveBeenCalledTimes(1);
    expect(bulkPutMeta).toHaveBeenCalledTimes(1);
  });

  it('deletePuzzlePack, exportBackupJson, and importBackupJson handle puzzlePacks and puzzles', async () => {
    const delPuzzles = vi.fn().mockResolvedValue(1);
    vi.spyOn(db.puzzles, 'where').mockReturnValue({
      equals: vi.fn().mockReturnValue({ delete: delPuzzles }),
    } as never);
    const delPack = vi.spyOn(db.puzzlePacks, 'delete').mockResolvedValue();
    vi.spyOn(db, 'transaction').mockImplementation((async (...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>;
      return fn();
    }) as never);

    await deletePuzzlePack('starter-tactics');
    expect(delPuzzles).toHaveBeenCalledTimes(1);
    expect(delPack).toHaveBeenCalledWith('starter-tactics');

    const pack = {
      id: 'starter-tactics',
      title: 'Starter Tactics',
      source: 'bundled' as const,
      puzzleCount: 1,
      chapters: ['Mates'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const puzzle = {
      id: 'starter-tactics-p1',
      packId: 'starter-tactics',
      number: 1,
      chapter: 'Mates',
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
      positionKey: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq -',
      sideToMove: 'w' as const,
      prompt: 'White to move',
      solutionUcis: ['f3f7'],
      solutionSans: ['Qxf7#'],
      status: 'unsolved' as const,
    };

    vi.spyOn(db.repertoires, 'toArray').mockResolvedValue([]);
    vi.spyOn(db.nodes, 'toArray').mockResolvedValue([]);
    vi.spyOn(db.cards, 'toArray').mockResolvedValue([]);
    vi.spyOn(db.reviewLog, 'toArray').mockResolvedValue([]);
    vi.spyOn(db.puzzlePacks, 'toArray').mockResolvedValue([pack]);
    vi.spyOn(db.puzzles, 'toArray').mockResolvedValue([puzzle]);

    const json = await exportBackupJson();
    expect(json).not.toContain('\n');
    const parsed = JSON.parse(json) as { puzzlePacks: unknown[]; puzzles: unknown[] };
    expect(parsed.puzzlePacks).toHaveLength(1);
    expect(parsed.puzzles).toHaveLength(1);

    vi.spyOn(db.repertoires, 'clear').mockResolvedValue();
    vi.spyOn(db.nodes, 'clear').mockResolvedValue();
    vi.spyOn(db.cards, 'clear').mockResolvedValue();
    vi.spyOn(db.reviewLog, 'clear').mockResolvedValue();
    const clearPacks = vi.spyOn(db.puzzlePacks, 'clear').mockResolvedValue();
    const clearPuzzles = vi.spyOn(db.puzzles, 'clear').mockResolvedValue();
    vi.spyOn(db.repertoires, 'bulkPut').mockResolvedValue('x');
    vi.spyOn(db.nodes, 'bulkPut').mockResolvedValue('x');
    vi.spyOn(db.cards, 'bulkPut').mockResolvedValue('x');
    vi.spyOn(db.reviewLog, 'bulkPut').mockResolvedValue('x');
    const bulkPutPacks = vi.spyOn(db.puzzlePacks, 'bulkPut').mockResolvedValue('starter-tactics');
    const bulkPutPuzzles = vi.spyOn(db.puzzles, 'bulkPut').mockResolvedValue('starter-tactics-p1');
    const bulkDeleteMeta = vi.spyOn(db.meta, 'bulkDelete').mockResolvedValue();
    const bulkPutMeta = vi.spyOn(db.meta, 'bulkPut').mockResolvedValue('streak');

    await importBackupJson(json);
    expect(clearPacks).toHaveBeenCalledTimes(1);
    expect(clearPuzzles).toHaveBeenCalledTimes(1);
    expect(bulkPutPacks).toHaveBeenCalledWith([pack]);
    expect(bulkPutPuzzles).toHaveBeenCalledWith([puzzle]);
    expect(bulkDeleteMeta).toHaveBeenCalledWith(['lastStudyDate']);
    expect(bulkPutMeta).toHaveBeenCalledWith([
      { key: 'seeded', value: 'true' },
      { key: 'streak', value: '0' },
    ]);
  });

  it('importBackupJson recomputes streak and re-seeds bundled puzzles for v1 backups', async () => {
    vi.spyOn(db, 'transaction').mockImplementation((async (...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>;
      return fn();
    }) as never);
    vi.spyOn(db.repertoires, 'clear').mockResolvedValue();
    vi.spyOn(db.nodes, 'clear').mockResolvedValue();
    vi.spyOn(db.cards, 'clear').mockResolvedValue();
    vi.spyOn(db.reviewLog, 'clear').mockResolvedValue();
    vi.spyOn(db.puzzlePacks, 'clear').mockResolvedValue();
    vi.spyOn(db.puzzles, 'clear').mockResolvedValue();
    vi.spyOn(db.repertoires, 'bulkPut').mockResolvedValue('x');
    vi.spyOn(db.nodes, 'bulkPut').mockResolvedValue('x');
    vi.spyOn(db.cards, 'bulkPut').mockResolvedValue('x');
    vi.spyOn(db.reviewLog, 'bulkPut').mockResolvedValue('x');
    vi.spyOn(db.puzzlePacks, 'bulkPut').mockResolvedValue('x');
    vi.spyOn(db.puzzles, 'bulkPut').mockResolvedValue('x');
    const bulkDeleteMeta = vi.spyOn(db.meta, 'bulkDelete').mockResolvedValue();
    const bulkPutMeta = vi.spyOn(db.meta, 'bulkPut').mockResolvedValue('lastStudyDate');
    vi.spyOn(db.meta, 'get').mockResolvedValue(undefined);
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    const v1Backup = JSON.stringify({
      version: 1,
      exportedAt: '2026-04-15T12:00:00.000Z',
      repertoires: [],
      nodes: [],
      cards: [],
      reviewLog: [
        {
          id: 'r1',
          cardKey: 'k1',
          cardKind: 'opening',
          rating: 3,
          reviewedAt: new Date(2026, 3, 10, 10, 0, 0).toISOString(),
          durationMs: 1000,
        },
        {
          id: 'r2',
          cardKey: 'k1',
          cardKind: 'opening',
          rating: 3,
          reviewedAt: new Date(2026, 3, 14, 10, 0, 0).toISOString(),
          durationMs: 1000,
        },
        {
          id: 'r3',
          cardKey: 'k1',
          cardKind: 'opening',
          rating: 3,
          reviewedAt: new Date(2026, 3, 15, 0, 30, 0).toISOString(),
          durationMs: 1000,
        },
        {
          id: 'r4',
          cardKey: 'k1',
          cardKind: 'opening',
          rating: 3,
          reviewedAt: new Date(2026, 3, 15, 23, 30, 0).toISOString(),
          durationMs: 1000,
        },
      ],
    });

    await importBackupJson(v1Backup);
    await Promise.resolve();

    expect(bulkDeleteMeta).toHaveBeenCalledWith([
      'starterPuzzlesSeeded_v2',
      'polgar5334Seeded_v2',
    ]);
    expect(bulkPutMeta).toHaveBeenCalledWith([
      { key: 'seeded', value: 'true' },
      { key: 'streak', value: '2' },
      { key: 'lastStudyDate', value: '2026-04-15' },
    ]);
    expect(fetchMock).toHaveBeenCalledWith('/puzzles/starter-tactics.json');
  });

  it('updateNodeContent enforces RepertoireNodeSchema comment and annotation limits', async () => {
    const updateSpy = vi.spyOn(db.nodes, 'update').mockResolvedValue(1);
    const arrow = { from: 'e2', to: 'e4', color: 'green' as const };
    const highlight = { square: 'e4', color: 'green' as const };

    await expect(
      updateNodeContent('n1', { comment: 'a'.repeat(MAX_COMMENT_LENGTH + 1) }),
    ).rejects.toThrow();
    await expect(
      updateNodeContent('n1', { arrows: Array.from({ length: 65 }, () => arrow) }),
    ).rejects.toThrow();
    await expect(
      updateNodeContent('n1', { highlights: Array.from({ length: 65 }, () => highlight) }),
    ).rejects.toThrow();
    expect(updateSpy).not.toHaveBeenCalled();

    await updateNodeContent('n1', { comment: 'a'.repeat(MAX_COMMENT_LENGTH) });
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });

  it('recordPuzzleOutcome updates daily streak using local calendar dates', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(db.puzzles, 'update').mockResolvedValue(1);
      vi.spyOn(db.cards, 'get').mockResolvedValue(undefined);
      vi.spyOn(db.cards, 'put').mockResolvedValue('k');
      vi.spyOn(db.reviewLog, 'add').mockResolvedValue('id');
      vi.spyOn(db, 'transaction').mockImplementation((async (...args: unknown[]) => {
        const fn = args[args.length - 1] as () => Promise<unknown>;
        return fn();
      }) as never);

      const metaStore = new Map<string, string>();
      vi.spyOn(db.meta, 'get').mockImplementation((async (key: string) => {
        const value = metaStore.get(key);
        return value === undefined ? undefined : { key, value };
      }) as never);
      const bulkPutMeta = vi.spyOn(db.meta, 'bulkPut').mockImplementation((async (
        entries: ReadonlyArray<{ key: string; value: string }>,
      ) => {
        for (const entry of entries) {
          metaStore.set(entry.key, entry.value);
        }
        return 'streak';
      }) as never);

      const puzzle = {
        id: 'starter-tactics-p1',
        positionKey: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq -',
        solutionUcis: ['f3f7'],
        altUcisByPly: {},
      };

      vi.setSystemTime(new Date(2026, 3, 15, 0, 30, 0));
      await recordPuzzleOutcome(puzzle, { solvedCleanly: true, rating: 3, durationMs: 1000 });
      expect(metaStore.get('lastStudyDate')).toBe('2026-04-15');
      expect(metaStore.get('streak')).toBe('1');

      // Later the same local day (even if across UTC midnight) does not double-increment
      vi.setSystemTime(new Date(2026, 3, 15, 23, 30, 0));
      await recordPuzzleOutcome(puzzle, { solvedCleanly: true, rating: 3, durationMs: 1000 });
      expect(bulkPutMeta).toHaveBeenCalledTimes(1);
      expect(metaStore.get('streak')).toBe('1');

      // Next local calendar day increments streak
      vi.setSystemTime(new Date(2026, 3, 16, 0, 30, 0));
      await recordPuzzleOutcome(puzzle, { solvedCleanly: true, rating: 3, durationMs: 1000 });
      expect(metaStore.get('lastStudyDate')).toBe('2026-04-16');
      expect(metaStore.get('streak')).toBe('2');
    } finally {
      vi.useRealTimers();
    }
  });

  it('upsertMistakeCards uses bulkGet without full-table scan and refreshes existing metadata', async () => {
    const existingMeta = {
      color: 'w' as const,
      gameTitle: 'Game 1',
      playedSan: 'd4',
      bestSan: 'e4',
      evalDropCp: 120,
      kind: 'blunder' as const,
      note: 'old',
      moveNumber: 1,
    };
    const existingCard = {
      cardKey: 'mistake:pos1:e2e4',
      cardKind: 'mistake' as const,
      positionKey: 'pos1',
      expectedUci: 'e2e4',
      acceptedUcis: ['e2e4'],
      due: '2026-04-01T00:00:00.000Z',
      stability: 1,
      difficulty: 5,
      elapsedDays: 0,
      scheduledDays: 1,
      reps: 1,
      lapses: 0,
      state: 2,
      lastReview: '2026-03-31T00:00:00.000Z',
      sourceMeta: existingMeta,
    };
    const bulkGet = vi
      .spyOn(db.cards, 'bulkGet')
      .mockResolvedValue([existingCard, undefined]);
    const toArray = vi.spyOn(db.cards, 'toArray');
    const bulkPut = vi.spyOn(db.cards, 'bulkPut').mockResolvedValue('mistake:pos2:d2d4');
    vi.spyOn(db, 'transaction').mockImplementation((async (...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>;
      return fn();
    }) as never);

    const added = await upsertMistakeCards([
      {
        positionKey: 'pos1',
        expectedUci: 'e2e4',
        acceptedUcis: ['e2e4'],
        sourceMeta: { ...existingMeta, note: 'new' },
      },
      {
        positionKey: 'pos1',
        expectedUci: 'e2e4',
        acceptedUcis: ['e2e4'],
        sourceMeta: existingMeta,
      },
      {
        positionKey: 'pos2',
        expectedUci: 'd2d4',
        acceptedUcis: ['d2d4'],
        sourceMeta: { ...existingMeta, gameTitle: 'Game 2' },
      },
    ]);

    expect(added).toBe(1);
    expect(toArray).not.toHaveBeenCalled();
    expect(bulkGet).toHaveBeenCalledWith(['mistake:pos1:e2e4', 'mistake:pos2:d2d4']);
    expect(bulkPut).toHaveBeenCalledTimes(1);
    const written = bulkPut.mock.calls[0][0];
    expect(written).toHaveLength(2);
    expect(written[0].sourceMeta?.note).toBe('new');
    expect(written[1].cardKey).toBe('mistake:pos2:d2d4');
  });

  it('resolveRepertoireConflictsInDb queries sibling nodes by parentPositionKey index', async () => {
    const baseNode = {
      id: 'n1',
      repertoireId: 'rep-1',
      parentId: null,
      parentPositionKey: 'start',
      positionKey: 'after-e4',
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      san: 'e4',
      uci: 'e2e4',
      ply: 1,
      isUserMove: true,
      comment: '',
      arrows: [],
      highlights: [],
    };
    const conflictNode = {
      ...baseNode,
      id: 'n2',
      positionKey: 'after-d4',
      san: 'd4',
      uci: 'd2d4',
    };
    const otherRepNode = {
      ...baseNode,
      id: 'n-other',
      repertoireId: 'rep-2',
    };

    const anyOfToArray = vi.fn().mockResolvedValue([baseNode, otherRepNode]);
    const anyOf = vi.fn().mockReturnValue({ toArray: anyOfToArray });
    const repToArray = vi.fn().mockResolvedValue([baseNode, conflictNode]);
    const whereSpy = vi.spyOn(db.nodes, 'where').mockImplementation(((idx: string) => {
      if (idx === 'repertoireId') return { equals: () => ({ toArray: repToArray }) };
      if (idx === 'parentPositionKey') return { anyOf };
      throw new Error(`Unexpected index: ${idx}`);
    }) as never);
    const toArraySpy = vi.spyOn(db.nodes, 'toArray');
    const bulkDeleteNodes = vi.spyOn(db.nodes, 'bulkDelete').mockResolvedValue(undefined);
    const bulkDeleteCards = vi.spyOn(db.cards, 'bulkDelete').mockResolvedValue(undefined);
    vi.spyOn(db, 'transaction').mockImplementation((async (...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<unknown>;
      return fn();
    }) as never);

    const result = await resolveRepertoireConflictsInDb('rep-1', { start: 'e2e4' });
    expect(result.removedNodeCount).toBe(1);
    expect(toArraySpy).not.toHaveBeenCalled();
    expect(whereSpy).toHaveBeenCalledWith('parentPositionKey');
    expect(anyOf).toHaveBeenCalledWith(['start']);
    expect(bulkDeleteNodes).toHaveBeenCalledWith(['n2']);
    expect(bulkDeleteCards).toHaveBeenCalledWith(['opening:start:d2d4']);
  });

  it('recordCardReview returns null for missing cards and updates streak across local midnight and missed days', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(db, 'transaction').mockImplementation((async (...args: unknown[]) => {
        const fn = args[args.length - 1] as () => Promise<unknown>;
        return fn();
      }) as never);

      const cardStore = new Map<string, Record<string, unknown>>([
        [
          'opening:start:e2e4',
          {
            cardKey: 'opening:start:e2e4',
            cardKind: 'opening',
            positionKey: 'start',
            expectedUci: 'e2e4',
            due: new Date(2026, 3, 15, 0, 0, 0).toISOString(),
            stability: 0,
            difficulty: 0,
            elapsedDays: 0,
            scheduledDays: 0,
            reps: 0,
            lapses: 0,
            state: 0,
          },
        ],
      ]);
      vi.spyOn(db.cards, 'get').mockImplementation(
        (async (key: string) => cardStore.get(key)) as never,
      );
      vi.spyOn(db.cards, 'put').mockImplementation((async (card: Record<string, unknown>) => {
        cardStore.set(String(card.cardKey), card);
        return String(card.cardKey);
      }) as never);
      const addLog = vi.spyOn(db.reviewLog, 'add').mockResolvedValue('r1');

      const metaStore = new Map<string, string>();
      vi.spyOn(db.meta, 'get').mockImplementation((async (key: string) => {
        const value = metaStore.get(key);
        return value === undefined ? undefined : { key, value };
      }) as never);
      vi.spyOn(db.meta, 'bulkPut').mockImplementation((async (
        entries: ReadonlyArray<{ key: string; value: string }>,
      ) => {
        for (const entry of entries) metaStore.set(entry.key, entry.value);
        return 'streak';
      }) as never);

      expect(await recordCardReview('opening:missing', 3, 500)).toBeNull();
      expect(addLog).not.toHaveBeenCalled();

      // Just before local midnight -> streak 1
      vi.setSystemTime(new Date(2026, 3, 15, 23, 59, 59));
      const c1 = await recordCardReview('opening:start:e2e4', 3, 1200);
      expect(c1?.reps).toBe(1);
      expect(metaStore.get('lastStudyDate')).toBe('2026-04-15');
      expect(metaStore.get('streak')).toBe('1');

      // Just after local midnight -> consecutive local day increments streak to 2
      vi.setSystemTime(new Date(2026, 3, 16, 0, 0, 1));
      const c2 = await recordCardReview('opening:start:e2e4', 3, 900);
      expect(c2?.reps).toBe(2);
      expect(metaStore.get('lastStudyDate')).toBe('2026-04-16');
      expect(metaStore.get('streak')).toBe('2');

      // Missing a calendar day resets streak back to 1
      vi.setSystemTime(new Date(2026, 3, 18, 9, 0, 0));
      await recordCardReview('opening:start:e2e4', 3, 800);
      expect(metaStore.get('lastStudyDate')).toBe('2026-04-18');
      expect(metaStore.get('streak')).toBe('1');
      expect(addLog).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
