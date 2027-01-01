import { Chess } from 'chess.js';

export type PieceCode =
  | 'P'
  | 'N'
  | 'B'
  | 'R'
  | 'Q'
  | 'K'
  | 'p'
  | 'n'
  | 'b'
  | 'r'
  | 'q'
  | 'k';

export type CellChar = '1' | PieceCode;

export interface CropBox {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
}

export interface CastlingRights {
  K: boolean;
  Q: boolean;
  k: boolean;
  q: boolean;
}

export interface FenValidationResult {
  valid: boolean;
  error: string | null;
}

export interface OcrScanResult {
  mode: 'gemini' | 'offline';
  rows: string[]; // 8 strings of 8 chars in canonical White-bottom order (row 0 = rank 8 a8..h8, row 7 = rank 1 a1..h1)
  bottomColor: 'white' | 'black';
  turn: 'w' | 'b';
  castling: CastlingRights;
  fen: string;
  uncertain: string[];
  confidences: Record<string, number>;
  cropBox: CropBox;
  validation: FenValidationResult;
  warning?: string;
}

export const EMPTY_MATRIX: string[] = Array.from({ length: 8 }, () => '11111111');

export const START_MATRIX: string[] = [
  'rnbqkbnr',
  'pppppppp',
  '11111111',
  '11111111',
  '11111111',
  '11111111',
  'PPPPPPPP',
  'RNBQKBNR',
];

const VALID_PIECE_SET = new Set<string>([
  'P', 'N', 'B', 'R', 'Q', 'K',
  'p', 'n', 'b', 'r', 'q', 'k',
]);

const FILES = 'abcdefgh';

// Built-in Cburnett-inspired SVG piece definitions (shared with BoardOcrModal palette & offline CV template generator)
export const PIECE_SVG_STRINGS: Record<PieceCode, string> = {
  P: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#fff" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  N: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#fff"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#fff"/><circle cx="9.5" cy="25.5" r=".75" fill="#0f172a"/><circle cx="15" cy="15.5" r="1.1" fill="#0f172a"/></g></svg>`,
  B: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><g fill="#fff" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><circle cx="22.5" cy="8" r="2.5"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke-linejoin="miter"/></g></svg>`,
  R: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="#fff" fill-rule="evenodd" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" stroke-linecap="butt"/><path d="M34 14l-3 3H14l-3-3"/><path d="M31 17v12.5H14V17" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/><path d="M11 14h23" fill="none" stroke-linejoin="miter"/></g></svg>`,
  Q: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="#fff" fill-rule="evenodd" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="12" r="2.5"/><circle cx="14" cy="9" r="2.5"/><circle cx="22.5" cy="8" r="2.5"/><circle cx="31" cy="9" r="2.5"/><circle cx="39" cy="12" r="2.5"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" stroke-linecap="butt"/><path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none"/></g></svg>`,
  K: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#fff" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" fill="#fff"/><path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0"/></g></svg>`,
  p: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#111827" stroke="#e2e8f0" stroke-width="1.35" stroke-linecap="round"/></svg>`,
  n: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#111827" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill="#111827" stroke="#cbd5e1" stroke-width="1.2"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" fill="#111827" stroke="#cbd5e1" stroke-width="1.2"/><circle cx="9.5" cy="25.5" r=".75" fill="#f8fafc" stroke="none"/><circle cx="15" cy="15.5" r="1.15" fill="#f8fafc" stroke="none"/></g></svg>`,
  b: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#cbd5e1" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><g fill="#111827" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><circle cx="22.5" cy="8" r="2.5"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke="#f8fafc" stroke-width="1.5" stroke-linejoin="miter"/></g></svg>`,
  r: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="#111827" fill-rule="evenodd" stroke="#cbd5e1" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12.5 32l1.5-2.5h17l1.5 2.5h-20zM12 36v-4h21v4H12z" stroke-linecap="butt"/><path d="M14 29.5v-13h17v13H14z" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M14 16.5L11 14h23l-3 2.5H14zM11 14V9h4v2h5V9h5v2h5V9h4v5H11z" stroke-linecap="butt"/><path d="M12 35.5h21M13 31.5h19M14 29.5h17M14 16.5h17M11 14h23" fill="none" stroke="#f8fafc" stroke-width="1.1" stroke-linejoin="miter" opacity=".7"/></g></svg>`,
  q: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="#111827" fill-rule="evenodd" stroke="#cbd5e1" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="12" r="2.5"/><circle cx="14" cy="9" r="2.5"/><circle cx="22.5" cy="8" r="2.5"/><circle cx="31" cy="9" r="2.5"/><circle cx="39" cy="12" r="2.5"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" stroke-linecap="butt"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" stroke-linecap="butt"/><path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none" stroke="#f8fafc" stroke-width="1.2" opacity=".8"/></g></svg>`,
  k: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><g fill="none" fill-rule="evenodd" stroke="#cbd5e1" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke="#f8fafc" stroke-width="1.7" stroke-linejoin="miter"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="#111827" stroke-linecap="butt" stroke-linejoin="miter"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" fill="#111827"/><path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0" stroke="#f8fafc" stroke-width="1.2" opacity=".8"/></g></svg>`,
};

export function coordsToSquare(row: number, col: number): string {
  return `${FILES[col]}${8 - row}`;
}

export function squareToCoords(square: string): { row: number; col: number } | null {
  if (!square || square.length !== 2) return null;
  const col = FILES.indexOf(square[0].toLowerCase());
  const rank = Number(square[1]);
  if (col < 0 || !Number.isInteger(rank) || rank < 1 || rank > 8) return null;
  return { row: 8 - rank, col };
}

export function rotateSquare180(square: string): string {
  const c = squareToCoords(square);
  if (!c) return square;
  return coordsToSquare(7 - c.row, 7 - c.col);
}

/**
 * Normalizes an arbitrary 8-row array into exactly 8 strings of length 8
 * using only "1PNBRQKpnbrqk" (expanding any digits 2..8 if accidentally returned).
 */
export function normalizeMatrixRows(rawRows: unknown): string[] {
  const input = Array.isArray(rawRows) ? rawRows : [];
  const normalized: string[] = [];

  for (let r = 0; r < 8; r++) {
    const raw = typeof input[r] === 'string' ? input[r].trim() : '';
    let expanded = '';
    for (const ch of raw) {
      if (VALID_PIECE_SET.has(ch)) {
        expanded += ch;
      } else if (ch >= '1' && ch <= '8') {
        expanded += '1'.repeat(Number(ch));
      } else if (ch === '.' || ch === '_' || ch === '-' || ch === '0' || ch === ' ') {
        expanded += '1';
      }
      if (expanded.length >= 8) break;
    }
    while (expanded.length < 8) expanded += '1';
    normalized.push(expanded.slice(0, 8));
  }

  return normalized;
}

