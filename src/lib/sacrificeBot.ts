import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import {
  BOT_MAX_ELO,
  BOT_MIN_ELO,
  UCI_ELO_THRESHOLD,
  stockfishEngine,
  type BotEngineAdapter,
  type CandidateMoveEval,
  type EngineEval,
  type MultiPvLine,
} from './stockfishWorker';

export { BOT_MIN_ELO, BOT_MAX_ELO, UCI_ELO_THRESHOLD };
export type { BotEngineAdapter };

export const BOT_ELO_STEP = 50;
export const DEFAULT_BOT_ELO = 1200;
export const BOT_ELO_PRESETS = [600, 800, 1000, 1200, 1500, 1800, 2200, 2600] as const;

export const LOCK_IN_TRIGGER_CP = -280; // Trigger Lock-In at <= -2.80 pawns (or opponent forced mate)
export const LOCK_IN_RECOVER_CP = 100; // Exit Lock-In early at >= +1.00 pawns to avoid +10.0 stomps
export const LOCK_IN_DEPTH = 11;
export const SHOWMAN_MULTIPV = 10;
export const SHOWMAN_DEPTH = 8;
export const BRILLIANT_PROBE_DEPTH = 9;
export const BRILLIANT_PROBE_LIMIT = 8;
export const BRILLIANT_MAX_CP_LOSS = 65;
export const BRILLIANT_ALT_MAX_CP_LOSS = 95;
export const BRILLIANT_KEEP_EVAL_CP = 100;
export const BRILLIANT_WINDOW_MIN_CP = -150;
export const BRILLIANT_WINDOW_MAX_CP = 720;
export const RUBBER_BAND_MIN_CP = 250;
export const RUBBER_BAND_MAX_CP = 650;
export const RUBBER_BAND_FLOOR_CP = 140;
export const HUMAN_SAFE_FLOOR_CP = -245;
export const TRAP_MAX_CP_LOSS = 240;
export const TRAP_HARD_MAX_CP_LOSS = 260;
export const TRAP_MIN_EVAL_CP = -250;
export const TRICKY_MIN_LOSS_CP = 40;
export const TRICKY_MAX_LOSS_CP = 240;
export const TRICKY_GAP_THRESHOLD_CP = 180;
export const TRICKY_OPP2_BOT_MIN_CP = 120;
export const TRICKY_PROBE_DEPTH = 7;
export const TRICKY_PROBE_LIMIT = 3;
export const SHALLOW_MISTAKE_DEPTH = 2;
export const SHALLOW_MISTAKE_MULTIPV = 5;

export type BotMode = 'SHOWMAN' | 'LOCK_IN';
export type LockInStateBySide = {
  white: BotMode;
  black: BotMode;
};
export type SacrificeKind = 'brilliant' | 'trap' | 'lock_in' | 'tactical' | 'solid';
export type SacrificeArrowBrush = 'cyan' | 'amber' | 'lockin' | 'blue';

export function createInitialLockInState(): LockInStateBySide {
  return { white: 'SHOWMAN', black: 'SHOWMAN' };
}

