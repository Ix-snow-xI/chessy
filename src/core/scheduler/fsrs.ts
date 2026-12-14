import {
  createEmptyCard,
  fsrs,
  Rating,
  type Card as FsrsCard,
  type Grade,
} from 'ts-fsrs';
import type {
  CardKind,
  CardRecord,
  ReviewEvent,
  ReviewRating,
} from '../validation/schemas';
import { makeCardKey } from '../chess/positionKey';

const scheduler = fsrs();

function toFsrsGrade(rating: ReviewRating): Grade {
  switch (rating) {
    case 1:
      return Rating.Again;
    case 2:
      return Rating.Hard;
    case 3:
      return Rating.Good;
    case 4:
      return Rating.Easy;
  }
}

function toFsrsCard(record: CardRecord): FsrsCard {
  return {
    due: new Date(record.due),
    stability: record.stability,
    difficulty: record.difficulty,
    elapsed_days: record.elapsedDays,
    scheduled_days: record.scheduledDays,
    reps: record.reps,
    lapses: record.lapses,
    state: record.state,
    last_review: record.lastReview ? new Date(record.lastReview) : undefined,
  };
}

function fromFsrsCard(
  base: Pick<
    CardRecord,
    'cardKey' | 'cardKind' | 'positionKey' | 'expectedUci' | 'acceptedUcis' | 'sourceMeta'
  >,
  card: FsrsCard,
): CardRecord {
  return {
    ...base,
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays: card.elapsed_days,
    scheduledDays: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    lastReview: card.last_review ? card.last_review.toISOString() : null,
  };
}

export function createNewCard(
  cardKind: CardKind,
  beforePositionKey: string,
  expectedUci: string,
  acceptedUcis: string[] = [expectedUci],
  now: Date = new Date(),
): CardRecord {
  const empty = createEmptyCard(now);
  return fromFsrsCard(
    {
      cardKey: makeCardKey(cardKind, beforePositionKey, expectedUci),
      cardKind,
      positionKey: beforePositionKey,
      expectedUci,
      acceptedUcis: acceptedUcis.length > 0 ? acceptedUcis : [expectedUci],
    },
    empty,
  );
}

export function scheduleReview(
  record: CardRecord,
  rating: ReviewRating,
  now: Date = new Date(),
): CardRecord {
  const result = scheduler.next(toFsrsCard(record), now, toFsrsGrade(rating));
  return fromFsrsCard(
    {
      cardKey: record.cardKey,
      cardKind: record.cardKind,
      positionKey: record.positionKey,
      expectedUci: record.expectedUci,
      acceptedUcis: record.acceptedUcis,
      sourceMeta: record.sourceMeta,
    },
    result.card,
  );
}

/**
 * Deterministically rebuilds a CardRecord by replaying its append-only ReviewEvents
 * in chronological order. Guarantees conflict-free sync across devices.
 */
export function replayReviewLog(
  base: Pick<CardRecord, 'cardKind' | 'positionKey' | 'expectedUci' | 'acceptedUcis'>,
  events: ReviewEvent[],
): CardRecord {
  const sorted = [...events].sort(
    (a, b) => new Date(a.reviewedAt).getTime() - new Date(b.reviewedAt).getTime(),
  );
  const initialNow = sorted.length > 0 ? new Date(sorted[0].reviewedAt) : new Date();
  let card = createNewCard(
    base.cardKind,
    base.positionKey,
    base.expectedUci,
    base.acceptedUcis,
    initialNow,
  );

  for (const ev of sorted) {
    card = scheduleReview(card, ev.rating, new Date(ev.reviewedAt));
  }
  return card;
}

const LEARN_AHEAD_MS = 2 * 60 * 1000; // keeps 'Again' (1m) in active queue without pulling in 'Good' (10m)

export function isCardDue(card: CardRecord, now: Date = new Date()): boolean {
  const dueMs = new Date(card.due).getTime();
  const isLearning = card.state === 1 || card.state === 3;
  return dueMs <= now.getTime() + (isLearning ? LEARN_AHEAD_MS : 0);
}