/**
 * Programmatically converts an 8x8 matrix (8 strings of "1PNBRQKpnbrqk") to a FEN placement string.
 * Never trusts LLM empty-square digit compression.
 */
export function matrixToPlacement(rawRows: string[]): string {
  const rows = normalizeMatrixRows(rawRows);
  return rows
    .map((row) => {
      let out = '';
      let empties = 0;
      for (let c = 0; c < 8; c++) {
        const ch = row[c];
        if (VALID_PIECE_SET.has(ch)) {
          if (empties > 0) {
            out += String(empties);
            empties = 0;
          }
          out += ch;
        } else {
          empties += 1;
        }
      }
      if (empties > 0) out += String(empties);
      return out || '8';
    })
    .join('/');
}

export function placementToMatrix(placement: string): string[] | null {
  const ranks = placement.trim().split('/');
  if (ranks.length !== 8) return null;
  const rows: string[] = [];
  for (const rank of ranks) {
    let row = '';
    for (const ch of rank) {
      if (ch >= '1' && ch <= '8') {
        row += '1'.repeat(Number(ch));
      } else if (VALID_PIECE_SET.has(ch)) {
        row += ch;
      } else {
        return null;
      }
    }
    if (row.length !== 8) return null;
    rows.push(row);
  }
  return rows;
}

export function rotateMatrix180(rawRows: string[]): string[] {
  const rows = normalizeMatrixRows(rawRows);
  return [...rows]
    .reverse()
    .map((r) => r.split('').reverse().join(''));
}

export function setMatrixSquare(rows: string[], square: string, piece: CellChar): string[] {
  const coords = squareToCoords(square);
  if (!coords) return rows;
  const next = normalizeMatrixRows(rows);
  const chars = next[coords.row].split('');
  chars[coords.col] = piece;
  next[coords.row] = chars.join('');
  return next;
}

export function getMatrixSquare(rows: string[], square: string): CellChar {
  const coords = squareToCoords(square);
  if (!coords) return '1';
  const norm = normalizeMatrixRows(rows);
  return (norm[coords.row][coords.col] as CellChar) ?? '1';
}

export function inferDefaultCastling(rawRows: string[]): CastlingRights {
  const rows = normalizeMatrixRows(rawRows);
  const wKingHome = rows[7][4] === 'K';
  const bKingHome = rows[0][4] === 'k';
  return {
    K: wKingHome && rows[7][7] === 'R',
    Q: wKingHome && rows[7][0] === 'R',
    k: bKingHome && rows[0][7] === 'r',
    q: bKingHome && rows[0][0] === 'r',
  };
}

export function formatCastlingString(castling: CastlingRights): string {
  let s = '';
  if (castling.K) s += 'K';
  if (castling.Q) s += 'Q';
  if (castling.k) s += 'k';
  if (castling.q) s += 'q';
  return s || '-';
}

export function buildFenFromMatrix(
  rows: string[],
  turn: 'w' | 'b',
  castling: CastlingRights,
): string {
  const placement = matrixToPlacement(rows);
  const castlingStr = formatCastlingString(castling);
  return `${placement} ${turn} ${castlingStr} - 0 1`;
}

export function parseFullFen(
  fen: string,
): { rows: string[]; turn: 'w' | 'b'; castling: CastlingRights } | null {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 1) return null;
  const rows = placementToMatrix(parts[0]);
  if (!rows) return null;
  const turn: 'w' | 'b' = parts[1] === 'b' ? 'b' : 'w';
  const castlingField = parts[2] ?? '';
  const castling: CastlingRights =
    castlingField === ''
      ? inferDefaultCastling(rows)
      : {
          K: castlingField.includes('K'),
          Q: castlingField.includes('Q'),
          k: castlingField.includes('k'),
          q: castlingField.includes('q'),
        };
  return { rows, turn, castling };
}

/**
 * Detailed Turkish chess legality validator backed by chess.js.
 */
export function validatePositionFen(fen: string): FenValidationResult {
  const parsed = parseFullFen(fen);
  if (!parsed) {
    return { valid: false, error: 'FEN biçimi geçersiz (8 yatay x 8 kare olmalı).' };
  }

  const { rows } = parsed;
  let whiteKings = 0;
  let blackKings = 0;
  let wKingPos: { r: number; c: number } | null = null;
  let bKingPos: { r: number; c: number } | null = null;
  let pawnOnBackRank = false;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const ch = rows[r][c];
      if (ch === 'K') {
        whiteKings += 1;
        wKingPos = { r, c };
      } else if (ch === 'k') {
        blackKings += 1;
        bKingPos = { r, c };
      } else if ((ch === 'P' || ch === 'p') && (r === 0 || r === 7)) {
        pawnOnBackRank = true;
      }
    }
  }

  if (whiteKings === 0) return { valid: false, error: 'Beyaz şah eksik.' };
  if (blackKings === 0) return { valid: false, error: 'Siyah şah eksik.' };
  if (whiteKings > 1) return { valid: false, error: 'Birden fazla beyaz şah var.' };
  if (blackKings > 1) return { valid: false, error: 'Birden fazla siyah şah var.' };
  if (pawnOnBackRank) return { valid: false, error: '1. veya 8. yatayda piyon var.' };

  if (
    wKingPos &&
    bKingPos &&
    Math.abs(wKingPos.r - bKingPos.r) <= 1 &&
    Math.abs(wKingPos.c - bKingPos.c) <= 1
  ) {
    return { valid: false, error: 'Şahlar yan yana olamaz.' };
  }

  try {
    const chess = new Chess(fen);
    // Verify opponent (side NOT to move) is not currently in check
    const oppTurn = chess.turn() === 'w' ? 'b' : 'w';
    const oppFen = `${fen.trim().split(/\s+/)[0]} ${oppTurn} - - 0 1`;
    try {
      const oppChess = new Chess(oppFen);
      if (oppChess.inCheck()) {
        return {
          valid: false,
          error: 'Sırası olmayan taraf şah altında (hamle sırasını değiştirin).',
        };
      }
    } catch {
      // ignore helper error, rely on main chess instance
    }
    chess.moves();
    return { valid: true, error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Geçersiz pozisyon.';
    if (/king/i.test(msg)) return { valid: false, error: 'Şah konumu kural dışı.' };
    if (/pawn/i.test(msg)) return { valid: false, error: '1. veya 8. yatayda piyon var.' };
    if (/castl/i.test(msg)) return { valid: false, error: 'Rok hakları taş konumlarıyla uyumsuz.' };
    return { valid: false, error: `Geçersiz pozisyon: ${msg}` };
  }
}

