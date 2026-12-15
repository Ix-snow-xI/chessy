import { describe, expect, it } from 'vitest';
import {
  extractVariationNameFromComment,
  extractVariations,
  formatMoveSequence,
} from '../../src/core/chess/variations';
import { BackupPayloadSchema, RepertoireNodeSchema, type RepertoireNode } from '../../src/core/validation/schemas';

function makeNode(
  id: string,
  parentId: string | null,
  san: string,
  ply: number,
  sort = 0,
  extra: Partial<RepertoireNode> = {},
): RepertoireNode {
  return {
    id,
    repertoireId: 'rep-1',
    parentId,
    parentPositionKey: `pos-parent-${id}`,
    positionKey: `pos-${id}`,
    san,
    uci: 'e2e4',
    ply,
    isUserMove: ply % 2 === 1,
    sort,
    ...extra,
  };
}

describe('extractVariationNameFromComment', () => {
  it('extracts first sentence from comment and strips trailing punctuation', () => {
    expect(extractVariationNameFromComment('Morphy Defense. Standard main line.')).toBe('Morphy Defense');
    expect(extractVariationNameFromComment('Marshall Counterattack\nSharp gambit.')).toBe('Marshall Counterattack');
    expect(extractVariationNameFromComment('   ')).toBeNull();
    expect(
      extractVariationNameFromComment(
        'This is a very long unpunctuated explanation about why White cannot capture the pawn on e5 safely',
      ),
    ).toBeNull();
  });
});

describe('formatMoveSequence', () => {
  it('formats white and black starts correctly', () => {
    const wStart = [makeNode('1', null, 'e4', 1), makeNode('2', '1', 'e5', 2)];
    expect(formatMoveSequence(wStart)).toBe('1.e4 e5');

    const bStart = [makeNode('1', null, 'Nf6', 6), makeNode('2', '1', 'O-O', 7)];
    expect(formatMoveSequence(bStart)).toBe('3...Nf6 4.O-O');
  });
});

describe('extractVariations', () => {
  it('returns empty array for empty repertoire', () => {
    expect(extractVariations([])).toEqual([]);
  });

  it('extracts single linear line with move fallback', () => {
    const nodes = [
      makeNode('n1', null, 'e4', 1),
      makeNode('n2', 'n1', 'e5', 2),
      makeNode('n3', 'n2', 'Nf3', 3),
    ];
    const vars = extractVariations(nodes);
    expect(vars).toHaveLength(1);
    expect(vars[0].id).toBe('n3');
    expect(vars[0].breadcrumbs).toEqual(['1.e4 e5']);
    expect(vars[0].name).toBe('1.e4 e5');
    expect(vars[0].line.map((n) => n.san)).toEqual(['e4', 'e5', 'Nf3']);
  });

  it('builds hierarchical breadcrumbs across nested forks and falls back to branch moves', () => {
    const nodes = [
      makeNode('1', null, 'e4', 1),
      makeNode('2', '1', 'e5', 2),
      makeNode('3', '2', 'Nf3', 3),
      makeNode('4', '3', 'Nc6', 4),
      makeNode('5', '4', 'Bb5', 5),
      // Fork 1: 3...a6 (Morphy Defense) vs 3...Nf6 (no comment -> 3...Nf6 4.O-O)
      makeNode('6a', '5', 'a6', 6, 0, { comment: 'Morphy Defense. Most popular.' }),
      makeNode('7a', '6a', 'Ba4', 7, 0),
      makeNode('8a', '7a', 'c3', 8, 0),
      // Fork 2 under Morphy: 4...d5 (Marshall) vs 4...d6 (manual leaf variationName)
      makeNode('9a', '8a', 'd5', 9, 0, { comment: 'Marshall Counterattack' }),
      makeNode('10a', '9a', 'exd5', 10, 0),
      makeNode('9b', '8a', 'd6', 9, 1),
      makeNode('10b', '9b', 'h3', 10, 0, { variationName: 'Closed Ruy Lopez' }),
      // Second branch at Fork 1
      makeNode('6b', '5', 'Nf6', 6, 1),
      makeNode('7b', '6b', 'O-O', 7, 0),
      makeNode('8b', '7b', 'Nxe4', 8, 0),
    ];

    const vars = extractVariations(nodes);
    expect(vars.map((v) => v.name)).toEqual([
      'Morphy Defense → Marshall Counterattack',
      'Morphy Defense → Closed Ruy Lopez',
      '3...Nf6 4.O-O',
    ]);
    expect(vars[0].breadcrumbs).toEqual(['Morphy Defense', 'Marshall Counterattack']);
  });

  it('supports variationName on RepertoireNodeSchema while staying v1 backup compatible', () => {
    const nodeWithVar = makeNode('n1', null, 'e4', 1, 0, { variationName: 'King Pawn' });
    expect(RepertoireNodeSchema.parse(nodeWithVar).variationName).toBe('King Pawn');

    const v1BackupWithoutVarName = {
      version: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      repertoires: [
        {
          id: 'rep-1',
          title: 'Test',
          color: 'w',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      nodes: [makeNode('n1', null, 'e4', 1)],
      cards: [],
      reviewLog: [],
    };
    expect(() => BackupPayloadSchema.parse(v1BackupWithoutVarName)).not.toThrow();
  });
});
