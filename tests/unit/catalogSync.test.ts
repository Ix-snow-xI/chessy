import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CATALOG_VERSION,
  OPENING_CATALOG,
} from '../../src/data/catalog';
import {
  BackupPayloadSchema,
  type CardRecord,
  type Repertoire,
  type RepertoireNode,
  type ReviewEvent,
} from '../../src/core/validation/schemas';
import {
  addCatalogOpeningToRepertoire,
  db,
  ensureSeeded,
  importRepertoireFromPgn,
  syncCatalogOpeningInRepertoire,
  updateNodeContent,
  type MetaEntry,
} from '../../src/data/local/db';

describe('versioned catalog auto-sync', () => {
  let repertoiresMap: Map<string, Repertoire>;
  let nodesMap: Map<string, RepertoireNode>;
  let cardsMap: Map<string, CardRecord>;
  let reviewLogMap: Map<string, ReviewEvent>;
  let metaMap: Map<string, MetaEntry>;

  beforeEach(() => {
    repertoiresMap = new Map();
    nodesMap = new Map();
    cardsMap = new Map();
    reviewLogMap = new Map();
    metaMap = new Map();

    vi.spyOn(db, 'transaction').mockImplementation((async (...args: unknown[]) => {
      const cb = args[args.length - 1] as () => Promise<unknown>;
      return cb();
    }) as unknown as typeof db.transaction);

    vi.spyOn(db.repertoires, 'get').mockImplementation((async (id: string) => {
      return repertoiresMap.get(id);
    }) as unknown as typeof db.repertoires.get);

    vi.spyOn(db.repertoires, 'put').mockImplementation((async (rep: Repertoire) => {
      repertoiresMap.set(rep.id, rep);
      return rep.id;
    }) as unknown as typeof db.repertoires.put);

    vi.spyOn(db.repertoires, 'count').mockImplementation((async () => {
      return repertoiresMap.size;
    }) as unknown as typeof db.repertoires.count);

    vi.spyOn(db.repertoires, 'toCollection').mockImplementation((() => ({
      primaryKeys: async () => Array.from(repertoiresMap.keys()),
    })) as unknown as typeof db.repertoires.toCollection);

    vi.spyOn(db.nodes, 'where').mockImplementation(((index: string) => {
      if (index !== 'repertoireId') {
        throw new Error(`Unexpected nodes.where index: ${index}`);
      }
      return {
        equals: (repId: string) => ({
          count: async () =>
            Array.from(nodesMap.values()).filter((n) => n.repertoireId === repId).length,
          toArray: async () =>
            Array.from(nodesMap.values()).filter((n) => n.repertoireId === repId),
          delete: async () => {
            let deleted = 0;
            for (const [k, v] of nodesMap.entries()) {
              if (v.repertoireId === repId) {
                nodesMap.delete(k);
                deleted++;
              }
            }
            return deleted;
          },
        }),
      };
    }) as unknown as typeof db.nodes.where);

    vi.spyOn(db.nodes, 'bulkPut').mockImplementation((async (items: RepertoireNode[]) => {
      for (const item of items) {
        nodesMap.set(item.id, item);
      }
      return items.length;
    }) as unknown as typeof db.nodes.bulkPut);

    vi.spyOn(db.nodes, 'update').mockImplementation((async (
      id: string,
      changes: Partial<RepertoireNode>,
    ) => {
      const existing = nodesMap.get(id);
      if (!existing) return 0;
      nodesMap.set(id, { ...existing, ...changes });
      return 1;
    }) as unknown as typeof db.nodes.update);

    vi.spyOn(db.cards, 'toCollection').mockImplementation((() => ({
      primaryKeys: async () => Array.from(cardsMap.keys()),
    })) as unknown as typeof db.cards.toCollection);

    vi.spyOn(db.cards, 'bulkPut').mockImplementation((async (items: CardRecord[]) => {
      for (const item of items) {
        cardsMap.set(item.cardKey, item);
      }
      return items.length;
    }) as unknown as typeof db.cards.bulkPut);

    vi.spyOn(db.meta, 'get').mockImplementation((async (key: string) => {
      return metaMap.get(key);
    }) as unknown as typeof db.meta.get);

    vi.spyOn(db.meta, 'put').mockImplementation((async (entry: MetaEntry) => {
      metaMap.set(entry.key, entry);
      return entry.key;
    }) as unknown as typeof db.meta.put);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('auto-upgrades stale bundled repertoires to 8+ moves while preserving FSRS state, reviewLog, and user edits', async () => {
    expect(CATALOG_VERSION).toBe(2);

    const italian = OPENING_CATALOG.find((o) => o.id === 'catalog-italian-white')!;
    expect(italian).toBeDefined();

    // Seed a stale 4-move version of the Italian Game (v1 catalog)
    const stale = await addCatalogOpeningToRepertoire({
      ...italian,
      description: 'Old short Italian description',
      pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 *',
      exercisesBySanPly: {},
    });
    const staleMaxPly = Math.max(
      ...Array.from(nodesMap.values()).map((n) => n.ply),
    );
    expect(staleMaxPly).toBe(8); // 4 full moves = 8 ply

    // Also install a custom non-bundled repertoire that must NOT be overwritten
    const custom = await importRepertoireFromPgn({
      id: 'custom-rep',
      title: 'My Custom Line',
      color: 'w',
      pgn: '1. d4 d5 2. c4 *',
      source: 'custom',
    });

    // Simulate FSRS review progress and an existing reviewLog entry
    const reviewedCardKey = Array.from(cardsMap.keys()).find((k) =>
      k.endsWith('::e2e4'),
    )!;
    const originalCard = cardsMap.get(reviewedCardKey)!;
    cardsMap.set(reviewedCardKey, {
      ...originalCard,
      reps: 6,
      stability: 14.5,
      difficulty: 4.2,
      state: 2,
      due: '2027-01-15T00:00:00.000Z',
    });
    const reviewEntry: ReviewEvent = {
      id: 'rev-1',
      cardKey: reviewedCardKey,
      cardKind: 'opening',
      rating: 3,
      reviewedAt: '2026-12-20T10:00:00.000Z',
      durationMs: 1200,
    };
    reviewLogMap.set(reviewEntry.id, reviewEntry);

    // User edits comment, arrows, highlights, and exercise on 3. Bc4
    const bc4Node = Array.from(nodesMap.values()).find(
      (n) => n.repertoireId === italian.id && n.uci === 'f1c4',
    )!;
    expect(bc4Node).toBeDefined();
    await updateNodeContent(bc4Node.id, {
      comment: 'My personal Italian Bishop note',
      arrows: [{ from: 'c4', to: 'f7', color: 'green' }],
      highlights: [{ square: 'f7', color: 'red' }],
      exercise: {
        prompt: 'Target square for Bc4?',
        choices: ['f7', 'g8'],
        answerIndex: 0,
        explanation: 'Pressures f7.',
      },
    });
    expect(nodesMap.get(bc4Node.id)?.userEdited).toBe(true);

    // Simulate pre-v2 metadata (seeded=true, catalogVersion missing / 1)
    metaMap.set('seeded', { key: 'seeded', value: 'true' });
    metaMap.set('catalogVersion', { key: 'catalogVersion', value: '1' });

    await ensureSeeded();

    // Metadata updated to CATALOG_VERSION
    expect(metaMap.get('catalogVersion')?.value).toBe(String(CATALOG_VERSION));

    // Repertoire upgraded to 8+ moves (>= 16 ply) with refreshed catalog description
    const upgradedNodes = Array.from(nodesMap.values()).filter(
      (n) => n.repertoireId === italian.id,
    );
    const upgradedMaxPly = Math.max(...upgradedNodes.map((n) => n.ply));
    expect(upgradedMaxPly).toBeGreaterThanOrEqual(16);
    expect(upgradedNodes.length).toBeGreaterThan(stale.nodeCount);
    expect(repertoiresMap.get(italian.id)?.description).toBe(italian.description);

    // User-edited node matched by (parentPositionKey, uci) preserved all customizations
    const syncedBc4 = upgradedNodes.find(
      (n) =>
        n.parentPositionKey === bc4Node.parentPositionKey &&
        n.uci === bc4Node.uci,
    )!;
    expect(syncedBc4).toBeDefined();
    expect(syncedBc4.userEdited).toBe(true);
    expect(syncedBc4.comment).toBe('My personal Italian Bishop note');
    expect(syncedBc4.arrows).toEqual([{ from: 'c4', to: 'f7', color: 'green' }]);
    expect(syncedBc4.highlights).toEqual([{ square: 'f7', color: 'red' }]);
    expect(syncedBc4.exercise?.prompt).toBe('Target square for Bc4?');

    // FSRS CardRecord state and reviewLog preserved; new moves added new cards
    expect(cardsMap.get(reviewedCardKey)).toMatchObject({
      reps: 6,
      stability: 14.5,
      difficulty: 4.2,
      state: 2,
      due: '2027-01-15T00:00:00.000Z',
    });
    expect(reviewLogMap.get('rev-1')).toEqual(reviewEntry);
    expect(cardsMap.size).toBeGreaterThan(stale.newCardCount + custom.newCardCount);

    // Custom repertoire untouched
    const customNodes = Array.from(nodesMap.values()).filter(
      (n) => n.repertoireId === custom.repertoire.id,
    );
    expect(customNodes).toHaveLength(custom.nodeCount);

    // Second ensureSeeded() is a no-op when catalogVersion === CATALOG_VERSION
    const putSpy = vi.spyOn(db.repertoires, 'put');
    putSpy.mockClear();
    await ensureSeeded();
    expect(putSpy).not.toHaveBeenCalled();
  });

  it('syncCatalogOpeningInRepertoire preserves user edits on matched nodes while refreshing unedited nodes', async () => {
    const opening = OPENING_CATALOG.find((o) => o.id === 'starter-spanish-white')!;
    await addCatalogOpeningToRepertoire({
      ...opening,
      pgn: '1. e4 e5 {old catalog comment} 2. Nf3 Nc6 3. Bb5 a6 *',
    });

    const nf3Node = Array.from(nodesMap.values()).find(
      (n) => n.repertoireId === opening.id && n.uci === 'g1f3',
    )!;
    await updateNodeContent(nf3Node.id, {
      comment: 'Custom Nf3 reminder',
      arrows: [{ from: 'f3', to: 'e5', color: 'blue' }],
    });

    await syncCatalogOpeningInRepertoire(opening);

    const syncedNodes = Array.from(nodesMap.values()).filter(
      (n) => n.repertoireId === opening.id,
    );
    const syncedNf3 = syncedNodes.find(
      (n) =>
        n.parentPositionKey === nf3Node.parentPositionKey &&
        n.uci === nf3Node.uci,
    )!;
    expect(syncedNf3.comment).toBe('Custom Nf3 reminder');
    expect(syncedNf3.arrows).toEqual([{ from: 'f3', to: 'e5', color: 'blue' }]);
    expect(syncedNf3.userEdited).toBe(true);

    // Unedited e5 node no longer holds the stale comment
    const syncedE5 = syncedNodes.find((n) => n.uci === 'e7e5')!;
    expect(syncedE5.comment).not.toBe('old catalog comment');
    expect(syncedE5.userEdited).toBeUndefined();
  });

  it('keeps BackupPayloadSchema backwards-compatible with v1 nodes without userEdited', () => {
    const v1Payload = {
      version: 1 as const,
      exportedAt: '2026-01-01T00:00:00.000Z',
      repertoires: [
        {
          id: 'rep-1',
          title: 'Italian',
          color: 'w' as const,
          description: '',
          source: 'bundled' as const,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      nodes: [
        {
          id: 'n1',
          repertoireId: 'rep-1',
          parentId: null,
          parentPositionKey: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -',
          positionKey: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -',
          san: 'e4',
          uci: 'e2e4',
          ply: 1,
          isUserMove: true,
          sort: 0,
        },
      ],
      cards: [],
      reviewLog: [],
    };

    const parsed = BackupPayloadSchema.parse(v1Payload);
    expect(parsed.nodes[0].userEdited).toBeUndefined();
  });
});