// ============================================================================
// Image Loading & Canvas Utilities
// ============================================================================

export function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Görsel yüklenemedi.'));
    img.src = dataUrl;
  });
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

function clampCropBox(box: CropBox): CropBox {
  const x = Math.max(0, Math.min(0.95, box.x));
  const y = Math.max(0, Math.min(0.95, box.y));
  const width = Math.max(0.05, Math.min(1 - x, box.width));
  const height = Math.max(0.05, Math.min(1 - y, box.height));
  return { x, y, width, height };
}

function renderCroppedCanvas(
  img: HTMLImageElement,
  cropBox: CropBox,
  targetWidth: number,
  targetHeight: number,
): HTMLCanvasElement {
  const safe = clampCropBox(cropBox);
  const sx = safe.x * img.naturalWidth;
  const sy = safe.y * img.naturalHeight;
  const sw = safe.width * img.naturalWidth;
  const sh = safe.height * img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D bağlamı oluşturulamadı.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
  return canvas;
}

// ============================================================================
// Mode B — 100% Offline Local CV Engine
// ============================================================================

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) * 0.5 : sorted[mid];
}

/**
 * Auto-locates the square 8x8 chessboard bounding box using Canvas grayscale
 * Sobel edge projections + periodic 8-grid alignment scoring + checkerboard parity verification.
 */
