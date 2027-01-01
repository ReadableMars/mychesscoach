import { Chess } from 'chess.js';
import type {
  AnalyzedGame,
  DeviationInfo,
  Repertoire,
  RepertoireNode,
  Side,
} from '../db/database';
import { buildNodeIndex, START_FEN } from './chessTree';

export interface OpeningStatRow {
  openingName: string;
  eco?: string;
  side: Side;
  total: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  leakCount: number;
}

export interface RecurringLeak {
  key: string;
  repertoireId: string;
  repertoireName: string;
  chapter: string;
  userColor: Side;
  ply: number;
  fenBefore: string;
  parentNodeId: string;
  playedSan: string;
  playedUci: string;
  expectedMovesSan: string[];
  expectedMovesUci: string[];
  deviator: 'user' | 'opponent';
  occurrences: number;
  losses: number;
  draws: number;
  wins: number;
  note: string;
  sampleGameUrl: string;
}

export function detectFirstDeviation(
  game: AnalyzedGame,
  repertoires: Repertoire[],
  allNodes: RepertoireNode[],
): DeviationInfo | null {
  const sideReps = repertoires.filter((r) => r.side === game.userColor);
  if (sideReps.length === 0 || game.movesUci.length === 0) return null;

  let bestCandidate: { depth: number; deviation: DeviationInfo | null } | null = null;

  for (const rep of sideReps) {
    const repNodes = allNodes.filter((n) => n.repertoireId === rep.id);
    const index = buildNodeIndex(repNodes);
    if (!index.root) continue;

    // Require at least ply 1 match (for White: user's 1st move; for Black: opponent's 1st move e.g. 1. e4 vs 1. d4)
    const rootChildren = index.childrenByParent.get(index.root.id) ?? [];
    const firstMatch = rootChildren.find((c) => c.moveUci === game.movesUci[0]);
    if (!firstMatch) continue;

    let currentNode = index.root;
    let matchedPly = 0;
    const chess = new Chess(START_FEN);
    let foundDeviation: DeviationInfo | null = null;

    for (let i = 0; i < game.movesUci.length; i++) {
      const uci = game.movesUci[i];
      const san = game.movesSan[i];
      const children = index.childrenByParent.get(currentNode.id) ?? [];

      if (children.length === 0) {
        // Reached end of prepared repertoire line cleanly!
        break;
      }

      const nextNode = children.find((c) => c.moveUci === uci);
      if (nextNode) {
        try {
          chess.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: (uci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? undefined,
          });
        } catch {
          break;
        }
        currentNode = nextNode;
        matchedPly = i + 1;
        continue;
      }

      // Deviation found at ply i + 1
      const isUserTurn = (game.userColor === 'white' && i % 2 === 0) || (game.userColor === 'black' && i % 2 === 1);
      foundDeviation = {
        repertoireId: rep.id,
        repertoireName: rep.name,
        chapter: children[0]?.chapter || currentNode.chapter || rep.name,
        ply: i + 1,
        fenBefore: chess.fen(),
        playedSan: san,
        playedUci: uci,
        expectedMovesSan: children.map((c) => c.moveSan ?? '').filter(Boolean),
        expectedMovesUci: children.map((c) => c.moveUci ?? '').filter(Boolean),
        parentNodeId: currentNode.id,
        deviator: isUserTurn ? 'user' : 'opponent',
        note: children[0]?.note || '',
      };
      break;
    }

    // For Black, prefer matching repertoire with deeper match (e.g. 1.d4 d5 2.c4 vs 1.d4 d5 2.Bf4)
    if (!bestCandidate || matchedPly > bestCandidate.depth) {
      bestCandidate = { depth: matchedPly, deviation: foundDeviation };
    }
  }

  return bestCandidate?.deviation ?? null;
}

export function computeOpeningStats(games: AnalyzedGame[]): OpeningStatRow[] {
  const map = new Map<string, OpeningStatRow>();
  for (const g of games) {
    const key = `${g.userColor}::${g.openingName}`;
    let row = map.get(key);
    if (!row) {
      row = {
        openingName: g.openingName,
        eco: g.eco,
        side: g.userColor,
        total: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        winRate: 0,
        leakCount: 0,
      };
      map.set(key, row);
    }
    row.total += 1;
    if (g.result === 'win') row.wins += 1;
    else if (g.result === 'draw') row.draws += 1;
    else row.losses += 1;
    if (g.deviation) row.leakCount += 1;
    row.winRate = row.total > 0 ? Math.round(((row.wins + row.draws * 0.5) / row.total) * 100) : 0;
  }

  return Array.from(map.values()).sort((a, b) => b.total - a.total);
}

export function aggregateRecurringLeaks(games: AnalyzedGame[]): RecurringLeak[] {
  const map = new Map<string, RecurringLeak>();

  for (const g of games) {
    const d = g.deviation;
    if (!d) continue;
    const key = `${d.repertoireId}::${d.parentNodeId}::${d.playedUci}::${d.deviator}`;
    let item = map.get(key);
    if (!item) {
      item = {
        key,
        repertoireId: d.repertoireId,
        repertoireName: d.repertoireName,
        chapter: d.chapter,
        userColor: g.userColor,
        ply: d.ply,
        fenBefore: d.fenBefore,
        parentNodeId: d.parentNodeId,
        playedSan: d.playedSan,
        playedUci: d.playedUci,
        expectedMovesSan: d.expectedMovesSan,
        expectedMovesUci: d.expectedMovesUci,
        deviator: d.deviator,
        occurrences: 0,
        losses: 0,
        draws: 0,
        wins: 0,
        note: d.note,
        sampleGameUrl: g.url,
      };
      map.set(key, item);
    }
    item.occurrences += 1;
    if (g.result === 'loss') item.losses += 1;
    else if (g.result === 'draw') item.draws += 1;
    else item.wins += 1;
  }

  return Array.from(map.values()).sort((a, b) => {
    // Prioritize user prep mistakes and high occurrence / losses
    const scoreA = a.occurrences * 3 + a.losses * 2 + (a.deviator === 'user' ? 2 : 0);
    const scoreB = b.occurrences * 3 + b.losses * 2 + (b.deviator === 'user' ? 2 : 0);
    return scoreB - scoreA;
  });
}
