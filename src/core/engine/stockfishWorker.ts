import { Chess } from 'chess.js';
import { applyUciMove, positionKey } from '../chess/positionKey';
import type { ImportedGame } from '../games/gameFetcher';

export interface MultiPvLine {
  multipv: number;
  scoreCp: number; // from side-to-move's perspective (mate => +/-10000)
  bestMoveUci: string;
  pvUcis?: string[];
}

export interface BlunderFinding {
  positionKey: string;
  playedSan: string;
  playedUci: string;
  bestSan: string;
  expectedUci: string;
  acceptedUcis: string[];
  evalDropCp: number;
  moveNumber: number;
  note: string;
}

export interface EngineEvaluator {
  evaluate(fen: string, opts: { depth: number; multiPv: number }): Promise<MultiPvLine[]>;
  terminate(): void;
}

export class ScanCancelledError extends Error {
  constructor(message = 'Stockfish scan cancelled.') {
    super(message);
    this.name = 'ScanCancelledError';
  }
}

/**
 * Parses a UCI "info" line containing multipv, score (cp or mate), and pv.
 */
export function parseUciInfoLine(line: string): MultiPvLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null;
  if (/\b(upperbound|lowerbound)\b/.test(line)) return null;
  const mpvMatch = /\bmultipv\s+(\d+)/.exec(line);
  const cpMatch = /\bscore\s+cp\s+(-?\d+)/.exec(line);
  const mateMatch = /\bscore\s+mate\s+(-?\d+)/.exec(line);
  const pvMatch = /\bpv\s+(.+)$/.exec(line);

  if (!pvMatch || (!cpMatch && !mateMatch)) return null;

  const pvUcis = pvMatch[1]
    .trim()
    .split(/\s+/)
    .filter((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m));
  if (pvUcis.length === 0) return null;

  const multipv = mpvMatch ? Number.parseInt(mpvMatch[1], 10) : 1;
  let scoreCp = 0;
  if (cpMatch) {
    scoreCp = Number.parseInt(cpMatch[1], 10);
  } else if (mateMatch) {
    const mateIn = Number.parseInt(mateMatch[1], 10);
    scoreCp = mateIn > 0 ? 10000 - mateIn * 10 : -10000 - mateIn * 10;
  }

  return { multipv, scoreCp, bestMoveUci: pvUcis[0], pvUcis: pvUcis.slice(0, 6) };
}

function uciToSan(fen: string, uci: string): string {
  return applyUciMove(fen, uci)?.san ?? uci;
}

function pvToSanLine(fen: string, ucis: string[] | undefined, maxPlies = 4): string {
  if (!ucis || ucis.length === 0) return '';
  let currentFen = fen;
  const sans: string[] = [];
  for (const uci of ucis.slice(0, maxPlies)) {
    const moved = applyUciMove(currentFen, uci);
    if (!moved) break;
    sans.push(moved.san);
    currentFen = moved.fen;
  }
  return sans.join(' ');
}

function formatEval(cp: number): string {
  if (cp >= 9000) return `M${Math.max(1, Math.round((10000 - cp) / 10))}`;
  if (cp <= -9000) return `-M${Math.max(1, Math.round((10000 + cp) / 10))}`;
  return `${cp >= 0 ? '+' : ''}${(cp / 100).toFixed(1)}`;
}

export interface ScanOptions {
  depth?: number;
  blunderThresholdCp?: number;
  acceptableGapCp?: number;
  maxFindings?: number;
  onProgress?: (currentPly: number, totalPlies: number) => void;
}

/**
 * Scans a game for the user's tactical blunders (>= 200cp drop by default)
 * and stores all MultiPV moves within 50cp of best for instant offline grading.
 */