export function detectChessboardBox(img: HTMLImageElement): CropBox {
  const maxDim = 560;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(64, Math.round(img.naturalWidth * scale));
  const h = Math.max(64, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { x: 0, y: 0, width: 1, height: 1 };

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // Grayscale buffer
  const gray = new Float32Array(w * h);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }

  // Sobel edge projections: vertical edges accumulate along X, horizontal edges along Y
  const projX = new Float32Array(w);
  const projY = new Float32Array(h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const gx =
        -gray[row - w + x - 1] +
        gray[row - w + x + 1] -
        2 * gray[row + x - 1] +
        2 * gray[row + x + 1] -
        gray[row + w + x - 1] +
        gray[row + w + x + 1];
      const gy =
        -gray[row - w + x - 1] -
        2 * gray[row - w + x] -
        gray[row - w + x + 1] +
        gray[row + w + x - 1] +
        2 * gray[row + w + x] +
        gray[row + w + x + 1];
      projX[x] += Math.abs(gx);
      projY[y] += Math.abs(gy);
    }
  }

  // Normalize projections by mean
  const normalizeArr = (arr: Float32Array) => {
    let sum = 0;
    for (let i = 0; i < arr.length; i++) sum += arr[i];
    const mean = sum / Math.max(1, arr.length);
    if (mean <= 1e-3) return;
    for (let i = 0; i < arr.length; i++) arr[i] /= mean;
  };
  normalizeArr(projX);
  normalizeArr(projY);

  const samplePeak = (arr: Float32Array, idxFloat: number): number => {
    const idx = Math.round(idxFloat);
    let best = 0;
    for (let d = -1; d <= 1; d++) {
      const k = idx + d;
      if (k >= 0 && k < arr.length && arr[k] > best) best = arr[k];
    }
    return best;
  };

  const score1DGrid = (arr: Float32Array, start: number, size: number): number => {
    const step = size / 8;
    let lineSum = 0;
    let midSum = 0;
    for (let k = 1; k <= 7; k++) {
      lineSum += samplePeak(arr, start + k * step);
    }
    for (let k = 0; k < 8; k++) {
      const mIdx = Math.max(0, Math.min(arr.length - 1, Math.round(start + (k + 0.5) * step)));
      midSum += arr[mIdx];
    }
    const borderBonus =
      0.35 * (samplePeak(arr, start) + samplePeak(arr, Math.min(arr.length - 1, start + size)));
    return lineSum / 7 - 0.55 * (midSum / 8) + borderBonus;
  };

  // Checkerboard parity verification for a candidate square (x0, y0, size)
  // Uses RGB chromatic + luminance contrast and 64-square parity clustering so
  // Chess.com (green/wood/slate/blue) & Lichess (brown/blue/grey) score high while eval bars fail.
  const scoreCheckerboard = (x0: number, y0: number, size: number): number => {
    const step = size / 8;
    if (step < 8) return -10;
    const lightR: number[] = [];
    const lightG: number[] = [];
    const lightB: number[] = [];
    const darkR: number[] = [];
    const darkG: number[] = [];
    const darkB: number[] = [];
    const cellRgb: Array<[number, number, number]> = [];
    // Sample interior perimeter points (15%–22% inset) to avoid outer borders and corner coordinates
    const insetA = Math.max(2, step * 0.16);
    const insetB = Math.max(2, step * 0.24);

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cx0 = x0 + c * step;
        const cy0 = y0 + r * step;
        const pts = [
          [cx0 + step * 0.5, cy0 + insetA],
          [cx0 + step * 0.5, cy0 + step - insetA],
          [cx0 + insetA, cy0 + step * 0.5],
          [cx0 + step - insetA, cy0 + step * 0.5],
          [cx0 + insetB, cy0 + insetB],
          [cx0 + step - insetB, cy0 + insetB],
        ];
        const rs: number[] = [];
        const gs: number[] = [];
        const bs: number[] = [];
        for (const [px, py] of pts) {
          const ix = Math.max(0, Math.min(w - 1, Math.round(px)));
          const iy = Math.max(0, Math.min(h - 1, Math.round(py)));
          const idx = (iy * w + ix) * 4;
          rs.push(data[idx]);
          gs.push(data[idx + 1]);
          bs.push(data[idx + 2]);
        }
        const rgb: [number, number, number] = [median(rs), median(gs), median(bs)];
        cellRgb.push(rgb);
        if ((r + c) % 2 === 0) {
          lightR.push(rgb[0]);
          lightG.push(rgb[1]);
          lightB.push(rgb[2]);
        } else {
          darkR.push(rgb[0]);
          darkG.push(rgb[1]);
          darkB.push(rgb[2]);
        }
      }
    }

    const medL: [number, number, number] = [median(lightR), median(lightG), median(lightB)];
    const medD: [number, number, number] = [median(darkR), median(darkG), median(darkB)];
    const rgbDist = (a: [number, number, number], b: [number, number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

    const contrast = rgbDist(medL, medD);
    if (contrast < 16) return -2;

    // Parity accuracy: every square should be closer to its own parity cluster than the opposite
    let parityMatches = 0;
    let edgeColMatches = 0;
    const distsL: number[] = [];
    const distsD: number[] = [];
    for (let i = 0; i < 64; i++) {
      const r = Math.floor(i / 8);
      const c = i % 8;
      const dL = rgbDist(cellRgb[i], medL);
      const dD = rgbDist(cellRgb[i], medD);
      const isLight = (r + c) % 2 === 0;
      if (isLight) {
        distsL.push(dL);
        if (dL + 3 < dD) {
          parityMatches += 1;
          if (c === 0 || c === 7) edgeColMatches += 1;
        }
      } else {
        distsD.push(dD);
        if (dD + 3 < dL) {
          parityMatches += 1;
          if (c === 0 || c === 7) edgeColMatches += 1;
        }
      }
    }

    const parityAcc = parityMatches / 64;
    const edgeAcc = edgeColMatches / 16; // Penalizes boxes that accidentally include an eval bar on left/right!
    const mad = (median(distsL) + median(distsD)) * 0.5;
    const consistency = Math.max(0, 1 - mad / Math.max(24, contrast * 0.9));
    return (
      (Math.min(contrast, 180) / 55) *
      (0.3 + 0.4 * consistency + 0.3 * parityAcc) *
      (0.75 + 0.25 * edgeAcc)
    );
  };

  interface Candidate {
    x: number;
    y: number;
    size: number;
    score: number;
  }

  const minSide = Math.min(w, h);
  const candidates: Candidate[] = [];

  // Always include tight full-square + thin-border inset candidates (common for snipped boards & coordinate frames)
  if (Math.abs(w - h) / Math.max(w, h) < 0.1) {
    for (const ratio of [1.0, 0.96, 0.92]) {
      const s = Math.max(64, Math.floor((minSide - 2) * ratio));
      const fx = Math.floor((w - s) / 2);
      const fy = Math.floor((h - s) / 2);
      const sGrid = score1DGrid(projX, fx, s) + score1DGrid(projY, fy, s);
      candidates.push({ x: fx, y: fy, size: s, score: sGrid + (ratio === 1.0 ? 0.3 : 0.15) });
    }
  }

  // Coarse grid search across square sizes from 32% to 100% of min(w, h)
  const sizeSteps = 22;
  for (let si = 0; si <= sizeSteps; si++) {
    const size = Math.round(minSide * (0.32 + (0.68 * si) / sizeSteps));
    if (size < 64) continue;
    const stepPos = Math.max(4, Math.round(size / 20));

    let bestX = 0;
    let bestXScore = -Infinity;
    for (let x = 0; x <= w - size; x += stepPos) {
      const sc = score1DGrid(projX, x, size);
      if (sc > bestXScore) {
        bestXScore = sc;
        bestX = x;
      }
    }

    let bestY = 0;
    let bestYScore = -Infinity;
    for (let y = 0; y <= h - size; y += stepPos) {
      const sc = score1DGrid(projY, y, size);
      if (sc > bestYScore) {
        bestYScore = sc;
        bestY = y;
      }
    }

    candidates.push({
      x: bestX,
      y: bestY,
      size,
      score: bestXScore + bestYScore,
    });
  }

  // Take top 8 grid candidates and verify with checkerboard alternation + fine local refinement
  candidates.sort((a, b) => b.score - a.score);
  const top = candidates.slice(0, 8);

  let bestFinal: Candidate = { x: 0, y: 0, size: minSide, score: -Infinity };

  for (const cand of top) {
    const refineRadius = Math.max(4, Math.round(cand.size / 24));
    let rx = cand.x;
    let ry = cand.y;
    let rSize = cand.size;

    // Pass 2: 1px-accurate alignment refinement around the winner to snap inner 8x8 lines cleanly
    for (const stepFine of [2, 1]) {
      const rFine = stepFine === 2 ? refineRadius : 3;
      let bxScore = -Infinity;
      let bestNx = rx;
      for (let dx = -rFine; dx <= rFine; dx += stepFine) {
        const nx = Math.max(0, Math.min(w - rSize, rx + dx));
        const sc = score1DGrid(projX, nx, rSize);
        if (sc > bxScore) {
          bxScore = sc;
          bestNx = nx;
        }
      }
      rx = bestNx;

      let byScore = -Infinity;
      let bestNy = ry;
      for (let dy = -rFine; dy <= rFine; dy += stepFine) {
        const ny = Math.max(0, Math.min(h - rSize, ry + dy));
        const sc = score1DGrid(projY, ny, rSize);
        if (sc > byScore) {
          byScore = sc;
          bestNy = ny;
        }
      }
      ry = bestNy;

      let bsScore = bxScore + byScore;
      let bestNs = rSize;
      for (let ds = -rFine; ds <= rFine; ds += stepFine) {
        const ns = Math.max(64, Math.min(minSide, rSize + ds));
        if (rx + ns > w || ry + ns > h) continue;
        const sc = score1DGrid(projX, rx, ns) + score1DGrid(projY, ry, ns);
        if (sc > bsScore) {
          bsScore = sc;
          bestNs = ns;
        }
      }
      rSize = bestNs;
    }

    const finalGridScore = score1DGrid(projX, rx, rSize) + score1DGrid(projY, ry, rSize);
    const checkerScore = scoreCheckerboard(rx, ry, rSize);
    const total = finalGridScore * 0.58 + checkerScore * 1.55;
    if (total > bestFinal.score) {
      bestFinal = { x: rx, y: ry, size: rSize, score: total };
    }
  }

  // Fallback to centered square if image has almost no detectable board grid
  if (bestFinal.score < 0.2) {
    const size = minSide;
    const fx = (w - size) / 2;
    const fy = (h - size) / 2;
    return clampCropBox({ x: fx / w, y: fy / h, width: size / w, height: size / h });
  }

  return clampCropBox({
    x: bestFinal.x / w,
    y: bestFinal.y / h,
    width: bestFinal.size / w,
    height: bestFinal.size / h,
  });
}

// ============================================================================
// Offline CV Piece Template Bank (Built-in Cburnett SVGs + Bold Silhouettes)
// ============================================================================

const TEMPLATE_SIZE = 32;
type PieceTypeUpper = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K';
const PIECE_TYPES: PieceTypeUpper[] = ['P', 'N', 'B', 'R', 'Q', 'K'];

