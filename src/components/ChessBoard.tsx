import { useEffect, useRef } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Config } from 'chessground/config';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { Chess } from 'chess.js';
import type { Arrow, BoardColor, Highlight } from '../core/validation/schemas';

export interface ChessBoardProps {
  fen: string;
  orientation: BoardColor;
  interactive?: boolean;
  lastMove?: [string, string];
  arrows?: Arrow[];
  highlights?: Highlight[];
  onMove?: (uci: string, san: string) => void;
}

function computeDests(fen: string): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>();
  const chess = new Chess(fen);
  for (const move of chess.moves({ verbose: true })) {
    const from = move.from as Key;
    const to = move.to as Key;
    const list = dests.get(from) ?? [];
    list.push(to);
    dests.set(from, list);
  }
  return dests;
}

export function ChessBoard({
  fen,
  orientation,
  interactive = false,
  lastMove,
  arrows = [],
  highlights = [],
  onMove,
}: ChessBoardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<Api | null>(null);
  const onMoveRef = useRef(onMove);
  const fenRef = useRef(fen);

  onMoveRef.current = onMove;
  fenRef.current = fen;

  useEffect(() => {
    if (!containerRef.current) return;
    const api = Chessground(containerRef.current, {
      fen,
      orientation: orientation === 'w' ? 'white' : 'black',
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      drawable: { enabled: true, visible: true },
    });
    apiRef.current = api;
    return () => {
      api.destroy();
      apiRef.current = null;
    };
    // Initialize once; subsequent updates go through api.set(...)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;

    const chess = new Chess(fen);
    const turnColor = chess.turn() === 'w' ? 'white' : 'black';
    const dests = interactive ? computeDests(fen) : new Map<Key, Key[]>();

    const autoShapes: DrawShape[] = [
      ...arrows.map((a) => ({
        orig: a.from as Key,
        dest: a.to as Key,
        brush: a.color,
      })),
      ...highlights.map((h) => ({
        orig: h.square as Key,
        brush: h.color,
      })),
    ];

    const config: Config = {
      fen,
      orientation: orientation === 'w' ? 'white' : 'black',
      turnColor,
      lastMove: lastMove ? [lastMove[0] as Key, lastMove[1] as Key] : undefined,
      check: chess.isCheck(),
      movable: {
        free: false,
        color: interactive ? turnColor : undefined,
        dests,
        showDests: interactive,
        events: {
          after: (orig, dest) => {
            const current = new Chess(fenRef.current);
            // shortcut: auto-queen promotion in M0, add promotion picker modal when endgame/tactics need underpromotion
            const result = current.move({ from: orig, to: dest, promotion: 'q' });
            if (result && onMoveRef.current) {
              const uci = `${result.from}${result.to}${result.promotion ?? ''}`;
              onMoveRef.current(uci, result.san);
            }
          },
        },
      },
      drawable: {
        autoShapes,
      },
    };

    api.set(config);
  }, [fen, orientation, interactive, lastMove, arrows, highlights]);

  return (
    <div className="aspect-square w-full max-w-[600px] overflow-hidden rounded-xl border border-zinc-800 shadow-2xl shadow-black/50">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
