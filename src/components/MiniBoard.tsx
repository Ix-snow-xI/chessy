import type { BoardColor } from '../core/validation/schemas';

interface MiniBoardProps {
  fen: string;
  orientation?: BoardColor;
  size?: number;
  className?: string;
}

const PIECE_GLYPH: Record<string, string> = {
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
};

const SQUARES = Array.from({ length: 64 }, (_, i) => ({
  row: Math.floor(i / 8),
  col: i % 8,
  light: (Math.floor(i / 8) + (i % 8)) % 2 === 0,
}));

/** Lightweight pure-SVG board thumbnail rendered from a FEN string. */
export function MiniBoard({ fen, orientation = 'w', size = 80, className = '' }: MiniBoardProps) {
  const ranks = (fen.split(' ')[0] ?? '').split('/');
  const pieces: { key: string; row: number; col: number; glyph: string; isWhite: boolean }[] = [];

  for (let r = 0; r < 8 && r < ranks.length; r++) {
    let c = 0;
    for (const ch of ranks[r]) {
      if (ch >= '1' && ch <= '8') {
        c += Number(ch);
      } else {
        const glyph = PIECE_GLYPH[ch.toLowerCase()];
        if (glyph && c < 8) {
          pieces.push({
            key: `${r}-${c}-${ch}`,
            row: orientation === 'b' ? 7 - r : r,
            col: orientation === 'b' ? 7 - c : c,
            glyph,
            isWhite: ch === ch.toUpperCase(),
          });
        }
        c += 1;
      }
    }
  }

  return (
    <svg
      viewBox="0 0 80 80"
      width={size}
      height={size}
      role="img"
      aria-label={`Chess position (${orientation === 'w' ? 'White' : 'Black'} view)`}
      className={`shrink-0 overflow-hidden rounded-lg border border-[#1E2633] ${className}`}
    >
      {SQUARES.map((sq, i) => (
        <rect key={i} x={sq.col * 10} y={sq.row * 10} width={10} height={10} fill={sq.light ? '#CBD5E1' : '#4B5B70'} />
      ))}
      {pieces.map((p) => (
        <text
          key={p.key}
          x={p.col * 10 + 5}
          y={p.row * 10 + 5.4}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="8.2"
          fill={p.isWhite ? '#FFFFFF' : '#0F172A'}
          stroke={p.isWhite ? '#0F172A' : '#E2E8F0'}
          strokeWidth={p.isWhite ? 0.55 : 0.3}
          paintOrder="stroke"
          style={{ userSelect: 'none' }}
        >
          {p.glyph}
        </text>
      ))}
    </svg>
  );
}
