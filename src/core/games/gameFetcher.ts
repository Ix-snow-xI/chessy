import type { BoardColor } from '../validation/schemas';

export const DEFAULT_CHESSCOM_USER = 'fulmine-giallo';
export const DEFAULT_LICHESS_USER = 'fulmine_giallo';

export interface ImportedGame {
  id: string;
  source: 'chess.com' | 'lichess' | 'pgn';
  title: string;
  url?: string;
  userColor: BoardColor;
  pgn: string;
  playedAt: string;
  result: string;
  timeClass?: string;
}

interface ChessComArchiveGame {
  url?: string;
  pgn?: string;
  end_time?: number;
  time_class?: string;
  white?: { username?: string; result?: string };
  black?: { username?: string; result?: string };
}

export async function fetchChessComGames(
  username: string,
  limit = 10,
): Promise<ImportedGame[]> {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser) throw new Error('Enter a Chess.com username.');

  const archRes = await fetch(
    `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`,
  );
  if (!archRes.ok) {
    throw new Error(`Chess.com lookup failed (${archRes.status}) for "${cleanUser}".`);
  }

  const archData = (await archRes.json()) as { archives?: string[] };
  const archives = archData.archives ?? [];
  if (archives.length === 0) return [];

  const collected: ImportedGame[] = [];
  for (let i = archives.length - 1; i >= 0 && collected.length < limit; i--) {
    const monthRes = await fetch(archives[i]);
    if (!monthRes.ok) continue;
    const monthData = (await monthRes.json()) as { games?: ChessComArchiveGame[] };
    const games = (monthData.games ?? []).slice().reverse();

    for (const g of games) {
      if (collected.length >= limit) break;
      if (!g.pgn) continue;
      const whiteName = g.white?.username ?? 'White';
      const blackName = g.black?.username ?? 'Black';
      const isWhite = whiteName.toLowerCase() === cleanUser;
      const userColor: BoardColor = isWhite ? 'w' : 'b';
      const opponent = isWhite ? blackName : whiteName;
      const userRes = isWhite ? g.white?.result : g.black?.result;

      collected.push({
        id: g.url ?? `chesscom-${g.end_time ?? collected.length}`,
        source: 'chess.com',
        title: `vs ${opponent} (${isWhite ? 'White' : 'Black'})`,
        url: g.url,
        userColor,
        pgn: g.pgn,
        playedAt: g.end_time ? new Date(g.end_time * 1000).toISOString() : new Date().toISOString(),
        result: userRes ?? '*',
        timeClass: g.time_class,
      });
    }
  }

  return collected;
}

interface LichessNdjsonGame {
  id: string;
  pgn?: string;
  createdAt?: number;
  speed?: string;
  winner?: 'white' | 'black';
  players?: {
    white?: { user?: { name?: string } };
    black?: { user?: { name?: string } };
  };
}

export async function fetchLichessGames(
  username: string,
  limit = 10,
): Promise<ImportedGame[]> {
  const cleanUser = username.trim();
  if (!cleanUser) throw new Error('Enter a Lichess username.');

  const url = `https://lichess.org/api/games/user/${encodeURIComponent(
    cleanUser,
  )}?max=${limit}&pgnInJson=true&opening=true`;

  const res = await fetch(url, {
    headers: { Accept: 'application/x-ndjson' },
  });
  if (!res.ok) {
    throw new Error(`Lichess lookup failed (${res.status}) for "${cleanUser}".`);
  }

  const text = await res.text();
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const games: ImportedGame[] = [];
  for (const line of lines) {
    try {
      const g = JSON.parse(line) as LichessNdjsonGame;
      if (!g.pgn) continue;
      const whiteName = g.players?.white?.user?.name ?? 'White';
      const blackName = g.players?.black?.user?.name ?? 'Black';
      const isWhite = whiteName.toLowerCase() === cleanUser.toLowerCase();
      const userColor: BoardColor = isWhite ? 'w' : 'b';
      const opponent = isWhite ? blackName : whiteName;
      const result = !g.winner
        ? 'draw'
        : (g.winner === 'white') === isWhite
          ? 'win'
          : 'loss';

      games.push({
        id: `lichess-${g.id}`,
        source: 'lichess',
        title: `vs ${opponent} (${isWhite ? 'White' : 'Black'})`,
        url: `https://lichess.org/${g.id}`,
        userColor,
        pgn: g.pgn,
        playedAt: g.createdAt ? new Date(g.createdAt).toISOString() : new Date().toISOString(),
        result,
        timeClass: g.speed,
      });
    } catch {
      // skip malformed NDJSON line
    }
  }

  return games;
}

export function createPastedGame(pgn: string, userColor: BoardColor): ImportedGame {
  return {
    id: `pgn-${crypto.randomUUID().slice(0, 8)}`,
    source: 'pgn',
    title: `Pasted Game (${userColor === 'w' ? 'White' : 'Black'})`,
    userColor,
    pgn,
    playedAt: new Date().toISOString(),
    result: '*',
  };
}
