import { describe, expect, it } from 'vitest';
import { importPgnToNodes } from '../../src/core/chess/pgnImport';

describe('importPgnToNodes', () => {
  it('parses variations, comments, NAGs, and Lichess arrows/highlights', () => {
    const pgn = `
[Event "Italian Starter"]
[Site "Chess Lab"]

1. e4 { Control the center. [%cal Ge2e4,Ge4d5] [%csl Gd5,Gf5] } 1... e5
2. Nf3! Nc6 (2... Nf6 { Petroff Defense } 3. Nxe5 $1)
3. Bc4 Bc5 { Giuoco Piano }
`;
    const res = importPgnToNodes(pgn, 'italian', 'w');

    expect(res.headers.Event).toBe('Italian Starter');
    expect(res.warnings).toHaveLength(0);
    expect(res.conflicts).toHaveLength(0);

    const e4 = res.nodes.find((n) => n.san === 'e4');
    expect(e4?.isUserMove).toBe(true);
    expect(e4?.comment).toBe('Control the center.');
    expect(e4?.arrows).toEqual([
      { from: 'e2', to: 'e4', color: 'green' },
      { from: 'e4', to: 'd5', color: 'green' },
    ]);
    expect(e4?.highlights).toEqual([
      { square: 'd5', color: 'green' },
      { square: 'f5', color: 'green' },
    ]);

    const nf3 = res.nodes.find((n) => n.san === 'Nf3');
    expect(nf3?.nags).toEqual([1]);

    // Opponent branches Nc6 and Nf6 share Nf3 as parent
    const repliesToNf3 = res.nodes.filter((n) => n.parentId === nf3?.id);
    expect(repliesToNf3.map((n) => n.san)).toEqual(['Nc6', 'Nf6']);
    expect(repliesToNf3.every((n) => !n.isUserMove)).toBe(true);

    const nxe5 = res.nodes.find((n) => n.san === 'Nxe5');
    expect(nxe5?.nags).toEqual([1]);
    expect(nxe5?.isUserMove).toBe(true);
  });

  it('detects repertoire conflicts when two user moves exist for the same position', () => {
    const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bc4 (3. Bb5)';
    const res = importPgnToNodes(pgn, 'conflict-test', 'w');

    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0].moves.map((m) => m.san).sort()).toEqual(['Bb5', 'Bc4']);
  });

  it('warns and skips illegal moves without crashing', () => {
    const pgn = '1. e4 e5 2. Qh9 Nf6';
    const res = importPgnToNodes(pgn, 'bad-move', 'w');

    expect(res.warnings.length).toBeGreaterThan(0);
    expect(res.nodes.map((n) => n.san)).toEqual(['e4', 'e5']);
  });
});
