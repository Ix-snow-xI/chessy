import { Chess } from 'chess.js';
import type { BoardColor, RepertoireNode } from '../validation/schemas';
import { positionKey } from '../chess/positionKey';

export interface BookDeviation {
  positionKey: string;
  playedSan: string;
  playedUci: string;
  expectedSan: string;
  expectedUci: string;
  moveNumber: number;
  note: string;
}

/**
 * Walks a game PGN against the user's repertoire nodes (for `userColor`)
 * and returns the first position where the user left their own opening book.
 */
export function findFirstBookDeviation(
  pgn: string,
  userColor: BoardColor,
  repertoireNodes: RepertoireNode[],
): BookDeviation | null {
  const bookByPos = new Map<string, RepertoireNode>();
  for (const node of repertoireNodes) {
    if (!node.isUserMove) continue;
    // Prefer main line (lower sort) if multiple repertoires exist
    const existing = bookByPos.get(node.parentPositionKey);
    if (!existing || node.sort < existing.sort) {
      bookByPos.set(node.parentPositionKey, node);
    }
  }

  if (bookByPos.size === 0) return null;

  const game = new Chess();
  try {
    game.loadPgn(pgn);
  } catch {
    return null;
  }

  const history = game.history({ verbose: true });
  const replay = new Chess();

  for (let i = 0; i < history.length; i++) {
    const mv = history[i];
    const beforeKey = positionKey(replay.fen());

    if (mv.color === userColor) {
      const bookNode = bookByPos.get(beforeKey);
      const playedUci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
      if (bookNode && bookNode.uci !== playedUci) {
        const moveNumber = Math.floor(i / 2) + 1;
        return {
          positionKey: beforeKey,
          playedSan: mv.san,
          playedUci,
          expectedSan: bookNode.san,
          expectedUci: bookNode.uci,
          moveNumber,
          note:
            bookNode.comment ??
            `You left your repertoire on move ${moveNumber}: played ${mv.san} instead of ${bookNode.san}.`,
        };
      }
    }

    replay.move(mv);
  }

  return null;
}
