import { describe, expect, it } from 'vitest';
import {
  createNewCard,
  scheduleReview,
} from '../../src/core/scheduler/fsrs';
import { START_POSITION_KEY } from '../../src/core/chess/positionKey';

describe('FSRS scheduler', () => {
  it('schedules Again sooner than Good', () => {
    const now = new Date('2026-01-01T12:00:00.000Z');
    const card = createNewCard('opening', START_POSITION_KEY, 'e2e4', ['e2e4'], now);

    const again = scheduleReview(card, 1, now);
    const good = scheduleReview(card, 3, now);

    expect(new Date(again.due).getTime()).toBeLessThan(new Date(good.due).getTime());
  });

  it('preserves mistake sourceMeta across reviews', () => {
    const now = new Date('2026-01-01T12:00:00.000Z');
    const card = {
      ...createNewCard('mistake', START_POSITION_KEY, 'd1e2', ['d1e2'], now),
      sourceMeta: {
        color: 'w' as const,
        gameTitle: 'vs Opponent (White)',
        playedSan: 'c3',
        bestSan: 'Qe2',
        evalDropCp: 260,
        kind: 'blunder' as const,
        note: 'Move 12: c3 dropped eval +0.8 → -1.8 (-2.6). Best line: Qe2.',
        moveNumber: 12,
      },
    };
    const reviewed = scheduleReview(card, 1, now);
    expect(reviewed.sourceMeta).toEqual(card.sourceMeta);
  });
});
