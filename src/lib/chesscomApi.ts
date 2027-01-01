import { Chess } from 'chess.js';
import type { AnalyzedGame, Side } from '../db/database';

interface ChessComArchivesResponse {
  archives: string[];
}

interface ChessComPlayer {
  username: string;
  rating?: number;
  result: string;
}

interface ChessComGameRaw {
  url: string;
  pgn?: string;
  end_time?: number;
  rules?: string;
  white: ChessComPlayer;
  black: ChessComPlayer;
}

const WIN_RESULTS = new Set(['win']);
const DRAW_RESULTS = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
]);

function extractOpeningFromPgn(pgn: string): { name: string; eco?: string } {
  const ecoMatch = pgn.match(/\[ECO\s+"([^"]+)"\]/);
  const ecoUrlMatch = pgn.match(/\[ECOUrl\s+"https?:\/\/www\.chess\.com\/openings\/([^"]+)"\]/);
  const openingMatch = pgn.match(/\[Opening\s+"([^"]+)"\]/);

  let name = openingMatch?.[1] ?? '';
  if (!name && ecoUrlMatch?.[1]) {
    name = decodeURIComponent(ecoUrlMatch[1])
      .replace(/-/g, ' ')
      .replace(/\s+\d+\..*$/, '')
      .trim();
  }
  return {
    name: name || 'Standart Açılış',
    eco: ecoMatch?.[1],
  };
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchChessComGames(
  username: string,
  maxArchives = 2,
  maxGames = 60,
  onProgress?: (msg: string) => void,
): Promise<AnalyzedGame[]> {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser) return [];

  onProgress?.(`Chess.com arşivleri alınıyor (${cleanUser})...`);
  const archivesUrl = `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`;
  const archRes = await fetch(archivesUrl, {
    headers: { Accept: 'application/json' },
  });

  if (archRes.status === 404) {
    throw new Error(`Chess.com kullanıcısı bulunamadı: "${username.trim()}"`);
  }
  if (archRes.status === 429) {
    throw new Error('Chess.com hız sınırına ulaşıldı. Lütfen biraz bekleyin.');
  }
  if (!archRes.ok) {
    throw new Error(`Chess.com API hatası (HTTP ${archRes.status})`);
  }

  const archJson = (await archRes.json()) as ChessComArchivesResponse;
  const recentArchives = (archJson.archives ?? []).slice(-maxArchives).reverse();

  const games: AnalyzedGame[] = [];

  for (let i = 0; i < recentArchives.length; i++) {
    const archiveUrl = recentArchives[i];
    onProgress?.(`Chess.com arşivi indiriliyor (${i + 1}/${recentArchives.length})...`);
    if (i > 0) await delay(260);

    const res = await fetch(archiveUrl, { headers: { Accept: 'application/json' } });
    if (!res.ok) continue;
    const data = (await res.json()) as { games?: ChessComGameRaw[] };
    const monthGames = (data.games ?? []).slice().reverse();

    for (const raw of monthGames) {
      if (games.length >= maxGames) break;
      if (raw.rules && raw.rules !== 'chess') continue;
      if (!raw.pgn) continue;

      const isWhite = raw.white.username.toLowerCase() === cleanUser;
      const userColor: Side = isWhite ? 'white' : 'black';
      const userSide = isWhite ? raw.white : raw.black;
      const oppSide = isWhite ? raw.black : raw.white;

      let result: 'win' | 'draw' | 'loss' = 'loss';
      if (WIN_RESULTS.has(userSide.result)) result = 'win';
      else if (DRAW_RESULTS.has(userSide.result)) result = 'draw';

      const chess = new Chess();
      try {
        chess.loadPgn(raw.pgn);
      } catch {
        continue;
      }

      const verbose = chess.history({ verbose: true });
      if (verbose.length < 2) continue;

      const { name, eco } = extractOpeningFromPgn(raw.pgn);
      const idSuffix = raw.url.split('/').filter(Boolean).pop() ?? `${raw.end_time ?? Date.now()}_${games.length}`;

      games.push({
        id: `chesscom_${idSuffix}`,
        platform: 'chesscom',
        username: username.trim(),
        url: raw.url,
        playedAt: (raw.end_time ?? Math.floor(Date.now() / 1000)) * 1000,
        userColor,
        opponent: oppSide.username,
        opponentRating: oppSide.rating,
        result,
        openingName: name,
        eco,
        pgn: raw.pgn,
        movesUci: verbose.map((m) => `${m.from}${m.to}${m.promotion ?? ''}`),
        movesSan: verbose.map((m) => m.san),
        deviation: null,
      });
    }
    if (games.length >= maxGames) break;
  }

  onProgress?.(`${games.length} Chess.com oyunu işlendi.`);
  return games;
}