interface PieceTemplate {
  type: PieceTypeUpper;
  sil: Float32Array; // zero-mean unit-norm foreground silhouette (32x32)
  edge: Float32Array; // zero-mean unit-norm Sobel edge map (32x32)
  profileY: Float32Array; // 8-band vertical mass profile
  massRatio: number;
}

let cachedTemplatesPromise: Promise<PieceTemplate[]> | null = null;

function zeroMeanUnitNorm(arr: Float32Array): Float32Array {
  const n = arr.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += arr[i];
  const mean = sum / n;
  const out = new Float32Array(n);
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const v = arr[i] - mean;
    out[i] = v;
    sq += v * v;
  }
  const denom = Math.sqrt(sq) || 1;
  for (let i = 0; i < n; i++) out[i] /= denom;
  return out;
}

function computeSobel32(map: Float32Array): Float32Array {
  const s = TEMPLATE_SIZE;
  const out = new Float32Array(s * s);
  for (let y = 1; y < s - 1; y++) {
    const row = y * s;
    for (let x = 1; x < s - 1; x++) {
      const gx =
        -map[row - s + x - 1] +
        map[row - s + x + 1] -
        2 * map[row + x - 1] +
        2 * map[row + x + 1] -
        map[row + s + x - 1] +
        map[row + s + x + 1];
      const gy =
        -map[row - s + x - 1] -
        2 * map[row - s + x] -
        map[row - s + x + 1] +
        map[row + s + x - 1] +
        2 * map[row + s + x] +
        map[row + s + x + 1];
      out[row + x] = Math.hypot(gx, gy);
    }
  }
  return out;
}

function computeVerticalProfile(sil: Float32Array): { profileY: Float32Array; massRatio: number } {
  const s = TEMPLATE_SIZE;
  const profileY = new Float32Array(8);
  let total = 0;
  for (let y = 0; y < s; y++) {
    const band = Math.min(7, Math.floor((y / s) * 8));
    for (let x = 0; x < s; x++) {
      const v = sil[y * s + x];
      profileY[band] += v;
      total += v;
    }
  }
  const norm = total || 1;
  for (let i = 0; i < 8; i++) profileY[i] /= norm;
  return { profileY, massRatio: total / (s * s) };
}

function buildTemplateFromAlpha(type: PieceTypeUpper, rawAlpha: Float32Array): PieceTemplate {
  const { profileY, massRatio } = computeVerticalProfile(rawAlpha);
  const edges = computeSobel32(rawAlpha);
  return {
    type,
    sil: zeroMeanUnitNorm(rawAlpha),
    edge: zeroMeanUnitNorm(edges),
    profileY,
    massRatio,
  };
}

function renderSvgToAlpha32(svg: string): Promise<Float32Array> {
  return new Promise((resolve) => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = TEMPLATE_SIZE;
      canvas.height = TEMPLATE_SIZE;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const alpha = new Float32Array(TEMPLATE_SIZE * TEMPLATE_SIZE);
      if (ctx) {
        ctx.clearRect(0, 0, TEMPLATE_SIZE, TEMPLATE_SIZE);
        ctx.drawImage(img, 1, 1, TEMPLATE_SIZE - 2, TEMPLATE_SIZE - 2);
        const { data } = ctx.getImageData(0, 0, TEMPLATE_SIZE, TEMPLATE_SIZE);
        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
          alpha[p] = data[i + 3] / 255;
        }
      }
      URL.revokeObjectURL(url);
      resolve(alpha);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(new Float32Array(TEMPLATE_SIZE * TEMPLATE_SIZE));
    };
    img.src = url;
  });
}

