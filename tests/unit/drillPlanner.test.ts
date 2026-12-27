import { describe, expect, it } from 'vitest';
import { importPgnToNodes } from '../../src/core/chess/pgnImport';
import {
  buildDrillPlanForLine,
  getRepertoireStats,
  nodeCardKey,
  pickNextDrillLine,
  pickNextDrillLineForVariation,
} from '../../src/core/chess/drillPlanner';
import { createNewCard, scheduleReview } from '../../src/core/scheduler/fsrs';
import type { CardRecord } from '../../src/core/validation/schemas';

describe('drillPlanner', () => {
  const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 (3... Nf6 4. Ng5)';
  const { nodes } = importPgnToNodes(pgn, 'rep1', 'w');

  it('computes due and new stats and selects shallowest new line first', () => {
    const now = new Date('2026-01-01T12:00:00.000Z');
    const cards = new Map<string, CardRecord>();
    for (const n of nodes) {
      if (!n.isUserMove) continue;
      const c = createNewCard('opening', n.parentPositionKey, n.uci, [n.uci], now);
      cards.set(c.cardKey, c);
    }

    const stats = getRepertoireStats(nodes, cards, now);
    expect(stats.totalCards).toBe(4); // e4, Nf3, Bc4, Ng5
    expect(stats.dueCards).toBe(4);
    expect(stats.newCards).toBe(4);

    const plan = pickNextDrillLine(nodes, cards, now);
    expect(plan).not.toBeNull();
    expect(plan!.firstDueIndex).toBe(0);
    expect(plan!.line[0].san).toBe('e4');
  });

  it('fast-forwards past already-scheduled setup moves to reach due sideline', () => {
    const now = new Date('2026-01-01T12:00:00.000Z');
    const cards = new Map<string, CardRecord>();
    for (const n of nodes) {
      if (!n.isUserMove) continue;
      let c = createNewCard('opening', n.parentPositionKey, n.uci, [n.uci], now);
      // Mark e4, Nf3, Bc4 as reviewed Good (scheduled into future), leave Ng5 due
      if (n.san !== 'Ng5') {
        c = scheduleReview(c, 3, now);
      }
      cards.set(nodeCardKey(n), c);
    }

    const plan = pickNextDrillLine(nodes, cards, now);
    expect(plan).not.toBeNull();
    expect(plan!.line.map((n) => n.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5']);
    expect(plan!.firstDueIndex).toBe(6); // Ng5 is index 6
  });

  it('builds a drill plan for an explicit target line testing all user moves', () => {
    const sidelineLeaf = nodes.find((n) => n.san === 'Ng5')!;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const line: typeof nodes = [];
    let cur: (typeof nodes)[number] | undefined = sidelineLeaf;
    while (cur) {
      line.push(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    line.reverse();

    const plan = buildDrillPlanForLine(line);
    expect(plan).not.toBeNull();
    expect(plan!.firstDueIndex).toBe(0);
    expect(plan!.dueNodeIds.size).toBe(4);
  });

  it('scopes FSRS due drill to a selected variation and returns null when none are due', () => {
    const now = new Date('2026-01-01T12:00:00.000Z');
    const sidelineLeaf = nodes.find((n) => n.san === 'Ng5')!;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const line: typeof nodes = [];
    let cur: (typeof nodes)[number] | undefined = sidelineLeaf;
    while (cur) {
      line.push(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    line.reverse();

    const cards = new Map<string, CardRecord>();
    for (const n of nodes) {
      if (!n.isUserMove) continue;
      let c = createNewCard('opening', n.parentPositionKey, n.uci, [n.uci], now);
      if (n.san !== 'Ng5') {
        c = scheduleReview(c, 3, now);
      }
      cards.set(nodeCardKey(n), c);
    }

    const duePlan = pickNextDrillLineForVariation(line, cards, now);
    expect(duePlan).not.toBeNull();
    expect(duePlan!.firstDueIndex).toBe(6);
    expect(duePlan!.dueNodeIds.size).toBe(1);

    // Mark Ng5 reviewed too -> no due cards left in this variation
    const ng5Card = cards.get(nodeCardKey(sidelineLeaf))!;
    cards.set(nodeCardKey(sidelineLeaf), scheduleReview(ng5Card, 3, now));
    expect(pickNextDrillLineForVariation(line, cards, now)).toBeNull();
  });

  it('follows due opponent sidelines after a due anchor move', () => {
    const now = new Date('2026-01-01T12:00:00.000Z');
    const cards = new Map<string, CardRecord>();
    for (const n of nodes) {
      if (!n.isUserMove) continue;
      let c = createNewCard('opening', n.parentPositionKey, n.uci, [n.uci], now);
      // Leave anchor e4 and sideline Ng5 due; mark Nf3 and Bc4 as scheduled into future
      if (n.san !== 'e4' && n.san !== 'Ng5') {
        c = scheduleReview(c, 3, now);
      }
      cards.set(nodeCardKey(n), c);
    }

    const plan = pickNextDrillLine(nodes, cards, now);
    expect(plan).not.toBeNull();
    expect(plan!.line.map((n) => n.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5']);
    expect(plan!.firstDueIndex).toBe(0);
    expect(plan!.dueNodeIds.size).toBe(2);
  });
});
