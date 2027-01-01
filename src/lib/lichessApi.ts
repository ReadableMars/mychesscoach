import { Chess } from 'chess.js';
import type { AnalyzedGame, Side } from '../db/database';

interface LichessGameRaw {
  id: string;
  rated?: boolean;
  createdAt?: number;
  lastMoveAt?: number;
  winner?: 'white' | 'black';
  status?: string;
  opening?: {
    eco?: string;
    name?: string;
  };
  players: {
    white?: { user?: { name?: string; id?: string }; rating?: number };
    black?: { user?: { name?: string; id?: string }; rating?: number };
  };
  moves?: string;
  pgn?: string;
}

export async function fetchLichessGames(
  username: string,
  maxGames = 60,
  onProgress?: (msg: string) => void,
): Promise<AnalyzedGame[]> {
  const cleanUser = username.trim();
  if (!cleanUser) return [];

  onProgress?.(`Lichess oyunları çekiliyor (${cleanUser})...`);

  const url = `https://lichess.org/api/games/user/${encodeURIComponent(cleanUser)}?max=${maxGames}&opening=true&pgnInJson=true&perfType=blitz,rapid,classical,bullet`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/x-ndjson',
    },
  });

  if (res.status === 404) {
    throw new Error(`Lichess kullanıcısı bulunamadı: "${cleanUser}"`);
  }
  if (res.status === 429) {
    throw new Error('Lichess hız sınırına ulaşıldı. Lütfen birkaç saniye bekleyip tekrar deneyin.');
  }
  if (!res.ok) {
    throw new Error(`Lichess API hatası (HTTP ${res.status})`);
  }

  const text = await res.text();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const games: AnalyzedGame[] = [];
  const lowerTarget = cleanUser.toLowerCase();

  for (const line of lines) {
    let raw: LichessGameRaw;
    try {
      raw = JSON.parse(line) as LichessGameRaw;
    } catch {
      continue;
    }

    const whiteName = raw.players?.white?.user?.name ?? 'Anonim';
    const blackName = raw.players?.black?.user?.name ?? 'Anonim';
    const isWhite = whiteName.toLowerCase() === lowerTarget || raw.players?.white?.user?.id?.toLowerCase() === lowerTarget;
    const userColor: Side = isWhite ? 'white' : 'black';
    const opponent = isWhite ? blackName : whiteName;
    const opponentRating = isWhite ? raw.players?.black?.rating : raw.players?.white?.rating;

    let result: 'win' | 'draw' | 'loss' = 'draw';
    if (raw.winner) {
      result = raw.winner === userColor ? 'win' : 'loss';
    }

    const chess = new Chess();
    let parsedOk = false;

    if (raw.pgn) {
      try {
        chess.loadPgn(raw.pgn);
        parsedOk = true;
      } catch {
        parsedOk = false;
      }
    }
    if (!parsedOk && raw.moves) {
      chess.reset();
      for (const san of raw.moves.split(/\s+/).filter(Boolean)) {
        try {
          chess.move(san);
        } catch {
          break;
        }
      }
    }

    const verbose = chess.history({ verbose: true });
    if (verbose.length < 2) continue;

    games.push({
      id: `lichess_${raw.id}`,
      platform: 'lichess',
      username: cleanUser,
      url: `https://lichess.org/${raw.id}`,
      playedAt: raw.createdAt ?? raw.lastMoveAt ?? Date.now(),
      userColor,
      opponent,
      opponentRating,
      result,
      openingName: raw.opening?.name ?? 'Bilinmeyen Açılış',
      eco: raw.opening?.eco,
      pgn: raw.pgn ?? chess.pgn(),
      movesUci: verbose.map((m) => `${m.from}${m.to}${m.promotion ?? ''}`),
      movesSan: verbose.map((m) => m.san),
      deviation: null,
    });
  }

  onProgress?.(`${games.length} Lichess oyunu işlendi.`);
  return games;
}