function renderBoldSilhouette32(type: PieceTypeUpper): Float32Array {
  const s = TEMPLATE_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const alpha = new Float32Array(s * s);
  if (!ctx) return alpha;

  ctx.fillStyle = '#000';
  ctx.beginPath();

  if (type === 'P') {
    // Classic bold pawn silhouette (Chess.com Neo / Lichess Alpha style)
    ctx.arc(16, 10, 4.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(12, 15);
    ctx.lineTo(20, 15);
    ctx.lineTo(24, 28);
    ctx.lineTo(8, 28);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'R') {
    // Flat crenelated rook silhouette
    ctx.fillRect(8, 6, 4, 5);
    ctx.fillRect(14, 6, 4, 5);
    ctx.fillRect(20, 6, 4, 5);
    ctx.fillRect(8, 10, 16, 4);
    ctx.fillRect(10, 14, 12, 11);
    ctx.fillRect(7, 25, 18, 4);
  } else if (type === 'N') {
    // Forward-facing horse head silhouette
    ctx.moveTo(9, 28);
    ctx.lineTo(24, 28);
    ctx.lineTo(23, 14);
    ctx.lineTo(18, 6);
    ctx.lineTo(13, 8);
    ctx.lineTo(7, 15);
    ctx.lineTo(10, 18);
    ctx.lineTo(15, 16);
    ctx.lineTo(12, 23);
    ctx.closePath();
    ctx.fill();
  } else if (type === 'B') {
    // Tall pointed mitre bishop silhouette
    ctx.arc(16, 6.2, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(16, 15, 6.2, 8.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(9, 24, 14, 4.5);
  } else if (type === 'Q') {
    // Wide multi-spike queen crown silhouette
    const spikes = [
      [6, 10],
      [11, 7],
      [16, 6],
      [21, 7],
      [26, 10],
    ];
    for (const [sx, sy] of spikes) {
      ctx.beginPath();
      ctx.arc(sx, sy, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(6, 11);
    ctx.lineTo(10, 23);
    ctx.lineTo(22, 23);
    ctx.lineTo(26, 11);
    ctx.lineTo(20, 18);
    ctx.lineTo(16, 8);
    ctx.lineTo(12, 18);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(8, 23, 16, 5.5);
  } else if (type === 'K') {
    // Cross-topped king silhouette
    ctx.fillRect(14.5, 4, 3, 7);
    ctx.fillRect(12, 6, 8, 2.5);
    ctx.beginPath();
    ctx.ellipse(11.5, 17, 5.5, 6.5, 0, 0, Math.PI * 2);
    ctx.ellipse(20.5, 17, 5.5, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(9, 23, 14, 5.5);
  }

  const { data } = ctx.getImageData(0, 0, s, s);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    alpha[p] = data[i + 3] / 255;
  }
  return alpha;
}

function getPieceTemplates(): Promise<PieceTemplate[]> {
  if (!cachedTemplatesPromise) {
    cachedTemplatesPromise = (async () => {
      const templates: PieceTemplate[] = [];
      for (const type of PIECE_TYPES) {
        const svgAlpha = await renderSvgToAlpha32(PIECE_SVG_STRINGS[type]);
        templates.push(buildTemplateFromAlpha(type, svgAlpha));
        const boldAlpha = renderBoldSilhouette32(type);
        templates.push(buildTemplateFromAlpha(type, boldAlpha));
      }
      return templates;
    })();
  }
  return cachedTemplatesPromise;
}

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

function extractNormalizedMask32(
  mask64: Float32Array,
  cellSize: number,
  marginPx = Math.round(cellSize * 0.12),
): Float32Array {
  // Find foreground bounding box strictly inside the 12% interior crop (ignores rank/file labels & highlight borders)
  let minX = cellSize;
  let maxX = 0;
  let minY = cellSize;
  let maxY = 0;
  for (let y = marginPx; y < cellSize - marginPx; y++) {
    for (let x = marginPx; x < cellSize - marginPx; x++) {
      if (mask64[y * cellSize + x] > 0.35) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Blend interior-cropped cell sampling with gentle horizontal centering so Pawn vs Queen/King height proportions stay intact
  const out = new Float32Array(TEMPLATE_SIZE * TEMPLATE_SIZE);
  const srcMargin = Math.max(4, Math.round(marginPx * 0.85));
  const srcW = cellSize - srcMargin * 2;
  const srcH = cellSize - srcMargin * 2;
  const centerOffsetX = minX <= maxX ? ((minX + maxX) * 0.5 - cellSize * 0.5) * 0.38 : 0;

  for (let ty = 0; ty < TEMPLATE_SIZE; ty++) {
    const sy = Math.max(
      marginPx,
      Math.min(cellSize - 1 - marginPx, Math.round(srcMargin + ((ty + 0.5) / TEMPLATE_SIZE) * srcH)),
    );
    for (let tx = 0; tx < TEMPLATE_SIZE; tx++) {
      const sx = Math.max(
        marginPx,
        Math.min(
          cellSize - 1 - marginPx,
          Math.round(srcMargin + centerOffsetX + ((tx + 0.5) / TEMPLATE_SIZE) * srcW),
        ),
      );
      out[ty * TEMPLATE_SIZE + tx] = mask64[sy * cellSize + sx];
    }
  }
  return out;
}

export async function scanBoardOffline(
  img: HTMLImageElement,
  manualCropBox?: CropBox,
): Promise<OcrScanResult> {
  const cropBox = manualCropBox ? clampCropBox(manualCropBox) : detectChessboardBox(img);
  const boardPx = 512;
  const cellPx = boardPx / 8; // 64
  const marginPx = Math.round(cellPx * 0.12); // Skip outer 12% margin (8px) to ignore a-h/1-8 coords & highlight rims
  const canvas = renderCroppedCanvas(img, cropBox, boardPx, boardPx);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { data } = ctx.getImageData(0, 0, boardPx, boardPx);

  const templates = await getPieceTemplates();

  // Pass 1: Adaptive light/dark square color clustering using safe interior-perimeter ring patches
  // (avoids extreme corners where a-h / 1-8 coordinates sit on Chess.com & Lichess themes)
  type RGB = [number, number, number];
  const rgbDistL1 = (a: RGB, b: RGB) =>
    Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

  const cellBgRgb: RGB[][] = Array.from({ length: 8 }, () => []);
  const rawLightSamples: RGB[] = [];
  const rawDarkSamples: RGB[] = [];

  // 8 perimeter sampling patches placed just inside the 12% margin (mid-edges + inset upper corners)
  const bgPatchOffsets: Array<[number, number]> = [
    [marginPx, Math.round(cellPx * 0.3)],
    [marginPx, Math.round(cellPx * 0.65)],
    [cellPx - marginPx - 3, Math.round(cellPx * 0.3)],
    [cellPx - marginPx - 3, Math.round(cellPx * 0.65)],
    [Math.round(cellPx * 0.3), marginPx],
    [Math.round(cellPx * 0.65), marginPx],
    [Math.round(cellPx * 0.28), cellPx - marginPx - 3],
    [Math.round(cellPx * 0.68), cellPx - marginPx - 3],
  ];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const ox = c * cellPx;
      const oy = r * cellPx;
      const samplesR: number[] = [];
      const samplesG: number[] = [];
      const samplesB: number[] = [];
      for (const [dx, dy] of bgPatchOffsets) {
        for (let py = 0; py < 3; py++) {
          for (let px = 0; px < 3; px++) {
            const idx = ((oy + dy + py) * boardPx + (ox + dx + px)) * 4;
            samplesR.push(data[idx]);
            samplesG.push(data[idx + 1]);
            samplesB.push(data[idx + 2]);
          }
        }
      }
      const rgb: RGB = [median(samplesR), median(samplesG), median(samplesB)];
      cellBgRgb[r][c] = rgb;
      if ((r + c) % 2 === 0) rawLightSamples.push(rgb);
      else rawDarkSamples.push(rgb);
    }
  }

  // Iterative outlier-trimmed cluster centroid (excludes highlighted last-move squares from corrupting theme colors)
  const computeClusterCentroid = (samples: RGB[]): RGB => {
    const initial: RGB = [
      median(samples.map((s) => s[0])),
      median(samples.map((s) => s[1])),
      median(samples.map((s) => s[2])),
    ];
    const inliers = samples.filter((s) => rgbDistL1(s, initial) <= 55);
    const pool = inliers.length >= 8 ? inliers : samples;
    return [
      median(pool.map((s) => s[0])),
      median(pool.map((s) => s[1])),
      median(pool.map((s) => s[2])),
    ];
  };

  const globalLight = computeClusterCentroid(rawLightSamples);
  const globalDark = computeClusterCentroid(rawDarkSamples);
  const themeContrast = rgbDistL1(globalLight, globalDark);
  // Adaptive segmentation threshold tuned for both high-contrast (green/brown) and softer (slate/grey/blue) themes
  const softThresh = Math.max(28, Math.min(40, Math.round(themeContrast * 0.24)));
  const fgThresh = softThresh + 11;

  // Pass 2: Inspect each square using strict 12% interior crop, local-vs-global background matching, and 12-piece templates
  const rowsArr: string[][] = Array.from({ length: 8 }, () => Array(8).fill('1'));
  const confidences: Record<string, number> = {};
  const uncertain: string[] = [];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = coordsToSquare(r, c);
      const ox = c * cellPx;
      const oy = r * cellPx;
      const parityBg = (r + c) % 2 === 0 ? globalLight : globalDark;
      const localBg = cellBgRgb[r][c];
      // Detect last-move highlight tint (e.g., yellow/green/amber overlay on Chess.com or Lichess)
      const isHighlightedSquare = rgbDistL1(localBg, parityBg) > 38;
      const activeBg = isHighlightedSquare ? localBg : parityBg;

      const mask64 = new Float32Array(cellPx * cellPx);
      const fgLums: number[] = [];
      let fgCount = 0;
      let interiorPixels = 0;
      let deltaEnergy = 0;

      for (let y = marginPx; y < cellPx - marginPx; y++) {
        for (let x = marginPx; x < cellPx - marginPx; x++) {
          interiorPixels += 1;
          const idx = ((oy + y) * boardPx + (ox + x)) * 4;
          const pr = data[idx];
          const pg = data[idx + 1];
          const pb = data[idx + 2];

          const dParity = rgbDistL1([pr, pg, pb], parityBg);
          const dLocal = rgbDistL1([pr, pg, pb], localBg);
          const delta = isHighlightedSquare ? dLocal : Math.min(dParity, dLocal);
          deltaEnergy += delta;

          if (delta > softThresh) {
            const soft = Math.min(1, (delta - (softThresh - 8)) / 52);
            mask64[y * cellPx + x] = soft;
            if (delta > fgThresh) {
              fgCount += 1;
              // Record core foreground luminance (skip outer outline band to reduce stroke bias)
              if (
                x >= marginPx + 4 &&
                x <= cellPx - marginPx - 4 &&
                y >= marginPx + 4 &&
                y <= cellPx - marginPx - 4
              ) {
                fgLums.push(0.299 * pr + 0.587 * pg + 0.114 * pb);
              }
            }
          }
        }
      }

      const fgRatio = fgCount / Math.max(1, interiorPixels);
      const meanDelta = deltaEnergy / Math.max(1, interiorPixels);

      if (fgRatio < 0.058 || meanDelta < 8.5) {
        rowsArr[r][c] = '1';
        const emptyConf = Math.max(0.55, Math.min(0.99, 1 - fgRatio * 5.5));
        confidences[sq] = Number(emptyConf.toFixed(2));
        if (emptyConf < 0.65) uncertain.push(sq);
        continue;
      }

      // Piece color classification via core foreground luminance + relative background polarity
      const bgLum = 0.299 * activeBg[0] + 0.587 * activeBg[1] + 0.114 * activeBg[2];
      const brightCount = fgLums.filter((l) => l >= 168).length;
      const darkCount = fgLums.filter((l) => l <= 105).length;
      const totalLum = Math.max(1, fgLums.length);
      const brightFrac = brightCount / totalLum;
      const darkFrac = darkCount / totalLum;
      const medLum = median(fgLums);
      const upperQuartileLum =
        fgLums.length > 0
          ? [...fgLums].sort((a, b) => a - b)[Math.min(fgLums.length - 1, Math.floor(fgLums.length * 0.72))]
          : medLum;

      // White pieces have bright fills (high 72nd-percentile luminance even with dark outlines);
      // Black pieces have dark interiors (even with light specular highlights on dark themes).
      const whiteScore =
        brightFrac * 1.15 +
        Math.max(0, (medLum - 122) / 130) +
        Math.max(0, (upperQuartileLum - 155) / 140) * 0.45 +
        (bgLum < 120 && medLum > bgLum + 35 ? 0.15 : 0);
      const blackScore =
        darkFrac * 1.15 +
        Math.max(0, (138 - medLum) / 135) +
        (upperQuartileLum < 130 ? 0.25 : 0) +
        (bgLum > 165 && medLum < bgLum - 45 ? 0.12 : 0);
      const isWhite = whiteScore >= blackScore;
      const colorSep = Math.abs(whiteScore - blackScore);
      const colorConfidence = Math.min(1, 0.56 + colorSep * 0.55);

      // Template matching on 32x32 interior-cropped silhouette + Sobel edge + vertical profile
      const sil32Raw = extractNormalizedMask32(mask64, cellPx, marginPx);
      const sil32 = zeroMeanUnitNorm(sil32Raw);
      const edge32 = zeroMeanUnitNorm(computeSobel32(sil32Raw));
      const { profileY, massRatio } = computeVerticalProfile(sil32Raw);

      const typeBestScore = new Map<PieceTypeUpper, number>();
      for (const tpl of templates) {
        const silCorr = dot(sil32, tpl.sil);
        const edgeCorr = dot(edge32, tpl.edge);
        let profDiff = 0;
        for (let b = 0; b < 8; b++) profDiff += Math.abs(profileY[b] - tpl.profileY[b]);
        const profSim = Math.max(0, 1 - profDiff * 1.2);
        const massPenalty = Math.abs(massRatio - tpl.massRatio) * 0.35;

        const score = silCorr * 0.52 + edgeCorr * 0.3 + profSim * 0.18 - massPenalty;
        const prev = typeBestScore.get(tpl.type);
        if (prev === undefined || score > prev) {
          typeBestScore.set(tpl.type, score);
        }
      }

      const ranked = Array.from(typeBestScore.entries()).sort((a, b) => b[1] - a[1]);
      const [bestType, bestScore] = ranked[0];
      const secondScore = ranked[1]?.[1] ?? 0;
      const margin = Math.max(0, bestScore - secondScore);

      // Calibrate confidence to 0..1; anything < 0.65 is highlighted amber for 1-click user review
      const shapeConfidence = Math.max(0.15, Math.min(0.98, bestScore * 0.92 + margin * 1.25));
      const finalConf = Math.max(0.15, Math.min(0.98, shapeConfidence * 0.72 + colorConfidence * 0.28));

      const pieceChar = isWhite ? bestType : (bestType.toLowerCase() as PieceCode);
      rowsArr[r][c] = pieceChar;
      confidences[sq] = Number(finalConf.toFixed(2));
      if (finalConf < 0.65) {
        uncertain.push(sq);
      }
    }
  }

  const rows = rowsArr.map((row) => row.join(''));
  const castling = inferDefaultCastling(rows);
  const turn: 'w' | 'b' = 'w';
  const fen = buildFenFromMatrix(rows, turn, castling);
  const validation = validatePositionFen(fen);

  return {
    mode: 'offline',
    rows,
    bottomColor: 'white',
    turn,
    castling,
    fen,
    uncertain,
    confidences,
    cropBox,
    validation,
  };
}

// ============================================================================
// Mode A — Gemini 2.5 Flash Vision API (Optional, Highest Accuracy)
// ============================================================================

interface GeminiBoardPayload {
  rows?: unknown;
  bottomColor?: unknown;
  turn?: unknown;
  uncertain?: unknown;
}

async function callGeminiVisionOnce(
  apiKey: string,
  base64Jpeg: string,
  promptText: string,
): Promise<GeminiBoardPayload> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: promptText },
            {
              inline_data: {
                mime_type: 'image/jpeg',
                data: base64Jpeg,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini Vision HTTP ${res.status}: ${errText.slice(0, 180) || res.statusText}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  return JSON.parse(cleaned) as GeminiBoardPayload;
}

export async function scanBoardWithGemini(
  img: HTMLImageElement,
  apiKey: string,
  manualCropBox?: CropBox,
): Promise<OcrScanResult> {
  const cropBox = manualCropBox
    ? clampCropBox(manualCropBox)
    : { x: 0, y: 0, width: 1, height: 1 };

  // Resize cropped region to <= 1024px preserving aspect ratio
  const srcW = Math.max(1, cropBox.width * img.naturalWidth);
  const srcH = Math.max(1, cropBox.height * img.naturalHeight);
  const scale = Math.min(1, 1024 / Math.max(srcW, srcH));
  const outW = Math.max(128, Math.round(srcW * scale));
  const outH = Math.max(128, Math.round(srcH * scale));

  const canvas = renderCroppedCanvas(img, cropBox, outW, outH);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  const base64Jpeg = dataUrl.split(',')[1] ?? '';

  const basePrompt = [
    'You are an expert chess board image reader. Carefully inspect the 8x8 chessboard in this image.',
    'Return ONLY valid JSON with this exact schema:',
    '{ "rows": [8 strings of exactly 8 chars using "1PNBRQKpnbrqk"], "bottomColor": "white"|"black", "turn": "w"|"b", "uncertain": ["e4"] }',
    'Rules:',
    '- "rows" MUST be 8 strings of length 8 representing the VISUAL grid from TOP row (index 0) to BOTTOM row (index 7), LEFT to RIGHT.',
    '- Use "1" for every single empty square (do NOT compress multiple empty squares into "4" or "8").',
    '- Uppercase PNBRQK = White pieces; lowercase pnbrqk = Black pieces.',
    '- "bottomColor" is "black" if Black pieces/rank 8 are at the bottom of the board image (check coordinates a-h / 1-8 if visible), otherwise "white".',
    '- "turn" is "w" or "b" (infer from last-move highlights/UI if visible, else "w").',
    '- "uncertain" lists any algebraic squares (e.g. "e4", "c6") where occlusion, blur, or ambiguity makes piece identity uncertain.',
  ].join('\n');

  const interpretPayload = (payload: GeminiBoardPayload) => {
    const bottomColor: 'white' | 'black' = payload.bottomColor === 'black' ? 'black' : 'white';
    const turn: 'w' | 'b' = payload.turn === 'b' ? 'b' : 'w';
    const visualRows = normalizeMatrixRows(payload.rows);
    const canonicalRows = bottomColor === 'black' ? rotateMatrix180(visualRows) : visualRows;

    const rawUncertain = Array.isArray(payload.uncertain)
      ? payload.uncertain.filter((u): u is string => typeof u === 'string' && /^[a-h][1-8]$/i.test(u.trim())).map((u) => u.trim().toLowerCase())
      : [];

    const castling = inferDefaultCastling(canonicalRows);
    const fen = buildFenFromMatrix(canonicalRows, turn, castling);
    const validation = validatePositionFen(fen);

    return {
      rows: canonicalRows,
      bottomColor,
      turn,
      castling,
      fen,
      uncertain: Array.from(new Set(rawUncertain)),
      validation,
    };
  };

  let payload = await callGeminiVisionOnce(apiKey, base64Jpeg, basePrompt);
  let parsed = interpretPayload(payload);

  // Auto-retry once with the exact chess.js validation error if illegal!
  if (!parsed.validation.valid) {
    const retryPrompt = [
      basePrompt,
      '',
      `Your previous output was illegal according to chess rules: "${parsed.validation.error}".`,
      `Previous JSON: ${JSON.stringify(payload)}`,
      'Re-examine the image carefully (especially Kings K/k, pawns on ranks 1/8, and Queen/King/Bishop distinction) and return corrected strict JSON.',
    ].join('\n');
    try {
      payload = await callGeminiVisionOnce(apiKey, base64Jpeg, retryPrompt);
      parsed = interpretPayload(payload);
    } catch {
      // Keep first result if retry fails transiently
    }
  }

  const confidences: Record<string, number> = {};
  const uncertainSet = new Set(parsed.uncertain);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = coordsToSquare(r, c);
      confidences[sq] = uncertainSet.has(sq) ? 0.45 : 0.96;
    }
  }

  // If no manual crop was supplied, also compute visual overlay hint box via fast CV detector so user can adjust if needed
  const overlayCrop = manualCropBox ? cropBox : detectChessboardBox(img);

  return {
    mode: 'gemini',
    rows: parsed.rows,
    bottomColor: parsed.bottomColor,
    turn: parsed.turn,
    castling: parsed.castling,
    fen: parsed.fen,
    uncertain: parsed.uncertain,
    confidences,
    cropBox: overlayCrop,
    validation: parsed.validation,
  };
}

/**
 * Unified Dual-Mode Entry Point:
 * - Mode A (Gemini 2.5 Flash Vision) when geminiApiKey is configured (with automatic offline fallback on network/API failure).
 * - Mode B (100% Offline Local CV) by default when no API key is configured.
 */
export async function scanChessboardImage(
  imageDataUrl: string,
  options: {
    geminiApiKey?: string;
    manualCropBox?: CropBox;
  } = {},
): Promise<OcrScanResult> {
  const img = await loadImageFromDataUrl(imageDataUrl);
  const key = options.geminiApiKey?.trim();

  if (key) {
    try {
      return await scanBoardWithGemini(img, key, options.manualCropBox);
    } catch (err) {
      const fallback = await scanBoardOffline(img, options.manualCropBox);
      return {
        ...fallback,
        warning: `Gemini Vision hatası (${err instanceof Error ? err.message : 'bağlantı sorunu'}) — Çevrimdışı CV motoruna geçildi.`,
      };
    }
  }

  return scanBoardOffline(img, options.manualCropBox);
}
