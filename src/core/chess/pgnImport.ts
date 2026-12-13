import { Chess } from 'chess.js';
import type {
  AnnotationColor,
  Arrow,
  BoardColor,
  Highlight,
  RepertoireNode,
} from '../validation/schemas';
import { positionKey, START_FEN } from './positionKey';

export interface RepertoireConflict {
  positionKey: string;
  moves: { san: string; uci: string; nodeId: string }[];
}

export interface PgnImportResult {
  headers: Record<string, string>;
  nodes: RepertoireNode[];
  conflicts: RepertoireConflict[];
  warnings: string[];
}

const COLOR_MAP: Record<string, AnnotationColor> = {
  G: 'green',
  R: 'red',
  Y: 'yellow',
  B: 'blue',
};

const INLINE_NAG_MAP: Record<string, number> = {
  '!': 1,
  '?': 2,
  '!!': 3,
  '??': 4,
  '!?': 5,
  '?!': 6,
};

interface ParsedAnnotations {
  comment?: string;
  arrows: Arrow[];
  highlights: Highlight[];
}

export function parseCommentAnnotations(raw: string): ParsedAnnotations {
  const arrows: Arrow[] = [];
  const highlights: Highlight[] = [];

  const cleaned = raw
    .replace(/\[%cal\s+([^\]]+)\]/g, (_match, body: string) => {
      for (const token of body.split(',').map((s) => s.trim())) {
        const m = /^([GRYB])([a-h][1-8])([a-h][1-8])$/.exec(token);
        if (m) {
          arrows.push({ from: m[2], to: m[3], color: COLOR_MAP[m[1]] });
        }
      }
      return '';
    })
    .replace(/\[%csl\s+([^\]]+)\]/g, (_match, body: string) => {
      for (const token of body.split(',').map((s) => s.trim())) {
        const m = /^([GRYB])([a-h][1-8])$/.exec(token);
        if (m) {
          highlights.push({ square: m[2], color: COLOR_MAP[m[1]] });
        }
      }
      return '';
    })
    .replace(/\[%[a-zA-Z]+\s+[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    comment: cleaned.length > 0 ? cleaned : undefined,
    arrows,
    highlights,
  };
}

type Token =
  | { type: 'comment'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'nag'; value: number }
  | { type: 'word'; value: string };

function tokenizeMoveText(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === ';') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }

    if (ch === '{') {
      const end = text.indexOf('}', i + 1);
      const value = end === -1 ? text.slice(i + 1) : text.slice(i + 1, end);
      tokens.push({ type: 'comment', value });
      i = end === -1 ? text.length : end + 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }

    if (ch === '$') {
      let j = i + 1;
      while (j < text.length && /\d/.test(text[j])) j++;
      const num = Number.parseInt(text.slice(i + 1, j), 10);
      if (!Number.isNaN(num) && num > 0) {
        tokens.push({ type: 'nag', value: num });
      }
      i = j;
      continue;
    }

    let j = i;
    while (j < text.length && !/[\s{}();]/.test(text[j])) j++;
    tokens.push({ type: 'word', value: text.slice(i, j) });
    i = j;
  }

  return tokens;
}

const RESULT_TOKENS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

/**
 * Parses an annotated PGN (including recursive variations, comments, NAGs,
 * and Lichess [%cal]/[%csl] shapes) into a normalized RepertoireNode tree.
 */