export function formatCpAsPawns(cp: number): string {
  const pawns = cp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

/** Lichess win-probability drop accuracy metric (0–100%) for local post-game review. */
export function computeMoveAccuracyPct(bestMoverCp: number, playedMoverCp: number): number {
  const toWin = (cp: number) => {
    const c = Math.max(-1200, Math.min(1200, cp));
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
  };
  const drop = Math.max(0, toWin(bestMoverCp) - toWin(playedMoverCp));
  const acc = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

/** Lightweight tactical sacrifice detector for post-game review classification. */
export function isPurposefulMaterialSacrifice(fen: string, uci: string): boolean {
  const flair = inspectMoveFlair(fen, uci);
  return Boolean(flair && flair.isMaterialSacrifice && flair.hasTacticalPurpose);
}

export interface EloCalibration {
  elo: number;
  usesUciElo: boolean;
  uciElo: number | null;
  skillLevel: number;
  searchDepth: number;
  multiPv: number;
  minInaccuracyCp: number;
  maxCpLoss: number;
  jitterCp: number;
  preferNonTopChance: number;
  blunderChance: number;
  maxTrapCpLoss: number;
  sacrificeBonusCp: number;
  tierLabel: string;
}

export interface BotMoveOptions {
  targetElo: number;
  currentMode?: BotMode;
  /** Per-color Lock-In state so White and Black never leak Lock-In across sides. */
  lockInBySide?: LockInStateBySide;
  autoRecovery: boolean;
  /** Aggressive Brilliant Farming + Eval Rubber-Banding (default true). */
  maxBrilliant?: boolean;
  /** Optional engine adapter (defaults to browser/Electron stockfishEngine; injectable in Node). */
  engine?: BotEngineAdapter;
  /** Set false in Feda Analiz when the current turn belongs to the non-bot side. */
  allowLockInForTurn?: boolean;
  /** Deterministic mode for Feda Analiz live arrows (no random Elo jitter). */
  deterministic?: boolean;
}

export interface ObjectiveBestMove {
  uci: string;
  san: string;
  cpWhite: number | null;
  mateWhite: number | null;
  depth: number;
  pv: string[];
}

export interface BotMoveDecision {
  uci: string;
  san: string;
  fenAfter: string;
  sideMoved: 'white' | 'black';
  modeUsed: BotMode;
  nextMode: BotMode;
  nextLockInBySide: LockInStateBySide;
  evalWhiteCp: number | null;
  evalMate: number | null;
  botPerspectiveCp: number | null;
  styleTag: 'Feda !!' | 'Feda Tuzağı ?!' | 'Taktik Şah' | 'Kilitleme (Lock-In)' | 'Sağlam';
  sacrificeKind: SacrificeKind;
  arrowBrush: SacrificeArrowBrush;
  cpDiffFromBest: number;
  comment: string;
  isSacrifice: boolean;
  /** Opponent's PV1 - PV2 refutation gap in cp when a Tricky Move trap is played. */
  trickyRefutationGapCp?: number;
  calibration: EloCalibration;
  engineEval: EngineEval;
  objectiveBest: ObjectiveBestMove;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

const HOT_SQUARES_FOR_WHITE = new Set<string>(['f7', 'g7', 'h7', 'e6', 'f6', 'g6', 'h6']);
const HOT_SQUARES_FOR_BLACK = new Set<string>(['f2', 'g2', 'h2', 'e3', 'f3', 'g3', 'h3']);
const SAC_KING_ZONE_WHITE = new Set<string>(['f7', 'g7', 'h7', 'e6', 'f6']);
const SAC_KING_ZONE_BLACK = new Set<string>(['f2', 'g2', 'h2', 'e3', 'f3']);
const KING_ZONE_FOR_WHITE = new Set<string>(['f7', 'g7', 'h7']);
const KING_ZONE_FOR_BLACK = new Set<string>(['f2', 'g2', 'h2']);
const KING_STORM_WHITE = new Set<string>(['f4', 'g4', 'h4', 'f5', 'g5', 'h5']);
const KING_STORM_BLACK = new Set<string>(['f5', 'g5', 'h5', 'f4', 'g4', 'h4']);

// ---------------------------------------------------------------------------
// Sharp Gambit Opening Book (Plies 1–10)
// ---------------------------------------------------------------------------
interface GambitBookEntry {
  uci: string;
  name: string;
  kind: 'brilliant' | 'trap';
}

function fenPositionKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return `${parts[0] ?? ''} ${parts[1] ?? 'w'}`;
}

function estimatePlyFromFen(fen: string): number {
  const parts = fen.trim().split(/\s+/);
  const turn = parts[1] === 'b' ? 'b' : 'w';
  const fullMove = Math.max(1, Number(parts[5]) || 1);
  return (fullMove - 1) * 2 + (turn === 'b' ? 2 : 1);
}

const GAMBIT_BOOK: Map<string, GambitBookEntry> = (() => {
  const map = new Map<string, GambitBookEntry>();
  const specs: Array<{ line: string[]; uci: string; name: string; kind: 'brilliant' | 'trap' }> = [
    // King's Gambit
    { line: ['e4', 'e5'], uci: 'f2f4', name: 'Şah Gambiti', kind: 'trap' },
    { line: ['e4', 'e5', 'f4', 'exf4'], uci: 'f1c4', name: 'Fil Şah Gambiti', kind: 'trap' },
    { line: ['e4', 'e5', 'f4', 'exf4', 'Nf3', 'g5'], uci: 'f1c4', name: 'Muzio Hazırlığı', kind: 'trap' },
    // Danish Gambit
    { line: ['e4', 'e5', 'd4', 'exd4'], uci: 'c2c3', name: 'Danimarka Gambiti', kind: 'trap' },
    { line: ['e4', 'e5', 'd4', 'exd4', 'c3', 'dxc3'], uci: 'f1c4', name: 'Çifte Danimarka Gambiti', kind: 'trap' },
    // Smith-Morra Gambit
    { line: ['e4', 'c5'], uci: 'd2d4', name: 'Smith-Morra Hazırlığı', kind: 'trap' },
    { line: ['e4', 'c5', 'd4', 'cxd4'], uci: 'c2c3', name: 'Smith-Morra Gambiti', kind: 'trap' },
    // Evans Gambit
    { line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'], uci: 'b2b4', name: 'Evans Gambiti', kind: 'trap' },
    // Fried Liver Attack + Nxf7!!
    { line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], uci: 'f3g5', name: 'Fried Liver Saldırısı', kind: 'trap' },
    { line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Nxd5'], uci: 'g5f7', name: 'Fried Liver Fedası', kind: 'brilliant' },
    // Traxler Counterattack (Black)
    { line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5'], uci: 'f8c5', name: 'Traxler Karşı Fedası', kind: 'brilliant' },
    // Blackburne-Shilling Gambit (Black)
    { line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], uci: 'c6d4', name: 'Blackburne-Shilling Gambiti', kind: 'trap' },
    { line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5'], uci: 'd8g5', name: 'Blackburne-Shilling Tuzağı', kind: 'trap' },
    // Stafford Gambit (Black)
    { line: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5'], uci: 'b8c6', name: 'Stafford Gambiti', kind: 'trap' },
    { line: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3'], uci: 'f8c5', name: 'Stafford Saldırısı', kind: 'trap' },
    // Trompowsky b2 Gambit
    { line: ['d4', 'Nf6', 'Bg5', 'c5', 'd5', 'Qb6'], uci: 'b1c3', name: 'Trompowsky b2 Gambiti', kind: 'trap' },
    { line: ['d4', 'Nf6', 'Bg5', 'c5', 'Bxf6', 'gxf6', 'd5', 'Qb6'], uci: 'b1d2', name: 'Trompowsky b2 Fedası', kind: 'trap' },
    { line: ['d4', 'Nf6', 'Bg5', 'Ne4'], uci: 'h2h4', name: 'Trompowsky Raptor Gambiti', kind: 'trap' },
    // Halloween Gambit
    { line: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6'], uci: 'f3e5', name: 'Halloween At Fedası', kind: 'trap' },
    // Englund Gambit (Black)
    { line: ['d4'], uci: 'e7e5', name: 'Englund Gambiti', kind: 'trap' },
    { line: ['d4', 'e5', 'dxe5'], uci: 'b8c6', name: 'Englund Gambiti Devamı', kind: 'trap' },
    // Blackmar-Diemer Gambit
    { line: ['d4', 'd5'], uci: 'e2e4', name: 'Blackmar-Diemer Gambiti', kind: 'trap' },
    { line: ['d4', 'd5', 'e4', 'dxe4', 'Nc3', 'Nf6'], uci: 'f2f3', name: 'Blackmar-Diemer Piyon Fedası', kind: 'trap' },
  ];

  for (const spec of specs) {
    const c = new Chess();
    let valid = true;
    for (const san of spec.line) {
      try {
        if (!c.move(san)) {
          valid = false;
          break;
        }
      } catch {
        valid = false;
        break;
      }
    }
    if (!valid) continue;
    const key = fenPositionKey(c.fen());
    if (!map.has(key)) {
      map.set(key, { uci: spec.uci, name: spec.name, kind: spec.kind });
    }
  }
  return map;
})();

export function clampBotElo(elo: number): number {
  if (!Number.isFinite(elo)) return DEFAULT_BOT_ELO;
  return Math.round(Math.min(BOT_MAX_ELO, Math.max(BOT_MIN_ELO, elo)));
}

export function getEloTierLabel(elo: number): string {
  const e = clampBotElo(elo);
  if (e < 700) return 'Acemi';
  if (e < 1000) return 'Başlangıç';
  if (e < 1350) return 'Kulüp Oyuncusu';
  if (e < 1650) return 'Orta-İleri';
  if (e < 1950) return 'Aday Usta';
  if (e < 2250) return 'FIDE Ustası';
  if (e < 2500) return 'Uluslararası Usta';
  return 'Büyükusta';
}

function lerpPiecewise(x: number, points: Array<[number, number]>): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (x <= x1) {
      const t = (x - x0) / Math.max(1, x1 - x0);
      return y0 + (y1 - y0) * t;
    }
  }
  return points[points.length - 1][1];
}

/**
 * Calibrates realistic human inaccuracy bands across 400–2800 Elo:
 * - 600–850 Elo: 150–340 cp below best (rejecting mate-in-2 & < -2.20 drops)
 * - ~1000 Elo: ~65% of non-brilliant moves pick PV#2–PV#8 within 90–240 cp below best
 * - 1200–1500 Elo: 50–150 cp below best
 * - >= 1800 Elo: tightens smoothly toward Stockfish #1
 */
export function calibrateBotElo(rawElo: number): EloCalibration {
  const elo = clampBotElo(rawElo);

  const minInaccuracyCp = Math.round(
    lerpPiecewise(elo, [
      [400, 165],
      [600, 145],
      [850, 130],
      [1000, 105],
      [1150, 88],
      [1200, 68],
      [1500, 50],
      [1800, 15],
      [2300, 0],
      [2800, 0],
    ]),
  );

  const maxCpLoss = Math.round(
    lerpPiecewise(elo, [
      [400, 320],
      [600, 300],
      [850, 280],
      [1000, 255],
      [1150, 225],
      [1200, 180],
      [1500, 150],
      [1800, 65],
      [2200, 25],
      [2600, 8],
      [2800, 0],
    ]),
  );

  const jitterCp = Math.round(
    lerpPiecewise(elo, [
      [400, 260],
      [850, 210],
      [1000, 150],
      [1200, 110],
      [1500, 75],
      [1800, 30],
      [2200, 12],
      [2800, 0],
    ]),
  );

  const preferNonTopChance = Number(
    lerpPiecewise(elo, [
      [400, 0.9],
      [600, 0.88],
      [850, 0.86],
      [1000, 0.84],
      [1200, 0.72],
      [1500, 0.56],
      [1800, 0.22],
      [2200, 0.06],
      [2500, 0],
      [2800, 0],
    ]).toFixed(3),
  );

  const maxTrapCpLoss = Math.round(
    lerpPiecewise(elo, [
      [400, TRAP_MAX_CP_LOSS],
      [1500, TRAP_MAX_CP_LOSS],
      [2000, 150],
      [2500, 110],
      [2800, 90],
    ]),
  );

  const sacrificeBonusCp = Math.round(
    lerpPiecewise(elo, [
      [400, 360],
      [1200, 340],
      [1800, 300],
      [2400, 260],
      [2800, 240],
    ]),
  );

  const usesUciElo = elo >= UCI_ELO_THRESHOLD;
  const skillLevel = usesUciElo
    ? 20
    : Math.max(
        0,
        Math.min(8, Math.round(((elo - BOT_MIN_ELO) / (UCI_ELO_THRESHOLD - 1 - BOT_MIN_ELO)) * 8)),
      );

  return {
    elo,
    usesUciElo,
    uciElo: usesUciElo ? elo : null,
    skillLevel,
    searchDepth: SHOWMAN_DEPTH,
    multiPv: SHOWMAN_MULTIPV,
    minInaccuracyCp,
    maxCpLoss,
    jitterCp,
    preferNonTopChance,
    blunderChance: preferNonTopChance,
    maxTrapCpLoss,
    sacrificeBonusCp,
    tierLabel: getEloTierLabel(elo),
  };
}

export function scoreToBotPerspectiveCp(
  cpWhite: number | null,
  mateWhite: number | null,
  botColor: 'w' | 'b',
): number {
  const sign = botColor === 'w' ? 1 : -1;
  if (mateWhite !== null) {
    return (
      (mateWhite > 0 ? 10000 - Math.abs(mateWhite) * 20 : -10000 + Math.abs(mateWhite) * 20) * sign
    );
  }
  return (cpWhite ?? 0) * sign;
}

function getBotMate(mateWhite: number | null, botColor: 'w' | 'b'): number | null {
  if (mateWhite === null) return null;
  return botColor === 'w' ? mateWhite : -mateWhite;
}

export function evaluateLockInTransition(
  currentMode: BotMode,
  botPerspectiveCp: number,
  autoRecovery: boolean,
  facingMate = false,
): { nextMode: BotMode; changed: boolean } {
  if (!autoRecovery) {
    return { nextMode: 'SHOWMAN', changed: currentMode !== 'SHOWMAN' };
  }
  if (currentMode === 'SHOWMAN' && (botPerspectiveCp <= LOCK_IN_TRIGGER_CP || facingMate)) {
    return { nextMode: 'LOCK_IN', changed: true };
  }
  if (currentMode === 'LOCK_IN' && !facingMate && botPerspectiveCp >= LOCK_IN_RECOVER_CP) {
    return { nextMode: 'SHOWMAN', changed: true };
  }
  return { nextMode: currentMode, changed: false };
}

// ---------------------------------------------------------------------------
// Fast Static Exchange Evaluation (SEE) + En Prise / Counter-Sacrifice Detector
// ---------------------------------------------------------------------------
type GridCell = { type: PieceSymbol; color: 'w' | 'b' } | null;
type BoardGrid = GridCell[][];

const KNIGHT_DIRS: ReadonlyArray<[number, number]> = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
];
const DIAG_DIRS: ReadonlyArray<[number, number]> = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];
const ORTHO_DIRS: ReadonlyArray<[number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
const ALL_DIRS: ReadonlyArray<[number, number]> = [...DIAG_DIRS, ...ORTHO_DIRS];

function sqToRC(sq: string): [number, number] {
  return [8 - Number(sq[1]), sq.charCodeAt(0) - 97];
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function extractBoardGrid(chess: Chess): BoardGrid {
  return chess.board().map((row) =>
    row.map((cell) => (cell ? { type: cell.type, color: cell.color } : null)),
  );
}

function cloneBoardGrid(grid: BoardGrid): BoardGrid {
  return grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function findLeastValuableAttacker(
  grid: BoardGrid,
  tr: number,
  tc: number,
  attackerColor: 'w' | 'b',
): { r: number; c: number; piece: PieceSymbol } | null {
  // 1. Pawns
  const pawnRow = attackerColor === 'w' ? tr + 1 : tr - 1;
  if (pawnRow >= 0 && pawnRow < 8) {
    for (const dc of [-1, 1]) {
      const pc = tc + dc;
      if (pc >= 0 && pc < 8) {
        const cell = grid[pawnRow][pc];
        if (cell && cell.color === attackerColor && cell.type === 'p') {
          return { r: pawnRow, c: pc, piece: 'p' };
        }
      }
    }
  }

  // 2. Knights
  for (const [dr, dc] of KNIGHT_DIRS) {
    const r = tr + dr;
    const c = tc + dc;
    if (inBounds(r, c)) {
      const cell = grid[r][c];
      if (cell && cell.color === attackerColor && cell.type === 'n') {
        return { r, c, piece: 'n' };
      }
    }
  }

  // 3. Bishops
  for (const [dr, dc] of DIAG_DIRS) {
    let r = tr + dr;
    let c = tc + dc;
    while (inBounds(r, c)) {
      const cell = grid[r][c];
      if (cell) {
        if (cell.color === attackerColor && cell.type === 'b') {
          return { r, c, piece: 'b' };
        }
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // 4. Rooks
  for (const [dr, dc] of ORTHO_DIRS) {
    let r = tr + dr;
    let c = tc + dc;
    while (inBounds(r, c)) {
      const cell = grid[r][c];
      if (cell) {
        if (cell.color === attackerColor && cell.type === 'r') {
          return { r, c, piece: 'r' };
        }
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // 5. Queens
  for (const [dr, dc] of ALL_DIRS) {
    let r = tr + dr;
    let c = tc + dc;
    while (inBounds(r, c)) {
      const cell = grid[r][c];
      if (cell) {
        if (cell.color === attackerColor && cell.type === 'q') {
          return { r, c, piece: 'q' };
        }
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // 6. King
  for (const [dr, dc] of ALL_DIRS) {
    const r = tr + dr;
    const c = tc + dc;
    if (inBounds(r, c)) {
      const cell = grid[r][c];
      if (cell && cell.color === attackerColor && cell.type === 'k') {
        return { r, c, piece: 'k' };
      }
    }
  }

  return null;
}

function countAttackers(
  grid: BoardGrid,
  tr: number,
  tc: number,
  color: 'w' | 'b',
): { count: number; minValue: number } {
  let count = 0;
  let minValue = Infinity;

  const pawnRow = color === 'w' ? tr + 1 : tr - 1;
  if (pawnRow >= 0 && pawnRow < 8) {
    for (const dc of [-1, 1]) {
      const pc = tc + dc;
      if (pc >= 0 && pc < 8) {
        const cell = grid[pawnRow][pc];
        if (cell && cell.color === color && cell.type === 'p') {
          count += 1;
          minValue = Math.min(minValue, PIECE_VALUES.p);
        }
      }
    }
  }

  for (const [dr, dc] of KNIGHT_DIRS) {
    const r = tr + dr;
    const c = tc + dc;
    if (inBounds(r, c)) {
      const cell = grid[r][c];
      if (cell && cell.color === color && cell.type === 'n') {
        count += 1;
        minValue = Math.min(minValue, PIECE_VALUES.n);
      }
    }
  }

  for (const [dr, dc] of DIAG_DIRS) {
    let r = tr + dr;
    let c = tc + dc;
    while (inBounds(r, c)) {
      const cell = grid[r][c];
      if (cell) {
        if (cell.color === color && (cell.type === 'b' || cell.type === 'q')) {
          count += 1;
          minValue = Math.min(minValue, PIECE_VALUES[cell.type]);
        }
        break;
      }
      r += dr;
      c += dc;
    }
  }

  for (const [dr, dc] of ORTHO_DIRS) {
    let r = tr + dr;
    let c = tc + dc;
    while (inBounds(r, c)) {
      const cell = grid[r][c];
      if (cell) {
        if (cell.color === color && (cell.type === 'r' || cell.type === 'q')) {
          count += 1;
          minValue = Math.min(minValue, PIECE_VALUES[cell.type]);
        }
        break;
      }
      r += dr;
      c += dc;
    }
  }

  for (const [dr, dc] of ALL_DIRS) {
    const r = tr + dr;
    const c = tc + dc;
    if (inBounds(r, c)) {
      const cell = grid[r][c];
      if (cell && cell.color === color && cell.type === 'k') {
        count += 1;
        minValue = Math.min(minValue, PIECE_VALUES.k);
      }
    }
  }

  return { count, minValue };
}

/**
 * Static Exchange Evaluation (SEE) on `destSq` right after `moverColor` moved `movedPiece`
 * onto `destSq` (optionally capturing `capturedPiece`). Negative = mover loses material.
 */
function staticExchangeEval(
  gridAfterMove: BoardGrid,
  destSq: string,
  movedPiece: PieceSymbol,
  moverColor: 'w' | 'b',
  capturedPiece?: PieceSymbol,
): number {
  const sim = cloneBoardGrid(gridAfterMove);
  const [tr, tc] = sqToRC(destSq);
  const gains: number[] = [capturedPiece ? PIECE_VALUES[capturedPiece] : 0];
  let pieceOnSq: PieceSymbol = movedPiece;
  let side: 'w' | 'b' = moverColor === 'w' ? 'b' : 'w';

  for (let ply = 0; ply < 16; ply += 1) {
    const atk = findLeastValuableAttacker(sim, tr, tc, side);
    if (!atk) break;
    gains.push(PIECE_VALUES[pieceOnSq] - gains[gains.length - 1]);
    sim[atk.r][atk.c] = null;
    pieceOnSq = atk.piece;
    side = side === 'w' ? 'b' : 'w';
  }

  for (let i = gains.length - 1; i >= 1; i -= 1) {
    gains[i - 1] = -Math.max(-gains[i - 1], gains[i]);
  }
  return gains[0];
}

function squareHangLossCp(grid: BoardGrid, sq: string, ownerColor: 'w' | 'b'): number {
  const [r, c] = sqToRC(sq);
  const cell = grid[r][c];
  if (!cell || cell.color !== ownerColor || cell.type === 'p' || cell.type === 'k') return 0;
  const see = staticExchangeEval(grid, sq, cell.type, ownerColor, undefined);
  return see < 0 ? -see : 0;
}

interface EnPrisePiece {
  square: Square;
  piece: PieceSymbol;
  hangLossCp: number;
}

function findEnPrisePieces(chess: Chess, ownerColor: 'w' | 'b'): EnPrisePiece[] {
  const grid = extractBoardGrid(chess);
  const enemyColor: 'w' | 'b' = ownerColor === 'w' ? 'b' : 'w';
  const board = chess.board();
  const out: EnPrisePiece[] = [];

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const cell = board[r][c];
      if (!cell || cell.color !== ownerColor || cell.type === 'p' || cell.type === 'k') continue;
      const opp = countAttackers(grid, r, c, enemyColor);
      if (opp.count === 0) continue;
      const own = countAttackers(grid, r, c, ownerColor);
      const attackedByCheaper = opp.minValue < PIECE_VALUES[cell.type] - 40;
      const undefendedAndAttacked = own.count === 0 && opp.count > 0;
      const outnumbered = opp.count > own.count;
      const hangLossCp = squareHangLossCp(grid, cell.square, ownerColor);

      if (hangLossCp >= 150 && (attackedByCheaper || undefendedAndAttacked || outnumbered)) {
        out.push({ square: cell.square, piece: cell.type, hangLossCp });
      }
    }
  }
  return out;
}

interface MoveFlairInfo {
  move: Move;
  isDirectSacrifice: boolean;
  isCounterSacrifice: boolean;
  isMaterialSacrifice: boolean;
  isPawnGambit: boolean;
  isCheck: boolean;
  isMate: boolean;
  isKingHotSquare: boolean;
  isQueenTrade: boolean;
  isSimplifyingTrade: boolean;
  kingDist: number;
  attacksEnemyMajor: boolean;
  hasTacticalPurpose: boolean;
  sacTier: number;
  forcesSharpReply: boolean;
  strongKingAttack: boolean;
  seeCp: number;
  materialOfferedCp: number;
  materialSacrificed: number; // Standard pawn points (e.g. exchange = 2, minor = 2–3, rook = 4–5)
  tensionScore: number;
  tacticalPriority: number;
}

interface CandidateAnalysis extends MoveFlairInfo {
  uci: string;
  san: string;
  botCp: number;
  botMate: number | null;
  cpWhite: number | null;
  mateWhite: number | null;
  depth: number;
  pv: string[];
  allowsMateIn1: boolean;
  allowsImmediateMate: boolean;
  tag: 'brilliant' | 'trap' | 'tactical' | 'solid';
  selectionBonus: number;
  gambitName?: string;
  isTrickyTrap?: boolean;
  refutationGapCp?: number;
  opp2BotCp?: number;
}

interface PrecomputedFlairContext {
  enPriseBefore: EnPrisePiece[];
  gridBefore: BoardGrid;
  enemyMajorBefore: Array<{ r: number; c: number; ownAttackers: number }>;
}

function buildFlairContext(chess: Chess, botColor: 'w' | 'b'): PrecomputedFlairContext {
  const gridBefore = extractBoardGrid(chess);
  const enPriseBefore = findEnPrisePieces(chess, botColor);
  const enemyColor: 'w' | 'b' = botColor === 'w' ? 'b' : 'w';
  const enemyMajorBefore: Array<{ r: number; c: number; ownAttackers: number }> = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const cell = gridBefore[r][c];
      if (cell && cell.color === enemyColor && (cell.type === 'q' || cell.type === 'r')) {
        enemyMajorBefore.push({
          r,
          c,
          ownAttackers: countAttackers(gridBefore, r, c, botColor).count,
        });
      }
    }
  }
  return { enPriseBefore, gridBefore, enemyMajorBefore };
}

function getAttackedSquaresByPiece(
  grid: BoardGrid,
  sq: string,
  piece: PieceSymbol,
  color: 'w' | 'b',
): Array<[number, number]> {
  const [sr, sc] = sqToRC(sq);
  const targets: Array<[number, number]> = [];

  if (piece === 'p') {
    const nr = color === 'w' ? sr - 1 : sr + 1;
    if (nr >= 0 && nr < 8) {
      if (sc - 1 >= 0) targets.push([nr, sc - 1]);
      if (sc + 1 < 8) targets.push([nr, sc + 1]);
    }
    return targets;
  }

  if (piece === 'n') {
    for (const [dr, dc] of KNIGHT_DIRS) {
      const r = sr + dr;
      const c = sc + dc;
      if (inBounds(r, c)) targets.push([r, c]);
    }
    return targets;
  }

  if (piece === 'k') {
    for (const [dr, dc] of ALL_DIRS) {
      const r = sr + dr;
      const c = sc + dc;
      if (inBounds(r, c)) targets.push([r, c]);
    }
    return targets;
  }

  const dirs = piece === 'b' ? DIAG_DIRS : piece === 'r' ? ORTHO_DIRS : ALL_DIRS;
  for (const [dr, dc] of dirs) {
    let r = sr + dr;
    let c = sc + dc;
    while (inBounds(r, c)) {
      targets.push([r, c]);
      if (grid[r][c] !== null) break;
      r += dr;
      c += dc;
    }
  }
  return targets;
}

function findKingSquare(chess: Chess, color: 'w' | 'b'): Square | null {
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const sq = board[r][c];
      if (sq && sq.type === 'k' && sq.color === color) {
        return sq.square;
      }
    }
  }
  return null;
}

function chebyshevDistance(a: string, b: string): number {
  const df = Math.abs(a.charCodeAt(0) - b.charCodeAt(0));
  const dr = Math.abs(Number(a[1]) - Number(b[1]));
  return Math.max(df, dr);
}

function computeFileOpenness(grid: BoardGrid, col: number, color: 'w' | 'b'): 'open' | 'semi' | 'closed' {
  let ownPawns = 0;
  let enemyPawns = 0;
  for (let r = 0; r < 8; r += 1) {
    const cell = grid[r][col];
    if (cell && cell.type === 'p') {
      if (cell.color === color) ownPawns += 1;
      else enemyPawns += 1;
    }
  }
  if (ownPawns === 0 && enemyPawns === 0) return 'open';
  if (ownPawns === 0) return 'semi';
  return 'closed';
}

function inspectMoveFlair(
  fen: string,
  uci: string,
  ctx?: PrecomputedFlairContext,
): MoveFlairInfo | null {
  let flairCtx = ctx;
  if (!flairCtx) {
    const chessBefore = new Chess(fen);
    flairCtx = buildFlairContext(chessBefore, chessBefore.turn());
  }
  const hungBefore = flairCtx.enPriseBefore;

  const chess = new Chess(fen);
  let move: Move | null = null;
  try {
    move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: (uci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? undefined,
    });
  } catch {
    return null;
  }
  if (!move) return null;

  const enemyColor: 'w' | 'b' = move.color === 'w' ? 'b' : 'w';
  const gridAfter = extractBoardGrid(chess);
  const enemyKingSq = findKingSquare(chess, enemyColor);
  const enemyKingRC = enemyKingSq ? sqToRC(enemyKingSq) : null;
  const kingDist = enemyKingSq ? chebyshevDistance(move.to, enemyKingSq) : 8;
  const hotSet = move.color === 'w' ? HOT_SQUARES_FOR_WHITE : HOT_SQUARES_FOR_BLACK;
  const sacKingZoneSet = move.color === 'w' ? SAC_KING_ZONE_WHITE : SAC_KING_ZONE_BLACK;
  const kingZoneSet = move.color === 'w' ? KING_ZONE_FOR_WHITE : KING_ZONE_FOR_BLACK;
  const stormSet = move.color === 'w' ? KING_STORM_WHITE : KING_STORM_BLACK;
  const isKingHotSquare = hotSet.has(move.to) || kingDist <= 2;

  const isCheck = chess.inCheck();
  const isMate = chess.isCheckmate();
  const movedValue = PIECE_VALUES[move.piece];
  const capturedValue = move.captured ? PIECE_VALUES[move.captured] : 0;

  const opponentReplies = chess.moves({ verbose: true });
  const capturesOnDest = opponentReplies.filter((r) => r.to === move!.to);
  const [destR, destC] = sqToRC(move.to);
  const oppDestAtk = countAttackers(gridAfter, destR, destC, enemyColor);
  const ownDestDef = countAttackers(gridAfter, destR, destC, move.color);

  const seeCp =
    capturesOnDest.length > 0
      ? staticExchangeEval(gridAfter, move.to, move.piece, move.color, move.captured)
      : capturedValue;

  // Compute direct & discovered attacks created by this move (for Tactical Purpose Gate)
  const pieceAfter = move.promotion ?? move.piece;
  const attackedByMoved = getAttackedSquaresByPiece(gridAfter, move.to, pieceAfter, move.color);
  let directAttacksEnemyMajor = false;
  let directAttacksEnemyMinor = false;
  let directAttacksEnemyKingZone = false;

  for (const [ar, ac] of attackedByMoved) {
    const cell = gridAfter[ar][ac];
    if (cell && cell.color === enemyColor) {
      if (cell.type === 'q' || cell.type === 'r') directAttacksEnemyMajor = true;
      else if (cell.type === 'n' || cell.type === 'b') directAttacksEnemyMinor = true;
    }
    if (enemyKingRC && Math.max(Math.abs(ar - enemyKingRC[0]), Math.abs(ac - enemyKingRC[1])) <= 1) {
      directAttacksEnemyKingZone = true;
    }
  }

  let discoveredAttacksEnemyMajor = false;
  if (!directAttacksEnemyMajor) {
    for (const maj of flairCtx.enemyMajorBefore) {
      const cell = gridAfter[maj.r][maj.c];
      if (!cell || cell.color !== enemyColor || (cell.type !== 'q' && cell.type !== 'r')) continue;
      if (countAttackers(gridAfter, maj.r, maj.c, move.color).count > maj.ownAttackers) {
        discoveredAttacksEnemyMajor = true;
        break;
      }
    }
  }
  const attacksEnemyMajor = directAttacksEnemyMajor || discoveredAttacksEnemyMajor;

  // 1. Direct Sacrifice Detection (non-pawn N/B/R/Q moving onto square where opponent wins material)
  let isDirectSacrifice = false;
  let isPawnGambit = false;
  let directLossCp = 0;

  if (move.piece !== 'p' && move.piece !== 'k' && capturesOnDest.length > 0) {
    const attackedByCheaper = oppDestAtk.minValue < movedValue - 40;
    const outnumbered = oppDestAtk.count > ownDestDef.count;
    if (seeCp <= -150) {
      isDirectSacrifice = true;
      directLossCp = -seeCp;
    } else if (
      seeCp < -40 &&
      (attackedByCheaper || outnumbered) &&
      movedValue - capturedValue >= 150
    ) {
      isDirectSacrifice = true;
      directLossCp = Math.max(-seeCp, movedValue - capturedValue);
    }
  } else if (move.piece === 'p' && capturesOnDest.length > 0 && seeCp <= -80) {
    if (chess.moveNumber() <= 14 || isKingHotSquare || isCheck) {
      isPawnGambit = true;
    }
  }

  // 2. Counter-Sacrifice Detection (pre-existing en prise N/B/R/Q intentionally left hanging!)
  let isCounterSacrifice = false;
  let counterLossCp = 0;

  if (hungBefore.length > 0) {
    for (const hung of hungBefore) {
      if (hung.square === move.from) continue; // We moved the hanging piece away (saved it)
      const [hr, hc] = sqToRC(hung.square);
      const cellStillThere = gridAfter[hr][hc];
      if (!cellStillThere || cellStillThere.color !== move.color || cellStillThere.type !== hung.piece) {
        continue;
      }

      const oppCanTakeHung = isCheck
        ? countAttackers(gridAfter, hr, hc, enemyColor).count > 0
        : opponentReplies.some((r) => r.to === hung.square);
      if (!oppCanTakeHung) continue;

      const lossAfter = squareHangLossCp(gridAfter, hung.square, move.color);
      // Must leave genuine net material hanging (exclude equal mutual piece trades)
      const netCounterLoss = lossAfter - capturedValue;
      if (lossAfter >= 150 && netCounterLoss >= 150) {
        isCounterSacrifice = true;
        counterLossCp = Math.max(counterLossCp, netCounterLoss);
      }
    }
  }

  const isMaterialSacrifice = isDirectSacrifice || isCounterSacrifice;
  const materialOfferedCp = Math.max(directLossCp, counterLossCp, isPawnGambit ? 100 : 0);
  const materialSacrificed = isMaterialSacrifice
    ? Math.max(2, Math.round(Math.max(directLossCp, counterLossCp) / 100))
    : isPawnGambit
      ? 1
      : 0;

  // Tactical Purpose Gate: blocks empty giveaways (e.g. 5. Ba6??) from brilliant/trap classification
  const counterSacHasThreat =
    Boolean(move.captured) ||
    isCheck ||
    attacksEnemyMajor ||
    directAttacksEnemyMinor ||
    directAttacksEnemyKingZone ||
    kingDist <= 1;

  const hasTacticalPurpose =
    isCheck ||
    Boolean(move.captured) ||
    attacksEnemyMajor ||
    kingDist <= 1 ||
    (isCounterSacrifice && counterSacHasThreat);

  // Pre-filter sacrifice priority tier for depth-9 brilliant probing:
  // 3: Checks by N/B/R/Q onto enemy-defended squares (deflection/attraction sacs)
  // 2: Counter-sacrifices leaving a hanging piece to capture/check/threaten elsewhere
  // 1: Captures onto defended king-zone squares (f7/g7/h7/e6/f6 or f2/g2/h2/e3/f3)
  // 0: Other purposeful sacrifices
  const isPieceCheckSac =
    isCheck &&
    move.piece !== 'p' &&
    move.piece !== 'k' &&
    (capturesOnDest.length > 0 || oppDestAtk.count > 0) &&
    isDirectSacrifice;
  const isKingZoneCaptureSac =
    isDirectSacrifice &&
    Boolean(move.captured) &&
    (sacKingZoneSet.has(move.to) || kingDist <= 1);
  const sacTier = isPieceCheckSac
    ? 3
    : isCounterSacrifice && counterSacHasThreat
      ? 2
      : isKingZoneCaptureSac
        ? 1
        : 0;

  // 3. Tactical Tension / Position-Shaping Score ("Brilliant Farming")
  const oppQueenCanRecapture = capturesOnDest.some((r) => r.piece === 'q');
  const isQueenTrade =
    (move.piece === 'q' && move.captured === 'q') ||
    (move.piece === 'q' && !isDirectSacrifice && oppQueenCanRecapture && ownDestDef.count > 0);

  const isSimplifyingTrade =
    !isQueenTrade &&
    !isMaterialSacrifice &&
    move.piece !== 'p' &&
    Boolean(move.captured) &&
    move.captured !== 'p' &&
    capturesOnDest.length > 0 &&
    PIECE_VALUES[move.piece] <= capturedValue + 50;

  let tensionScore = 0;
  if (isQueenTrade) tensionScore -= 200;
  if (isSimplifyingTrade) tensionScore -= 80;

  // Reward pieces targeting enemy king zone (f7/g7/h7 or f2/g2/h2)
  if (move.piece !== 'k') {
    if (kingZoneSet.has(move.to)) {
      tensionScore += 90;
    } else if (kingDist <= 2) {
      tensionScore += 65;
    } else if (isKingHotSquare) {
      tensionScore += 45;
    }
  }

  // Reward heavy pieces claiming open or semi-open files
  if (move.piece === 'r' || move.piece === 'q') {
    const fileState = computeFileOpenness(gridAfter, destC, move.color);
    if (fileState === 'open') tensionScore += 50;
    else if (fileState === 'semi') tensionScore += 35;
  }

  // Reward kingside pawn storms (h4/g4/f4 or h5/g5/f5)
  if (move.piece === 'p' && stormSet.has(move.to)) {
    tensionScore += 55;
  }

  if (isCheck) tensionScore += 40;
  if (attacksEnemyMajor) tensionScore += 45;
  if (move.captured && !isQueenTrade && !isSimplifyingTrade) tensionScore += 25;

  const ripsKingShield =
    (move.captured === 'p' && kingDist <= 2) ||
    (isKingHotSquare && (move.piece === 'b' || move.piece === 'n' || move.piece === 'r' || move.piece === 'q'));

  const forcesSharpReply =
    isCheck ||
    opponentReplies.length <= 7 ||
    attacksEnemyMajor ||
    (ripsKingShield && capturesOnDest.length > 0) ||
    (isMaterialSacrifice && (kingDist <= 2 || Boolean(move.captured) || isCounterSacrifice));

  const strongKingAttack =
    isMate ||
    (isCheck && kingDist <= 2) ||
    (isMaterialSacrifice && (isKingHotSquare || isCheck || isCounterSacrifice)) ||
    (ripsKingShield && isCheck);

  let tacticalPriority = tensionScore;
  if (isMate) tacticalPriority += 1200;
  if (isPieceCheckSac) tacticalPriority += 420;
  if (isDirectSacrifice) tacticalPriority += 320 + Math.min(260, directLossCp * 0.5);
  if (isCounterSacrifice) tacticalPriority += 360 + Math.min(260, counterLossCp * 0.5);
  if (isKingZoneCaptureSac) tacticalPriority += 200;
  if (isKingHotSquare) tacticalPriority += 120;
  if (isCheck) tacticalPriority += 110;
  if (attacksEnemyMajor) tacticalPriority += 95;
  if (move.captured) tacticalPriority += 60;
  if (isPawnGambit) tacticalPriority += 80;

  return {
    move,
    isDirectSacrifice,
    isCounterSacrifice,
    isMaterialSacrifice,
    isPawnGambit,
    isCheck,
    isMate,
    isKingHotSquare,
    isQueenTrade,
    isSimplifyingTrade,
    kingDist,
    attacksEnemyMajor,
    hasTacticalPurpose,
    sacTier,
    forcesSharpReply,
    strongKingAttack,
    seeCp,
    materialOfferedCp,
    materialSacrificed,
    tensionScore,
    tacticalPriority,
  };
}

/**
 * Strict Chess.com / ChessRank `!!` Brilliant filter so sacrifices earn `!!`, not `?`:
 * - Passes Tactical Purpose Gate
 * - Position isn't already trivially won (> +650 cp) without a sacrifice, OR candidate forces mate
 * - Sound: evalLoss <= 65 cp vs SF #1, OR (materialSacrificed >= 2 && evalAfter >= +100 cp && evalLoss <= 95 cp)
 */
function isStrictBrilliant(
  cand: CandidateAnalysis,
  evalBefore: number,
  bestNonSacCp?: number,
): boolean {
  if (cand.allowsImmediateMate) return false;
  if (!cand.isMaterialSacrifice) return false;
  if (!cand.hasTacticalPurpose) return false;

  const bestIsForcedMate = evalBefore >= 9000;
  const candIsForcedMate = cand.botCp >= 9000 || (cand.botMate !== null && cand.botMate > 0);
  if (bestIsForcedMate && !candIsForcedMate) return false;

  // Allow winning sacrifices (e.g. Greek Gift Bxh7+ at +700 cp) when non-sacrifice moves aren't already > +720 cp,
  // or when the sacrifice is a strict breakthrough #1 beating all non-sacrifices by >= +0.25 pawns (up to +8.50).
  const effectiveBefore =
    bestNonSacCp !== undefined && cand.botCp > BRILLIANT_WINDOW_MAX_CP
      ? Math.min(evalBefore, bestNonSacCp)
      : evalBefore;
  const isBreakthroughSac =
    bestNonSacCp !== undefined &&
    cand.botCp >= bestNonSacCp + 25 &&
    bestNonSacCp <= 850;
  const inWindow =
    (effectiveBefore >= BRILLIANT_WINDOW_MIN_CP && effectiveBefore <= BRILLIANT_WINDOW_MAX_CP) ||
    isBreakthroughSac ||
    candIsForcedMate;
  if (!inWindow) return false;

  const evalLoss = evalBefore - cand.botCp;
  if (candIsForcedMate) return true;
  if (evalLoss <= BRILLIANT_MAX_CP_LOSS) return true;
  if (
    cand.materialSacrificed >= 2 &&
    cand.botCp >= BRILLIANT_KEEP_EVAL_CP &&
    evalLoss <= BRILLIANT_ALT_MAX_CP_LOSS
  ) {
    return true;
  }
  // Crushing piece sacrifice / counter-sacrifice that maintains a winning >= +2.80 attack
  if (
    cand.materialSacrificed >= 2 &&
    cand.botCp >= 280 &&
    evalLoss <= 110
  ) {
    return true;
  }
  return false;
}

function classifyCandidate(
  cand: CandidateAnalysis,
  bestBotCp: number,
  cal: EloCalibration,
  bestNonSacCp?: number,
): { tag: CandidateAnalysis['tag']; selectionBonus: number } {
  const cpLoss = bestBotCp - cand.botCp;
  const bestIsForcedMate = bestBotCp >= 9000;
  const candIsForcedMate = cand.botCp >= 9000 || (cand.botMate !== null && cand.botMate > 0);

  if (cand.allowsImmediateMate) {
    return { tag: 'solid', selectionBonus: -800 };
  }

  if (bestIsForcedMate && !candIsForcedMate) {
    return { tag: 'solid', selectionBonus: 0 };
  }

  // Strict Brilliant (!!)
  if (isStrictBrilliant(cand, bestBotCp, bestNonSacCp)) {
    const extraKing =
      (cand.isKingHotSquare ? 45 : 0) +
      (cand.isCheck ? 35 : 0) +
      (cand.isCounterSacrifice ? 25 : 0) +
      Math.min(60, cand.materialSacrificed * 15);
    return { tag: 'brilliant', selectionBonus: 550 + extraKing };
  }

  // Speculative Trap (?!): MUST pass Tactical Purpose Gate & No Pure Blunder Gate
  const isSpeculativeSac = cand.isMaterialSacrifice || cand.isPawnGambit;
  const createsChaos =
    cand.isKingHotSquare ||
    cand.kingDist <= 2 ||
    cand.isCheck ||
    cand.attacksEnemyMajor ||
    cand.forcesSharpReply ||
    cand.strongKingAttack ||
    cand.isPawnGambit;

  if (
    isSpeculativeSac &&
    cand.hasTacticalPurpose &&
    cpLoss <= Math.min(cal.maxTrapCpLoss, TRAP_HARD_MAX_CP_LOSS) &&
    cand.botCp >= TRAP_MIN_EVAL_CP &&
    createsChaos
  ) {
    const extraSharp = (cand.isKingHotSquare ? 35 : 0) + (cand.isCheck ? 25 : 0);
    return { tag: 'trap', selectionBonus: Math.max(200, cal.sacrificeBonusCp + extraSharp) };
  }

  if (cand.isCheck || (cand.strongKingAttack && cpLoss <= 85)) {
    return { tag: 'tactical', selectionBonus: 45 };
  }

  return { tag: 'solid', selectionBonus: 0 };
}

function lineScoreForColor(line: MultiPvLine, color: 'w' | 'b'): number {
  const sign = color === 'w' ? 1 : -1;
  if (line.mate !== null) {
    return (line.mate > 0 ? 10000 : -10000) * sign;
  }
  return (line.cp ?? 0) * sign;
}

/**
 * True "Tricky Move" (Narrow-Refutation Trap) Scorer:
 * Picks top 3 promising tactical/sacrificial candidates within [-40, -240] cp of best
 * that pass the Purpose Gate & No Pure Blunder Gate, runs MultiPV=2 depth=7 from the
 * opponent's turn, and awards a huge Tricky Bonus if refutationGap >= 180 cp AND
 * opponent's 2nd-best move gives the bot >= +120 cp.
 */
async function evaluateTrickyCandidates(
  fen: string,
  pool: CandidateAnalysis[],
  best: CandidateAnalysis,
  botColor: 'w' | 'b',
  engine: BotEngineAdapter,
): Promise<CandidateAnalysis[]> {
  if (best.botMate !== null && best.botMate > 0 && best.botMate <= 3) return [];

  const enemyColor: 'w' | 'b' = botColor === 'w' ? 'b' : 'w';
  const eligible = pool.filter((c) => {
    if (c.uci === best.uci) return false;
    if (c.allowsImmediateMate) return false;
    if (!c.hasTacticalPurpose) return false;
    if (c.isQueenTrade) return false;
    const cpLoss = best.botCp - c.botCp;
    return (
      cpLoss >= TRICKY_MIN_LOSS_CP &&
      cpLoss <= TRICKY_MAX_LOSS_CP &&
      c.botCp >= TRAP_MIN_EVAL_CP
    );
  });

  if (eligible.length === 0) return [];

  const ranked = [...eligible].sort((a, b) => {
    const score = (c: CandidateAnalysis) => {
      const loss = best.botCp - c.botCp;
      return (
        (c.isMaterialSacrifice ? 320 : c.isPawnGambit ? 200 : 0) +
        (c.isCheck ? 130 : 0) +
        (c.attacksEnemyMajor ? 115 : 0) +
        (c.kingDist <= 1 ? 105 : c.isKingHotSquare ? 75 : 0) +
        c.tensionScore * 0.6 -
        loss * 0.45
      );
    };
    return score(b) - score(a);
  });

  const toProbe = ranked.slice(0, TRICKY_PROBE_LIMIT);
  const trickyWinners: CandidateAnalysis[] = [];

  for (const cand of toProbe) {
    const copy = new Chess(fen);
    try {
      const applied = copy.move({
        from: cand.uci.slice(0, 2),
        to: cand.uci.slice(2, 4),
        promotion: (cand.uci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? 'q',
      });
      if (!applied || copy.isGameOver()) continue;
    } catch {
      continue;
    }

    const oppLines = await engine.analyzeMultiPV(copy.fen(), TRICKY_PROBE_DEPTH, 2);
    if (oppLines.length < 2) continue;

    const oppScores = oppLines
      .map((l) => lineScoreForColor(l, enemyColor))
      .sort((a, b) => b - a);

    const oppPV1Cp = oppScores[0];
    const oppPV2Cp = oppScores[1];
    const refutationGap = oppPV1Cp - oppPV2Cp;
    const opp2BotCp = -oppPV2Cp;

    cand.refutationGapCp = Math.round(refutationGap);
    cand.opp2BotCp = Math.round(opp2BotCp);

    if (refutationGap >= TRICKY_GAP_THRESHOLD_CP && opp2BotCp >= TRICKY_OPP2_BOT_MIN_CP) {
      cand.isTrickyTrap = true;
      cand.tag = 'trap';
      cand.selectionBonus = 520 + Math.min(350, Math.round(refutationGap * 0.4));
      trickyWinners.push(cand);
    } else if (cand.tag === 'trap' && !cand.gambitName && refutationGap < 60) {
      // Easily refuted by multiple opponent replies — downgrade so we don't play a fake trap
      cand.tag = cand.isCheck ? 'tactical' : 'solid';
      cand.selectionBonus = cand.isCheck ? 45 : 0;
    }
  }

  trickyWinners.sort((a, b) => {
    const gapA = Math.min(1200, a.refutationGapCp ?? 0);
    const gapB = Math.min(1200, b.refutationGapCp ?? 0);
    return b.botCp + b.selectionBonus + gapB * 0.35 - (a.botCp + a.selectionBonus + gapA * 0.35);
  });

  return trickyWinners;
}

function buildFallbackCandidates(fen: string, botColor: 'w' | 'b', cal: EloCalibration): CandidateAnalysis[] {
  const chess = new Chess(fen);
  const flairCtx = buildFlairContext(chess, botColor);
  const moves = chess.moves({ verbose: true });
  const out: CandidateAnalysis[] = [];

  for (const m of moves) {
    const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
    const copy = new Chess(fen);
    copy.move(m);

    let score = 0;
    for (const row of copy.board()) {
      for (const sq of row) {
        if (!sq) continue;
        const v = PIECE_VALUES[sq.type];
        score += sq.color === botColor ? v : -v;
      }
    }
    if (copy.isCheckmate()) score = 9800;
    else if (copy.inCheck()) score += 50;

    const flair = inspectMoveFlair(fen, uci, flairCtx);
    if (!flair) continue;
    const cpWhite = botColor === 'w' ? score : -score;
    const mateWhite = copy.isCheckmate() ? (botColor === 'w' ? 1 : -1) : null;
    const botMate = getBotMate(mateWhite, botColor);

    out.push({
      ...flair,
      uci,
      san: m.san,
      botCp: score,
      botMate,
      cpWhite,
      mateWhite,
      depth: 1,
      pv: [uci],
      allowsMateIn1: false,
      allowsImmediateMate: false,
      tag: 'solid',
      selectionBonus: 0,
    });
  }

  out.sort((a, b) => b.botCp - a.botCp);
  const bestCp = out[0]?.botCp ?? 0;
  for (const c of out) {
    const cls = classifyCandidate(c, bestCp, cal);
    c.tag = cls.tag;
    c.selectionBonus = cls.selectionBonus;
  }
  return out.slice(0, SHOWMAN_MULTIPV);
}

/**
 * Picks a flashy, non-simplifying attacking move when comfortably ahead (+2.50 to +6.50)
 * to keep the position inside the Brilliant-eligible zone and bring ChessRank Elo down to ~1000–1300.
 */
function pickWinningRubberBandCandidate(
  pool: CandidateAnalysis[],
  best: CandidateAnalysis,
  elo: number,
  deterministic: boolean,
  shallowTopSet?: Set<string>,
): CandidateAnalysis | null {
  if (elo > 1750) return null;
  if (best.botCp < RUBBER_BAND_MIN_CP) return null;
  // Never rubber-band away a forced mate in 3 or faster
  if (best.botMate !== null && best.botMate > 0 && best.botMate <= 3) return null;

  const isRunawayWin = best.botCp > RUBBER_BAND_MAX_CP;
  if (isRunawayWin && elo > 1350) return null;

  const minDrop = isRunawayWin ? 120 : 100;
  const maxDrop = isRunawayWin ? 270 : 230;
  const floorCp = isRunawayWin ? 350 : RUBBER_BAND_FLOOR_CP;

  const isValidRubberBand = (c: CandidateAnalysis): boolean =>
    !c.allowsImmediateMate &&
    c.botCp >= floorCp &&
    !(c.isDirectSacrifice && !c.hasTacticalPurpose);

  const eligible = pool.slice(1).filter((c) => {
    if (!isValidRubberBand(c)) return false;
    const loss = best.botCp - c.botCp;
    return loss >= minDrop && loss <= maxDrop;
  });

  const secondary =
    eligible.length > 0
      ? eligible
      : pool.slice(1).filter((c) => {
          if (!isValidRubberBand(c)) return false;
          const loss = best.botCp - c.botCp;
          return loss >= 65 && loss <= maxDrop && !c.isQueenTrade;
        });

  if (secondary.length === 0) return null;

  // Prefer natural depth-2 surface-idea moves + flashy non-simplifying attacking moves
  const ranked = [...secondary].sort((a, b) => {
    const shallowA = shallowTopSet?.has(a.uci) ? 95 : 0;
    const shallowB = shallowTopSet?.has(b.uci) ? 95 : 0;
    const scoreA = shallowA + a.tensionScore + (a.isCheck ? 35 : 0) + (a.isKingHotSquare ? 30 : 0);
    const scoreB = shallowB + b.tensionScore + (b.isCheck ? 35 : 0) + (b.isKingHotSquare ? 30 : 0);
    return scoreB - scoreA;
  });

  if (deterministic) return ranked[0];
  const topSlice = ranked.slice(0, Math.min(3, ranked.length));
  const weights = topSlice.map((c, idx) => Math.max(1, 3 - idx + Math.max(0, c.tensionScore / 60)));
  const total = weights.reduce((acc, w) => acc + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < topSlice.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return topSlice[i];
  }
  return topSlice[0];
}

/**
 * Selects a natural human move from MultiPV candidates when no `!!` / trap is picked:
 * - At elo <= 1500, strongly prefers candidates in `depth 2` top 5 (obvious human surface idea!)
 * - 600–850 Elo: 120–270 cp below best
 * - ~1000 Elo (851–1150): 80–220 cp below best
 * - 1200–1500 Elo: 50–150 cp below best
 * Strictly rejects mate-in-2 blunders, empty non-purposeful piece giveaways, and drops below -2.20 pawns.
 */
function pickHumanEloCandidate(
  pool: CandidateAnalysis[],
  best: CandidateAnalysis,
  cal: EloCalibration,
  maxBrilliant: boolean,
  shallowTopSet?: Set<string>,
): CandidateAnalysis {
  if (pool.length <= 1 || cal.maxCpLoss <= 0) return best;

  // Never throw away forced mate-in-2 at >= 900 Elo, or mate-in-1 at any Elo
  if (best.botMate !== null && best.botMate > 0) {
    if (best.botMate === 1 || (cal.elo >= 900 && best.botMate <= 2)) return best;
  }

  // Strictly reject mate-in-2 blunders, empty piece giveaways, and drops below -220 cp
  const floorCp = best.botCp >= HUMAN_SAFE_FLOOR_CP ? HUMAN_SAFE_FLOOR_CP : best.botCp - 120;
  const safeNonTop = pool
    .slice(1, 10) // PV#2 .. PV#10
    .filter(
      (c) =>
        !c.allowsImmediateMate &&
        c.botCp >= floorCp &&
        !(c.isDirectSacrifice && !c.hasTacticalPurpose),
    );

  if (safeNonTop.length === 0) return best;

  let minLoss = cal.minInaccuracyCp;
  let maxLoss = cal.maxCpLoss;
  let nonTopChance = cal.preferNonTopChance;

  if (cal.elo <= 850) {
    minLoss = 130;
    maxLoss = 280;
    nonTopChance = 0.86;
  } else if (cal.elo <= 1150) {
    minLoss = 105;
    maxLoss = 255;
    nonTopChance = 0.84;
  } else if (cal.elo <= 1500) {
    minLoss = 60;
    maxLoss = 175;
    nonTopChance = 0.66;
  }

  // Even when choosing near-top, avoid boring queen/piece trades if Brilliant Farming is ON
  if (Math.random() >= nonTopChance) {
    if (maxBrilliant && (best.isQueenTrade || best.isSimplifyingTrade)) {
      const tenseAlt = safeNonTop.find(
        (c) => !c.isQueenTrade && !c.isSimplifyingTrade && best.botCp - c.botCp <= Math.max(70, minLoss),
      );
      if (tenseAlt) return tenseAlt;
    }
    return best;
  }

  const weightMove = (c: CandidateAnalysis, targetLoss: number): number => {
    const loss = best.botCp - c.botCp;
    const distScore = Math.max(0.25, 1.4 - Math.abs(loss - targetLoss) / Math.max(60, maxLoss));
    const tensionWeight = maxBrilliant
      ? Math.max(0.15, 1 + c.tensionScore / 150)
      : Math.max(0.4, 1 + c.tensionScore / 260);
    const shallowBoost = shallowTopSet?.has(c.uci) ? 2.4 : 1.0;
    return distScore * tensionWeight * shallowBoost;
  };

  const sampleWeighted = (list: CandidateAnalysis[], targetLoss: number): CandidateAnalysis => {
    const weights = list.map((c) => weightMove(c, targetLoss));
    const total = weights.reduce((acc, w) => acc + w, 0);
    let r = Math.random() * total;
    for (let i = 0; i < list.length; i += 1) {
      r -= weights[i];
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  };

  const targetLoss = (minLoss + maxLoss) / 2;

  // 1. Prefer candidates strictly inside [minLoss, maxLoss]
  const inBand = safeNonTop.filter((c) => {
    const loss = best.botCp - c.botCp;
    return loss >= minLoss && loss <= maxLoss;
  });

  if (inBand.length > 0) {
    // Prefer moves that ALSO appear in depth-2 top 5 (natural human surface idea)
    const shallowInBand =
      shallowTopSet && shallowTopSet.size > 0
        ? inBand.filter((c) => shallowTopSet.has(c.uci))
        : [];
    const basePool = shallowInBand.length > 0 ? shallowInBand : inBand;
    const nonQueenTrade = maxBrilliant ? basePool.filter((c) => !c.isQueenTrade) : basePool;
    return sampleWeighted(nonQueenTrade.length > 0 ? nonQueenTrade : basePool, targetLoss);
  }

  // 2. If no move landed inside [minLoss, maxLoss], check depth-2 top-5 moves within [45, maxLoss + 20]
  if (shallowTopSet && shallowTopSet.size > 0) {
    const shallowNear = safeNonTop.filter((c) => {
      const loss = best.botCp - c.botCp;
      return shallowTopSet.has(c.uci) && loss >= 45 && loss <= maxLoss + 20;
    });
    if (shallowNear.length > 0) {
      return sampleWeighted(shallowNear, targetLoss);
    }
  }

  // 3. Fallback for quiet/endgame positions where PV#2..PV#10 are all tighter than minLoss:
  //    Pick the deepest safe inaccuracy (preferring depth-2 top-5 moves) within maxLoss
  const withinMax = safeNonTop.filter((c) => best.botCp - c.botCp <= maxLoss);
  if (withinMax.length > 0) {
    const sorted = [...withinMax].sort((a, b) => {
      const aLoss = best.botCp - a.botCp;
      const bLoss = best.botCp - b.botCp;
      const aShallow = shallowTopSet?.has(a.uci) ? 55 : 0;
      const bShallow = shallowTopSet?.has(b.uci) ? 55 : 0;
      const aScore = aLoss + aShallow + (maxBrilliant ? a.tensionScore * 0.25 : 0);
      const bScore = bLoss + bShallow + (maxBrilliant ? b.tensionScore * 0.25 : 0);
      return bScore - aScore;
    });
    const topChoices = sorted.slice(0, Math.min(2, sorted.length));
    return sampleWeighted(topChoices, maxLoss);
  }

  return best;
}

function buildShowmanComment(
  chosen: CandidateAnalysis,
  elo: number,
  cpDiff: number,
  rubberBanded = false,
): string {
  const diffStr =
    cpDiff === 0 ? 'SF #1 ile eşit' : `${formatCpAsPawns(cpDiff)} fark`;
  if (chosen.tag === 'brilliant') {
    const kindLabel = chosen.isCounterSacrifice ? 'karşı feda' : 'direkt feda';
    const prefix = chosen.gambitName ? `${chosen.gambitName} • ` : '';
    return `💎 ${chosen.san}!! Parlak Feda (${prefix}${kindLabel} • ${diffStr})`;
  }
  if (chosen.tag === 'trap' && chosen.isTrickyTrap && chosen.refutationGapCp !== undefined) {
    const gapLabel =
      chosen.refutationGapCp >= 5000
        ? 'Mat Tuzağı'
        : `+${(chosen.refutationGapCp / 100).toFixed(2)} tek savunma`;
    return `🐍 ${chosen.san}?! Zehirli Tuzak (${gapLabel} • ${diffStr})`;
  }
  if (chosen.gambitName) {
    return `🔥 ${chosen.san}?! ${chosen.gambitName} (${diffStr})`;
  }
  if (chosen.tag === 'trap') {
    return `🎭 ${chosen.san}?! Feda Tuzağı (${diffStr} • keskin oyun)`;
  }
  if (rubberBanded) {
    return `🎯 ${chosen.san} — Feda Avı / Gerilim (${elo} Elo • ${diffStr})`;
  }
  if (chosen.tag === 'tactical') {
    return `⚡ ${chosen.san} — Taktik baskı (${elo} Elo • ${diffStr})`;
  }
  return `♟️ ${chosen.san} (${elo} Elo • ${diffStr})`;
}

function uciToSan(fen: string, uci: string): string {
  const c = new Chess(fen);
  try {
    const m = c.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: (uci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? 'q',
    });
    return m?.san ?? uci;
  } catch {
    return uci;
  }
}

export async function chooseSacrificeBotMove(
  fen: string,
  options: BotMoveOptions,
): Promise<BotMoveDecision | null> {
  const chess = new Chess(fen);
  const legalMoves = chess.moves({ verbose: true });
  if (legalMoves.length === 0) return null;

  const botColor = chess.turn();
  const sideKey: 'white' | 'black' = botColor === 'w' ? 'white' : 'black';
  const engine: BotEngineAdapter = options.engine ?? stockfishEngine;
  const cal = calibrateBotElo(options.targetElo);
  const deterministic = Boolean(options.deterministic);
  const maxBrilliant = options.maxBrilliant ?? true;
  const lockInEnabled = options.autoRecovery && (options.allowLockInForTurn ?? true);
  const flairCtx = buildFlairContext(chess, botColor);

  const baseLockIn: LockInStateBySide = options.lockInBySide
    ? { ...options.lockInBySide }
    : {
        white: sideKey === 'white' ? (options.currentMode ?? 'SHOWMAN') : 'SHOWMAN',
        black: sideKey === 'black' ? (options.currentMode ?? 'SHOWMAN') : 'SHOWMAN',
      };

  const activeMode: BotMode = lockInEnabled ? baseLockIn[sideKey] : 'SHOWMAN';

  const makeDecision = (
    uci: string,
    modeUsed: BotMode,
    nextMode: BotMode,
    cpWhite: number | null,
    mateWhite: number | null,
    depth: number,
    pv: string[],
    styleTag: BotMoveDecision['styleTag'],
    sacrificeKind: SacrificeKind,
    arrowBrush: SacrificeArrowBrush,
    cpDiffFromBest: number,
    comment: string,
    isSacrifice: boolean,
    objectiveBest: ObjectiveBestMove,
    trickyRefutationGapCp?: number,
  ): BotMoveDecision | null => {
    const apply = new Chess(fen);
    try {
      const m = apply.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: (uci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? 'q',
      });
      if (!m) return null;
      const finalUci = `${m.from}${m.to}${m.promotion ?? ''}`;
      const nextLockInBySide: LockInStateBySide = {
        ...baseLockIn,
        [sideKey]: lockInEnabled ? nextMode : baseLockIn[sideKey],
      };

      return {
        uci: finalUci,
        san: m.san,
        fenAfter: apply.fen(),
        sideMoved: sideKey,
        modeUsed,
        nextMode,
        nextLockInBySide,
        evalWhiteCp: cpWhite,
        evalMate: mateWhite,
        botPerspectiveCp: scoreToBotPerspectiveCp(cpWhite, mateWhite, botColor),
        styleTag,
        sacrificeKind,
        arrowBrush,
        cpDiffFromBest,
        comment,
        isSacrifice,
        trickyRefutationGapCp,
        calibration: cal,
        engineEval: {
          depth: objectiveBest.depth || depth,
          cp: objectiveBest.cpWhite,
          mate: objectiveBest.mateWhite,
          bestMove: objectiveBest.uci,
          pv: objectiveBest.pv.length > 0 ? objectiveBest.pv : pv.length > 0 ? pv : [objectiveBest.uci],
        },
        objectiveBest,
      };
    } catch {
      return null;
    }
  };

  const buildCandidateFromEval = (
    moveUci: string,
    cpWhite: number | null,
    mateWhite: number | null,
    depth: number,
    pv: string[],
    gambitName?: string,
  ): CandidateAnalysis | null => {
    const flair = inspectMoveFlair(fen, moveUci, flairCtx);
    if (!flair) return null;
    const botCp = scoreToBotPerspectiveCp(cpWhite, mateWhite, botColor);
    const botMate = getBotMate(mateWhite, botColor);
    const allowsMateIn1 = botMate !== null && botMate === -1;
    const allowsImmediateMate = botMate !== null && botMate < 0 && Math.abs(botMate) <= 2;

    return {
      ...flair,
      uci: moveUci,
      san: flair.move.san,
      botCp,
      botMate,
      cpWhite,
      mateWhite,
      depth,
      pv: pv.length > 0 ? pv : [moveUci],
      allowsMateIn1,
      allowsImmediateMate,
      tag: 'solid',
      selectionBonus: 0,
      gambitName,
    };
  };

  const scanLegalSacrifices = (
    exclude: Set<string>,
    limit: number,
  ): Array<{ uci: string; flair: MoveFlairInfo }> => {
    const sacCandidates: Array<{ uci: string; flair: MoveFlairInfo }> = [];
    for (const m of legalMoves) {
      const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
      if (exclude.has(uci)) continue;
      const flair = inspectMoveFlair(fen, uci, flairCtx);
      if (!flair) continue;
      // Only consider purposeful sacrifices (Purpose Gate)
      if ((flair.isDirectSacrifice || flair.isCounterSacrifice) && flair.hasTacticalPurpose) {
        sacCandidates.push({ uci, flair });
      }
    }
    // Priority: 1) Deflection checks by N/B/R/Q onto defended squares,
    //           2) Counter-sacrifices with threat elsewhere,
    //           3) Captures onto defended king-zone squares,
    //           4) Other purposeful sacrifices by tacticalPriority
    sacCandidates.sort(
      (a, b) =>
        b.flair.sacTier - a.flair.sacTier ||
        b.flair.tacticalPriority - a.flair.tacticalPriority,
    );
    return sacCandidates.slice(0, limit);
  };

  try {
    // Practical clutch Lock-In search (depth 11) — STILL overrides with qualified `!!` if one exists!
    const runLockInSearch = async (justTriggered: boolean): Promise<BotMoveDecision | null> => {
      await engine.setStrength(null);
      const ev = await engine.evaluate(fen, LOCK_IN_DEPTH);
      if (!ev?.bestMove) {
        const fallback = buildFallbackCandidates(fen, botColor, cal)[0];
        if (!fallback) return null;
        const objBest: ObjectiveBestMove = {
          uci: fallback.uci,
          san: fallback.san,
          cpWhite: fallback.cpWhite,
          mateWhite: fallback.mateWhite,
          depth: 1,
          pv: [fallback.uci],
        };
        return makeDecision(
          fallback.uci,
          'LOCK_IN',
          'LOCK_IN',
          fallback.cpWhite,
          fallback.mateWhite,
          1,
          [fallback.uci],
          'Kilitleme (Lock-In)',
          'lock_in',
          'lockin',
          0,
          '🔥 Lock-In devrede (yerel yedek).',
          false,
          objBest,
        );
      }

      const botCp = scoreToBotPerspectiveCp(ev.cp, ev.mate, botColor);
      const botMate = getBotMate(ev.mate, botColor);
      const facingMate = botMate !== null && botMate < 0;
      const transition = evaluateLockInTransition('LOCK_IN', botCp, lockInEnabled, facingMate);

      const objBest: ObjectiveBestMove = {
        uci: ev.bestMove,
        san: uciToSan(fen, ev.bestMove),
        cpWhite: ev.cp,
        mateWhite: ev.mate,
        depth: ev.depth,
        pv: ev.pv.length > 0 ? ev.pv : [ev.bestMove],
      };

      // Priority #1 EVEN IN LOCK_IN: check if best move or any legal sacrifice is a qualified `!!`
      const lockCandidates: CandidateAnalysis[] = [];
      const bestCand = buildCandidateFromEval(ev.bestMove, ev.cp, ev.mate, ev.depth, ev.pv);
      if (bestCand) lockCandidates.push(bestCand);

      if (botCp >= BRILLIANT_WINDOW_MIN_CP || (botMate !== null && botMate > 0)) {
        const extraSacs = scanLegalSacrifices(new Set([ev.bestMove]), BRILLIANT_PROBE_LIMIT);
        if (extraSacs.length > 0) {
          const evals: CandidateMoveEval[] = await engine.evaluateCandidateMoves(
            fen,
            extraSacs.map((s) => s.uci),
            BRILLIANT_PROBE_DEPTH,
          );
          for (const item of evals) {
            const c = buildCandidateFromEval(item.move, item.scoreCp, item.mate, item.depth, item.pv);
            if (c) lockCandidates.push(c);
          }
        }
      }

      const lockBrilliants = lockCandidates.filter((c) => isStrictBrilliant(c, botCp));
      if (lockBrilliants.length > 0) {
        lockBrilliants.sort((a, b) => {
          const clsA = classifyCandidate(a, botCp, cal);
          const clsB = classifyCandidate(b, botCp, cal);
          return b.botCp + clsB.selectionBonus - (a.botCp + clsA.selectionBonus);
        });
        const br = lockBrilliants[0];
        br.tag = 'brilliant';
        const cpDiff = Math.round(br.botCp - botCp);
        return makeDecision(
          br.uci,
          'LOCK_IN',
          transition.nextMode,
          br.cpWhite,
          br.mateWhite,
          br.depth,
          br.pv,
          'Feda !!',
          'brilliant',
          'cyan',
          cpDiff,
          buildShowmanComment(br, cal.elo, cpDiff),
          true,
          objBest,
        );
      }

      const evalStr =
        botMate !== null
          ? `${botMate > 0 ? '+' : '-'}M${Math.abs(botMate)}`
          : formatCpAsPawns(botCp);
      const comment =
        transition.nextMode === 'SHOWMAN'
          ? `✅ +1.00 üzerine toparlandı (${evalStr}) — ${cal.elo} Elo Showman moduna dönülüyor.`
          : justTriggered
            ? `🔥 Lock-In tetiklendi (${evalStr} ≤ -2.80) — d${LOCK_IN_DEPTH} tam güç.`
            : `🔥 Lock-In aktif (${evalStr}) — +1.00'a kadar d${LOCK_IN_DEPTH} tam güç.`;

      return makeDecision(
        ev.bestMove,
        'LOCK_IN',
        transition.nextMode,
        ev.cp,
        ev.mate,
        ev.depth,
        ev.pv,
        'Kilitleme (Lock-In)',
        'lock_in',
        'lockin',
        0,
        comment,
        false,
        objBest,
      );
    };

    if (activeMode === 'LOCK_IN') {
      return await runLockInSearch(false);
    }

    // SHOWMAN mode: run MultiPV = 10 (depth 8) at full strength for accurate evals & sacrifice deltas
    await engine.setStrength(null);
    const lines: MultiPvLine[] = await engine.analyzeMultiPV(
      fen,
      SHOWMAN_DEPTH,
      SHOWMAN_MULTIPV,
    );

    const candidates: CandidateAnalysis[] = [];
    const seenIndex = new Map<string, number>();

    const upsertCandidate = (
      moveUci: string,
      cpWhite: number | null,
      mateWhite: number | null,
      depth: number,
      pv: string[],
      gambitName?: string,
    ) => {
      if (!moveUci) return;
      const existingIdx = seenIndex.get(moveUci);
      if (existingIdx !== undefined) {
        const existing = candidates[existingIdx];
        if (depth >= existing.depth) {
          const updated = buildCandidateFromEval(
            moveUci,
            cpWhite,
            mateWhite,
            depth,
            pv,
            gambitName ?? existing.gambitName,
          );
          if (updated) candidates[existingIdx] = updated;
        } else if (gambitName && !existing.gambitName) {
          existing.gambitName = gambitName;
        }
        return;
      }
      const cand = buildCandidateFromEval(moveUci, cpWhite, mateWhite, depth, pv, gambitName);
      if (!cand) return;
      seenIndex.set(moveUci, candidates.length);
      candidates.push(cand);
    };

    for (const line of lines) {
      upsertCandidate(line.move, line.cp, line.mate, line.depth, line.pv);
    }

    // Check Sharp Gambit Opening Book for plies 1–10
    const ply = estimatePlyFromFen(fen);
    const bookEntry = ply <= 10 ? GAMBIT_BOOK.get(fenPositionKey(fen)) : undefined;
    const bookIsLegal =
      bookEntry !== undefined &&
      legalMoves.some((m) => `${m.from}${m.to}${m.promotion ?? ''}` === bookEntry.uci);

    // Pre-filter top 8 purposeful tactical sacrifices (deflection checks, counter-sacs, king-zone captures)
    const extraProbeUcis: string[] = [];
    const probeSet = new Set<string>();
    const gambitLookup = new Map<string, string>();

    if (bookIsLegal && bookEntry) {
      gambitLookup.set(bookEntry.uci, bookEntry.name);
      if (!seenIndex.has(bookEntry.uci)) {
        extraProbeUcis.push(bookEntry.uci);
        probeSet.add(bookEntry.uci);
      } else {
        const existing = candidates[seenIndex.get(bookEntry.uci)!];
        if (existing) existing.gambitName = bookEntry.name;
      }
    }

    // Fast path: if MultiPV=10 already found a top-tier `!!` (<= 20 cp loss), skip extra probes
    const preBestCp = candidates.reduce((mx, c) => Math.max(mx, c.botCp), -Infinity);
    const preNonSacCands = candidates.filter((c) => !c.isMaterialSacrifice);
    const preBestNonSacCp =
      preNonSacCands.length > 0
        ? preNonSacCands.reduce((mx, c) => Math.max(mx, c.botCp), -Infinity)
        : undefined;
    const alreadyHasTopBrilliant =
      candidates.length > 0 &&
      candidates.some(
        (c) => isStrictBrilliant(c, preBestCp, preBestNonSacCp) && preBestCp - c.botCp <= 20,
      );

    if (!alreadyHasTopBrilliant && candidates.length > 0) {
      // Also deepen borderline sacrifices already inside MultiPV=10 up to depth 9
      const borderlineInPv = candidates
        .filter(
          (c) =>
            c.isMaterialSacrifice &&
            c.hasTacticalPurpose &&
            !c.allowsImmediateMate &&
            preBestCp - c.botCp > 20 &&
            preBestCp - c.botCp <= 320,
        )
        .sort((a, b) => b.sacTier - a.sacTier || b.tacticalPriority - a.tacticalPriority)
        .slice(0, 2);

      // Re-evaluate the depth-8 best move at depth 9 alongside borderline sacrifices so depth-8
      // horizon mirages cannot falsely overshadow a true depth-9 brilliant sacrifice!
      if (borderlineInPv.length > 0) {
        const preBestCand = candidates.reduce((bestC, c) => (c.botCp > bestC.botCp ? c : bestC));
        if (!probeSet.has(preBestCand.uci) && extraProbeUcis.length < BRILLIANT_PROBE_LIMIT) {
          extraProbeUcis.push(preBestCand.uci);
          probeSet.add(preBestCand.uci);
        }
      }

      for (const c of borderlineInPv) {
        if (!probeSet.has(c.uci) && extraProbeUcis.length < BRILLIANT_PROBE_LIMIT) {
          extraProbeUcis.push(c.uci);
          probeSet.add(c.uci);
        }
      }

      const remainingSlots = Math.max(0, BRILLIANT_PROBE_LIMIT - extraProbeUcis.length);
      if (remainingSlots > 0 && legalMoves.length > seenIndex.size) {
        const exclude = new Set<string>([...seenIndex.keys(), ...probeSet]);
        const topSacrifices = scanLegalSacrifices(exclude, remainingSlots);
        for (const item of topSacrifices) {
          extraProbeUcis.push(item.uci);
          probeSet.add(item.uci);
        }
      }
    }

    // Evaluate top 8 tactical sacrifice candidates at depth 9 so 3–4 move combinations are spotted
    if (extraProbeUcis.length > 0) {
      const probeEvals = await engine.evaluateCandidateMoves(
        fen,
        extraProbeUcis,
        BRILLIANT_PROBE_DEPTH,
      );
      for (const item of probeEvals) {
        upsertCandidate(
          item.move,
          item.scoreCp,
          item.mate,
          item.depth,
          item.pv,
          gambitLookup.get(item.move),
        );
      }
    }

    const pool = candidates.length > 0 ? candidates : buildFallbackCandidates(fen, botColor, cal);
    if (pool.length === 0) return null;

    pool.sort((a, b) => b.botCp - a.botCp);
    const best = pool[0];

    const objectiveBest: ObjectiveBestMove = {
      uci: best.uci,
      san: best.san,
      cpWhite: best.cpWhite,
      mateWhite: best.mateWhite,
      depth: best.depth,
      pv: best.pv.length > 0 ? best.pv : [best.uci],
    };

    const nonSacPool = pool.filter((c) => !c.isMaterialSacrifice);
    const bestNonSacCp = nonSacPool.length > 0 ? nonSacPool[0].botCp : undefined;

    // Classify every candidate with Purpose Gate + strict `!!` Brilliant and `?!` Trap tags
    for (const cand of pool) {
      const cls = classifyCandidate(cand, best.botCp, cal, bestNonSacCp);
      cand.tag = cls.tag;
      cand.selectionBonus = cls.selectionBonus;
    }

    // PRIORITY #1: Whenever a qualified `!!` exists, ALWAYS play it immediately!
    const brilliantPool = pool.filter((c) => c.tag === 'brilliant' && !c.allowsImmediateMate);
    if (brilliantPool.length > 0) {
      brilliantPool.sort((a, b) => b.botCp + b.selectionBonus - (a.botCp + a.selectionBonus));
      const chosen = brilliantPool[0];
      const cpDiff = Math.round(chosen.botCp - best.botCp);
      return makeDecision(
        chosen.uci,
        'SHOWMAN',
        'SHOWMAN',
        chosen.cpWhite,
        chosen.mateWhite,
        chosen.depth,
        chosen.pv,
        'Feda !!',
        'brilliant',
        'cyan',
        cpDiff,
        buildShowmanComment(chosen, cal.elo, cpDiff),
        true,
        objectiveBest,
      );
    }

    // Per-color Lock-In trigger check (ONLY for this side, ONLY when lockInEnabled is ON)
    const bestFacingMate = best.botMate !== null && best.botMate < 0;
    const checkLock = evaluateLockInTransition('SHOWMAN', best.botCp, lockInEnabled, bestFacingMate);
    if (checkLock.nextMode === 'LOCK_IN') {
      return await runLockInSearch(true);
    }

    let chosen: CandidateAnalysis | null = null;
    let rubberBanded = false;

    // Step 2: Sharp Gambit Opening Book (plies 1–10) when Brilliant Farming is ON (or safe gambit)
    if (bookIsLegal && bookEntry && (maxBrilliant || cal.elo <= 1600)) {
      const bookCand = pool.find((c) => c.uci === bookEntry.uci && !c.allowsImmediateMate);
      if (bookCand && best.botCp - bookCand.botCp <= 240 && bookCand.botCp >= TRAP_MIN_EVAL_CP) {
        bookCand.gambitName = bookEntry.name;
        if (bookCand.tag !== 'brilliant') {
          bookCand.tag = 'trap';
        }
        chosen = bookCand;
      }
    }

    // Step 3: True "Tricky Move" (Narrow-Refutation Trap) Scorer — probes top 3 tactical/sacrificial moves
    if (!chosen && maxBrilliant) {
      const trickyWinners = await evaluateTrickyCandidates(fen, pool, best, botColor, engine);
      if (trickyWinners.length > 0) {
        chosen = trickyWinners[0];
      }
    }

    // Pre-fetch depth-2 top-5 shallow-horizon ideas (~5ms) when choosing normal/rubber-band moves at <= 1500 Elo
    let shallowTopSet: Set<string> | undefined;
    if (!chosen && !deterministic && cal.elo <= 1500) {
      const shallowLines = await engine.analyzeMultiPV(
        fen,
        SHALLOW_MISTAKE_DEPTH,
        SHALLOW_MISTAKE_MULTIPV,
      );
      shallowTopSet = new Set(shallowLines.map((l) => l.move));
    }

    // Step 4: Winning Rubber-Band (+2.50 to +6.50) when Brilliant Farming is ON
    if (!chosen && maxBrilliant && !deterministic) {
      const rb = pickWinningRubberBandCandidate(pool, best, cal.elo, false, shallowTopSet);
      if (rb) {
        chosen = rb;
        rubberBanded = true;
      }
    }

    // Step 5: Tight Sharp Sacrifice Trap (?!) passing Purpose Gate & No Pure Blunder Gate
    if (!chosen && maxBrilliant) {
      const trapPool = pool.filter(
        (c) =>
          c.tag === 'trap' &&
          c.hasTacticalPurpose &&
          !c.allowsImmediateMate &&
          c.botCp >= -160 &&
          best.botCp - c.botCp <= Math.min(cal.maxTrapCpLoss, 120),
      );
      if (trapPool.length > 0) {
        trapPool.sort(
          (a, b) =>
            b.botCp + b.selectionBonus + b.tensionScore * 0.4 - (a.botCp + a.selectionBonus + a.tensionScore * 0.4),
        );
        chosen = trapPool[0];
      }
    }

    // Step 6: Natural Shallow-Horizon Human Mistakes + Tactical Position-Shaping
    if (!chosen) {
      if (!deterministic) {
        chosen = pickHumanEloCandidate(pool, best, cal, maxBrilliant, shallowTopSet);
      } else {
        // Deterministic analysis mode: prefer active high-tension attacking moves within 45 cp, else SF#1
        const tenseBest = maxBrilliant
          ? [...pool]
              .filter(
                (c) =>
                  !c.allowsImmediateMate &&
                  !(c.isDirectSacrifice && !c.hasTacticalPurpose) &&
                  best.botCp - c.botCp <= 45,
              )
              .sort((a, b) => b.tensionScore - (best.botCp - b.botCp) * 1.5 - (a.tensionScore - (best.botCp - a.botCp) * 1.5))[0]
          : null;
        chosen = tenseBest ?? best;
      }
    }

    const cpDiffFromBest = Math.round(chosen.botCp - best.botCp);

    const styleTag: BotMoveDecision['styleTag'] =
      chosen.tag === 'brilliant'
        ? 'Feda !!'
        : chosen.tag === 'trap'
          ? 'Feda Tuzağı ?!'
          : chosen.tag === 'tactical'
            ? 'Taktik Şah'
            : 'Sağlam';

    const sacrificeKind: SacrificeKind = chosen.tag;
    const arrowBrush: SacrificeArrowBrush =
      chosen.tag === 'brilliant'
        ? 'cyan'
        : chosen.tag === 'trap'
          ? 'amber'
          : chosen.tag === 'tactical'
            ? 'amber'
            : 'blue';

    const comment = buildShowmanComment(chosen, cal.elo, cpDiffFromBest, rubberBanded);

    return makeDecision(
      chosen.uci,
      'SHOWMAN',
      'SHOWMAN',
      chosen.cpWhite,
      chosen.mateWhite,
      chosen.depth,
      chosen.pv,
      styleTag,
      sacrificeKind,
      arrowBrush,
      cpDiffFromBest,
      comment,
      chosen.tag === 'brilliant' || chosen.tag === 'trap',
      objectiveBest,
      chosen.isTrickyTrap ? chosen.refutationGapCp : undefined,
    );
  } finally {
    engine.resetMultiPv?.();
  }
}