export async function scanGameForBlunders(
  game: ImportedGame,
  engine: EngineEvaluator,
  opts: ScanOptions = {},
): Promise<BlunderFinding[]> {
  const depth = opts.depth ?? 11;
  const blunderThresholdCp = opts.blunderThresholdCp ?? 200;
  const acceptableGapCp = opts.acceptableGapCp ?? 50;
  const maxFindings = opts.maxFindings ?? 6;

  const loaded = new Chess();
  try {
    loaded.loadPgn(game.pgn);
  } catch {
    throw new Error('Invalid game PGN.');
  }
  const history = loaded.history({ verbose: true });
  if (history.length === 0) {
    throw new Error('Invalid game PGN.');
  }

  const startFen = loaded.getHeaders().FEN;
  let replay: Chess;
  try {
    replay = startFen ? new Chess(startFen) : new Chess();
  } catch {
    throw new Error('Invalid game PGN.');
  }
  const findings: BlunderFinding[] = [];

  for (let i = 0; i < history.length; i++) {
    const mv = history[i];
    opts.onProgress?.(i + 1, history.length);

    if (mv.color === game.userColor && findings.length < maxFindings) {
      const beforeFen = replay.fen();
      const legalMoves = replay.moves();

      // Skip move 1-2 boilerplate and forced single-move positions
      if (i >= 4 && legalMoves.length > 1) {
        const lines = await engine.evaluate(beforeFen, { depth, multiPv: 3 });
        if (lines.length > 0) {
          const best = lines[0];
          const playedUci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;

          // Skip positions already hopelessly lost before the move (noise at 1000 Elo)
          if (best.scoreCp > -550) {
            const matchedPv = lines.find((l) => l.bestMoveUci === playedUci);
            let playedCp: number;
            let refutationLine = '';

            if (matchedPv) {
              playedCp = matchedPv.scoreCp;
              if (matchedPv.pvUcis && matchedPv.pvUcis.length > 1) {
                const afterChess = new Chess(beforeFen);
                afterChess.move(mv);
                refutationLine = pvToSanLine(afterChess.fen(), matchedPv.pvUcis.slice(1), 3);
              }
            } else {
              const afterChess = new Chess(beforeFen);
              afterChess.move(mv);
              if (afterChess.isCheckmate()) {
                playedCp = 10000;
              } else if (afterChess.isStalemate()) {
                playedCp = 0;
              } else {
                const afterLines = await engine.evaluate(afterChess.fen(), {
                  depth: Math.max(8, depth - 2),
                  multiPv: 1,
                });
                // Opponent's score negated = user's score after playing mv
                playedCp = afterLines.length > 0 ? -afterLines[0].scoreCp : best.scoreCp;
                if (afterLines.length > 0) {
                  refutationLine = pvToSanLine(afterChess.fen(), afterLines[0].pvUcis, 3);
                }
              }
            }

            const evalDropCp = best.scoreCp - playedCp;
            // Flag >=threshold drops (unless still +5.50+) or any missed forced mate
            if (
              (evalDropCp >= blunderThresholdCp && playedCp < 550) ||
              (best.scoreCp >= 9000 && playedCp < 9000)
            ) {
              const acceptedUcis = lines
                .filter((l) => best.scoreCp - l.scoreCp <= acceptableGapCp)
                .map((l) => l.bestMoveUci);

              const bestSan = uciToSan(beforeFen, best.bestMoveUci);
              const bestLine = pvToSanLine(beforeFen, best.pvUcis, 4) || bestSan;
              const moveNumber = Math.floor(i / 2) + 1;
              const dropPawns = (evalDropCp / 100).toFixed(1);
              const parts = [
                `Move ${moveNumber}: ${mv.san} dropped eval ${formatEval(best.scoreCp)} → ${formatEval(playedCp)} (-${dropPawns}).`,
              ];
              if (refutationLine) {
                parts.push(`Allows: ${refutationLine}.`);
              }
              parts.push(`Best line: ${bestLine}.`);

              findings.push({
                positionKey: positionKey(beforeFen),
                playedSan: mv.san,
                playedUci,
                bestSan,
                expectedUci: best.bestMoveUci,
                acceptedUcis: acceptedUcis.length > 0 ? acceptedUcis : [best.bestMoveUci],
                evalDropCp,
                moveNumber,
                note: parts.join(' '),
              });
            }
          }
        }
      }
    }

    replay.move(mv);
  }

  return findings;
}