export function importPgnToNodes(
  pgn: string,
  repertoireId: string,
  userColor: BoardColor,
): PgnImportResult {
  const headers: Record<string, string> = {};
  const lines = pgn.replace(/\r\n/g, '\n').split('\n');
  const moveLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    const headerMatch = /^\[([A-Za-z0-9_]+)\s+"(.*)"\]$/.exec(trimmed);
    if (headerMatch) {
      headers[headerMatch[1]] = headerMatch[2];
    } else {
      moveLines.push(line);
    }
  }

  const startFen = headers.FEN ?? START_FEN;
  const tokens = tokenizeMoveText(moveLines.join('\n'));
  const nodes: RepertoireNode[] = [];
  const warnings: string[] = [];
  const childCountByParent = new Map<string, number>();
  // Deduplicate identical moves under the same parent (e.g. merged PGN lines)
  const existingByParentAndUci = new Map<string, RepertoireNode>();
  let nodeSeq = 0;

  interface Cursor {
    fen: string;
    nodeId: string | null;
    ply: number;
  }

  const rootCursor: Cursor = { fen: startFen, nodeId: null, ply: 0 };

  function parseBranch(startIdx: number, initialCursor: Cursor): number {
    let idx = startIdx;
    let cursor: Cursor = { ...initialCursor };
    let prevCursor: Cursor | null = null;
    let lastNode: RepertoireNode | null = null;

    while (idx < tokens.length) {
      const tok = tokens[idx];

      if (tok.type === 'rparen') {
        return idx + 1;
      }

      if (tok.type === 'lparen') {
        // RAV (variation) branches from the position BEFORE the last move played
        const branchStart = prevCursor ?? cursor;
        idx = parseBranch(idx + 1, branchStart);
        continue;
      }

      if (tok.type === 'comment') {
        if (lastNode) {
          const parsed = parseCommentAnnotations(tok.value);
          if (parsed.comment) {
            lastNode.comment = lastNode.comment
              ? `${lastNode.comment} ${parsed.comment}`
              : parsed.comment;
          }
          if (parsed.arrows.length > 0) {
            lastNode.arrows = [...(lastNode.arrows ?? []), ...parsed.arrows];
          }
          if (parsed.highlights.length > 0) {
            lastNode.highlights = [...(lastNode.highlights ?? []), ...parsed.highlights];
          }
        }
        idx++;
        continue;
      }

      if (tok.type === 'nag') {
        if (lastNode) {
          lastNode.nags = [...(lastNode.nags ?? []), tok.value];
        }
        idx++;
        continue;
      }

      // Word token: skip move numbers ("1.", "12...", "...") and game results
      const rawWord = tok.value;
      if (RESULT_TOKENS.has(rawWord) || /^\d+\.+$/.test(rawWord) || rawWord === '...') {
        idx++;
        continue;
      }

      // Strip leading move number glued to SAN (e.g. "1.e4" or "1...e5")
      const strippedNum = rawWord.replace(/^\d+\.+/, '');
      if (!strippedNum) {
        idx++;
        continue;
      }

      // Separate trailing inline NAG symbols like "Nf3!" or "Bb5?!"
      let sanCandidate = strippedNum;
      let inlineNag: number | undefined;
      for (const suffix of ['!!', '??', '!?', '?!', '!', '?']) {
        if (sanCandidate.endsWith(suffix)) {
          inlineNag = INLINE_NAG_MAP[suffix];
          sanCandidate = sanCandidate.slice(0, -suffix.length);
          break;
        }
      }

      const chess = new Chess(cursor.fen);
      let moveResult;
      try {
        moveResult = chess.move(sanCandidate);
      } catch {
        warnings.push(`Skipped illegal move "${sanCandidate}" at ply ${cursor.ply + 1}`);
        idx++;
        continue;
      }

      const uci = `${moveResult.from}${moveResult.to}${moveResult.promotion ?? ''}`;
      const parentKey = cursor.nodeId ?? '__root__';
      const dedupeKey = `${parentKey}:${uci}`;
      const existing = existingByParentAndUci.get(dedupeKey);

      const nextFen = chess.fen();
      const nextPly = cursor.ply + 1;

      if (existing) {
        prevCursor = { ...cursor };
        cursor = { fen: nextFen, nodeId: existing.id, ply: nextPly };
        lastNode = existing;
      } else {
        const sort = childCountByParent.get(parentKey) ?? 0;
        childCountByParent.set(parentKey, sort + 1);
        nodeSeq++;

        const node: RepertoireNode = {
          id: `${repertoireId}-n${nodeSeq}`,
          repertoireId,
          parentId: cursor.nodeId,
          parentPositionKey: positionKey(cursor.fen),
          positionKey: positionKey(nextFen),
          san: moveResult.san,
          uci,
          ply: nextPly,
          isUserMove: moveResult.color === userColor,
          sort,
          ...(inlineNag ? { nags: [inlineNag] } : {}),
        };

        nodes.push(node);
        existingByParentAndUci.set(dedupeKey, node);

        prevCursor = { ...cursor };
        cursor = { fen: nextFen, nodeId: node.id, ply: nextPly };
        lastNode = node;
      }

      idx++;
    }

    return idx;
  }

  parseBranch(0, rootCursor);
  const conflicts = detectRepertoireConflicts(nodes);

  return { headers, nodes, conflicts, warnings };
}

/**
 * Flags any position inside a repertoire that asks the user to remember
 * two different moves (a repertoire conflict).
 */
export function detectRepertoireConflicts(nodes: RepertoireNode[]): RepertoireConflict[] {
  const byPosition = new Map<string, Map<string, { san: string; uci: string; nodeId: string }>>();

  for (const node of nodes) {
    if (!node.isUserMove) continue;
    let moveMap = byPosition.get(node.parentPositionKey);
    if (!moveMap) {
      moveMap = new Map();
      byPosition.set(node.parentPositionKey, moveMap);
    }
    if (!moveMap.has(node.uci)) {
      moveMap.set(node.uci, { san: node.san, uci: node.uci, nodeId: node.id });
    }
  }

  const conflicts: RepertoireConflict[] = [];
  for (const [posKey, moveMap] of byPosition.entries()) {
    if (moveMap.size > 1) {
      conflicts.push({
        positionKey: posKey,
        moves: Array.from(moveMap.values()),
      });
    }
  }
  return conflicts;
}
