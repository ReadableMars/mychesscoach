import { Chess } from 'chess.js';
import type { AnalyzedGame } from '../db/database';
import { normalizeFen, START_FEN } from './chessTree';

export type ExplorerBracket = '1000-1400' | '1400-1800' | '1800-2200' | 'masters';

export interface ExplorerMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  total: number;
  frequencyPct: number;
  whitePct: number;
  drawPct: number;
  blackPct: number;
  averageRating?: number;
}

export interface ExplorerResponse {
  openingName?: string;
  eco?: string;
  totalGames: number;
  moves: ExplorerMove[];
  source: 'lichess' | 'local';
}

export class ExplorerApiError extends Error {
  public readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'ExplorerApiError';
    this.status = status;
  }
}

interface RawLichessMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating?: number;
}

interface RawLichessExplorer {
  white: number;
  draws: number;
  black: number;
  opening?: { eco?: string; name?: string } | null;
  moves: RawLichessMove[];
}

const cache = new Map<string, ExplorerResponse>();

export function clearExplorerCache() {
  cache.clear();
}

export async function fetchExplorerData(
  fen: string,
  bracket: ExplorerBracket,
  signal?: AbortSignal,
  apiToken?: string,
): Promise<ExplorerResponse> {
  const cleanToken = apiToken?.trim() ?? '';
  const cacheKey = `${bracket}::${cleanToken ? 'auth' : 'anon'}::${fen}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  let url: string;
  if (bracket === 'masters') {
    const params = new URLSearchParams({ fen, topGames: '0', moves: '10' });
    url = `https://explorer.lichess.ovh/masters?${params.toString()}`;
  } else {
    const ratingsMap: Record<Exclude<ExplorerBracket, 'masters'>, string> = {
      '1000-1400': '1000,1200,1400',
      '1400-1800': '1400,1600,1800',
      '1800-2200': '1800,2000,2200',
    };
    const params = new URLSearchParams({
      variant: 'standard',
      speeds: 'blitz,rapid,classical',
      ratings: ratingsMap[bracket],
      fen,
      recentGames: '0',
      topGames: '0',
      moves: '10',
    });
    url = `https://explorer.lichess.ovh/lichess?${params.toString()}`;
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (cleanToken) {
    headers.Authorization = `Bearer ${cleanToken}`;
  }

  let res: Response;
  try {
    res = await fetch(url, { headers, signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ExplorerApiError('Ağ bağlantısı kurulamadı', null);
  }

  if (res.status === 401) {
    throw new ExplorerApiError(
      'Lichess Explorer erişimi için kişisel Lichess API Token gerekiyor (HTTP 401).',
      401,
    );
  }
  if (res.status === 429) {
    throw new ExplorerApiError('Lichess Explorer hız sınırına ulaşıldı (HTTP 429).', 429);
  }
  if (!res.ok) {
    throw new ExplorerApiError(`Lichess Explorer HTTP ${res.status}`, res.status);
  }

  const raw = (await res.json()) as RawLichessExplorer;
  const totalGames = (raw.white ?? 0) + (raw.draws ?? 0) + (raw.black ?? 0);

  const moves: ExplorerMove[] = (raw.moves ?? []).map((m) => {
    const total = m.white + m.draws + m.black;
    return {
      uci: m.uci,
      san: m.san,
      white: m.white,
      draws: m.draws,
      black: m.black,
      total,
      frequencyPct: totalGames > 0 ? (total / totalGames) * 100 : 0,
      whitePct: total > 0 ? (m.white / total) * 100 : 0,
      drawPct: total > 0 ? (m.draws / total) * 100 : 0,
      blackPct: total > 0 ? (m.black / total) * 100 : 0,
      averageRating: m.averageRating,
    };
  });

  const parsed: ExplorerResponse = {
    openingName: raw.opening?.name,
    eco: raw.opening?.eco,
    totalGames,
    moves,
    source: 'lichess',
  };

  cache.set(cacheKey, parsed);
  return parsed;
}

/**
 * Computes move frequency and White/Draw/Black stats directly from the user's
 * locally stored Dexie `analyzedGames` when Lichess Explorer returns 401 or is offline.
 */
export function computeLocalExplorerData(
  targetFen: string,
  analyzedGames: AnalyzedGame[],
): ExplorerResponse {
  const targetNorm = normalizeFen(targetFen);
  const byUci = new Map<
    string,
    { uci: string; san: string; white: number; draws: number; black: number }
  >();
  let totalGames = 0;

  for (const game of analyzedGames) {
    if (!game.movesUci?.length) continue;
    const chess = new Chess(START_FEN);
    const maxPly = Math.min(game.movesUci.length, 26);

    for (let i = 0; i < maxPly; i++) {
      if (normalizeFen(chess.fen()) === targetNorm) {
        const uci = game.movesUci[i];
        const san = game.movesSan[i] ?? uci;
        let bucket = byUci.get(uci);
        if (!bucket) {
          bucket = { uci, san, white: 0, draws: 0, black: 0 };
          byUci.set(uci, bucket);
        }

        if (game.result === 'draw') {
          bucket.draws += 1;
        } else {
          const whiteWon =
            (game.userColor === 'white' && game.result === 'win') ||
            (game.userColor === 'black' && game.result === 'loss');
          if (whiteWon) bucket.white += 1;
          else bucket.black += 1;
        }
        totalGames += 1;
        break;
      }

      const uci = game.movesUci[i];
      if (!uci || uci.length < 4) break;
      try {
        const m = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: (uci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? undefined,
        });
        if (!m) break;
      } catch {
        break;
      }
    }
  }

  const moves: ExplorerMove[] = Array.from(byUci.values())
    .map((m) => {
      const total = m.white + m.draws + m.black;
      return {
        uci: m.uci,
        san: m.san,
        white: m.white,
        draws: m.draws,
        black: m.black,
        total,
        frequencyPct: totalGames > 0 ? (total / totalGames) * 100 : 0,
        whitePct: total > 0 ? (m.white / total) * 100 : 0,
        drawPct: total > 0 ? (m.draws / total) * 100 : 0,
        blackPct: total > 0 ? (m.black / total) * 100 : 0,
      };
    })
    .sort((a, b) => b.total - a.total);

  return {
    openingName: 'Kendi Oyunların (Yerel Veritabanı)',
    totalGames,
    moves,
    source: 'local',
  };
}
