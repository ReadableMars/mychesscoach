import { Chess, type Square } from 'chess.js';
import type { Key } from 'chessground/types';
import type { RepertoireNode, Side } from '../db/database';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function normalizeFen(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return parts.slice(0, 4).join(' ');
}

export function getLegalDests(fen: string): Map<Key, Key[]> {
  const chess = new Chess(fen);
  const dests = new Map<Key, Key[]>();
  const moves = chess.moves({ verbose: true });
  for (const m of moves) {
    const from = m.from as Key;
    const to = m.to as Key;
    const list = dests.get(from);
    if (list) {
      list.push(to);
    } else {
      dests.set(from, [to]);
    }
  }
  return dests;
}

export function tryPlayUci(fen: string, from: string, to: string, promotion?: string) {
  const chess = new Chess(fen);
  try {
    const move = chess.move({
      from: from as Square,
      to: to as Square,
      promotion: (promotion as 'q' | 'r' | 'b' | 'n' | undefined) ?? 'q',
    });
    if (!move) return null;
    return {
      san: move.san,
      uci: `${move.from}${move.to}${move.promotion ?? ''}`,
      fen: chess.fen(),
      captured: Boolean(move.captured),
      isCheck: chess.inCheck(),
      isMate: chess.isCheckmate(),
      sideToMove: chess.turn() as 'w' | 'b',
    };
  } catch {
    return null;
  }
}

export function tryPlaySan(fen: string, san: string) {
  const chess = new Chess(fen);
  try {
    const move = chess.move(san);
    if (!move) return null;
    return {
      san: move.san,
      uci: `${move.from}${move.to}${move.promotion ?? ''}`,
      from: move.from,
      to: move.to,
      fen: chess.fen(),
      captured: Boolean(move.captured),
      isCheck: chess.inCheck(),
      isMate: chess.isCheckmate(),
      sideToMove: chess.turn() as 'w' | 'b',
    };
  } catch {
    return null;
  }
}

export function isTrainableNode(node: RepertoireNode, repertoireSide: Side): boolean {
  if (node.ply === 0 || !node.moveUci || !node.parentId) return false;
  if (repertoireSide === 'white') {
    return node.ply % 2 === 1;
  }
  return node.ply % 2 === 0;
}

export interface NodeIndex {
  byId: Map<string, RepertoireNode>;
  childrenByParent: Map<string | null, RepertoireNode[]>;
  root: RepertoireNode | null;
}

export function buildNodeIndex(nodes: RepertoireNode[]): NodeIndex {
  const byId = new Map<string, RepertoireNode>();
  const childrenByParent = new Map<string | null, RepertoireNode[]>();
  let root: RepertoireNode | null = null;

  for (const node of nodes) {
    byId.set(node.id, node);
    if (node.parentId === null) {
      root = node;
    }
    const list = childrenByParent.get(node.parentId);
    if (list) {
      list.push(node);
    } else {
      childrenByParent.set(node.parentId, [node]);
    }
  }

  for (const list of childrenByParent.values()) {
    list.sort((a, b) => {
      if (a.isMainline && !b.isMainline) return -1;
      if (!a.isMainline && b.isMainline) return 1;
      return a.createdAt - b.createdAt;
    });
  }

  return { byId, childrenByParent, root };
}

export function getLineToNode(nodeId: string, byId: Map<string, RepertoireNode>): RepertoireNode[] {
  const path: RepertoireNode[] = [];
  let current = byId.get(nodeId) ?? null;
  const guard = new Set<string>();
  while (current && !guard.has(current.id)) {
    guard.add(current.id);
    path.push(current);
    current = current.parentId ? (byId.get(current.parentId) ?? null) : null;
  }
  return path.reverse();
}

export function formatMoveNumber(ply: number, san: string): string {
  const moveNum = Math.ceil(ply / 2);
  return ply % 2 === 1 ? `${moveNum}. ${san}` : `${moveNum}...${san}`;
}

export function formatLinePgn(path: RepertoireNode[]): string {
  const parts: string[] = [];
  for (const n of path) {
    if (!n.moveSan || n.ply === 0) continue;
    if (n.ply % 2 === 1) {
      parts.push(`${Math.ceil(n.ply / 2)}. ${n.moveSan}`);
    } else {
      if (parts.length === 0) {
        parts.push(`${Math.ceil(n.ply / 2)}...${n.moveSan}`);
      } else {
        parts.push(n.moveSan);
      }
    }
  }
  return parts.join(' ');
}

export function getChapters(nodes: RepertoireNode[]): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const n of nodes) {
    if (n.ply > 0 && n.chapter && !seen.has(n.chapter)) {
      seen.add(n.chapter);
      ordered.push(n.chapter);
    }
  }
  return ordered;
}

export function uciToSquares(uci: string | null | undefined): [Key, Key] | undefined {
  if (!uci || uci.length < 4) return undefined;
  return [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key];
}

export function makeNodeId(repertoireId: string, parentId: string | null, moveUci: string | null): string {
  if (!parentId || !moveUci) return `${repertoireId}__root`;
  return `${parentId}_${moveUci}`;
}

export function getTodayDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
