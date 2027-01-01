import { Chess } from 'chess.js';
import type { ArrowAnnotation, BrushColor, RepertoireNode } from '../db/database';
import { makeNodeId, normalizeFen, START_FEN } from './chessTree';

interface ParsedVariation {
  chapter: string;
  moves: Array<{
    san: string;
    comment: string;
    arrows: ArrowAnnotation[];
  }>;
}

const COLOR_MAP: Record<string, BrushColor> = {
  G: 'green',
  R: 'red',
  B: 'blue',
  Y: 'yellow',
};

function extractArrowsAndText(rawComment: string): { note: string; arrows: ArrowAnnotation[] } {
  const arrows: ArrowAnnotation[] = [];
  const calMatches = rawComment.matchAll(/\[%cal\s+([^\]]+)\]/g);
  for (const match of calMatches) {
    const items = match[1].split(',').map((s) => s.trim());
    for (const item of items) {
      if (item.length === 5) {
        const brush = COLOR_MAP[item[0].toUpperCase()] ?? 'green';
        arrows.push({ orig: item.slice(1, 3), dest: item.slice(3, 5), brush });
      }
    }
  }
  const cslMatches = rawComment.matchAll(/\[%csl\s+([^\]]+)\]/g);
  for (const match of cslMatches) {
    const items = match[1].split(',').map((s) => s.trim());
    for (const item of items) {
      if (item.length === 3) {
        const brush = COLOR_MAP[item[0].toUpperCase()] ?? 'yellow';
        arrows.push({ orig: item.slice(1, 3), brush });
      }
    }
  }
  const cleaned = rawComment
    .replace(/\[%[^\]]+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { note: cleaned, arrows };
}

function splitPgnChapters(rawPgn: string): Array<{ title: string; body: string }> {
  const trimmed = rawPgn.trim();
  if (!trimmed) return [];

  const blocks = trimmed.split(/\n(?=\[Event\s+")/g).map((b) => b.trim()).filter(Boolean);
  return blocks.map((block, idx) => {
    const eventMatch = block.match(/\[Event\s+"([^"]+)"\]/);
    const chapterMatch = block.match(/\[ChapterName\s+"([^"]+)"\]/);
    const openingMatch = block.match(/\[Opening\s+"([^"]+)"\]/);
    const title = chapterMatch?.[1] || openingMatch?.[1] || eventMatch?.[1] || `İçe Aktarılan Hat ${idx + 1}`;
    const body = block.replace(/^\s*\[[^\]]+\]\s*$/gm, '').trim();
    return { title, body };
  });
}

interface Token {
  type: 'san' | 'comment' | 'lparen' | 'rparen';
  value: string;
}

function tokenizeMoveText(body: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = body.length;

  while (i < len) {
    const ch = body[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '{') {
      const end = body.indexOf('}', i + 1);
      if (end === -1) break;
      tokens.push({ type: 'comment', value: body.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    if (ch === ';') {
      const end = body.indexOf('\n', i + 1);
      i = end === -1 ? len : end + 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')' });
      i++;
      continue;
    }
    let j = i;
    while (j < len && !/[\s{}();]/.test(body[j])) j++;
    const word = body.slice(i, j);
    i = j;

    if (
      /^\d+\.+$/.test(word) ||
      /^\$\d+$/.test(word) ||
      word === '1-0' ||
      word === '0-1' ||
      word === '1/2-1/2' ||
      word === '*'
    ) {
      continue;
    }
    const cleanSan = word.replace(/^\d+\.+/, '').replace(/[!?]+$/, '');
    if (cleanSan) {
      tokens.push({ type: 'san', value: cleanSan });
    }
  }
  return tokens;
}

function parseBodyToVariations(chapter: string, body: string): ParsedVariation[] {
  const tokens = tokenizeMoveText(body);
  const results: ParsedVariation[] = [];

  function walk(
    idx: number,
    prefix: Array<{ san: string; comment: string; arrows: ArrowAnnotation[] }>,
  ): number {
    const current = [...prefix];
    let i = idx;

    while (i < tokens.length) {
      const tok = tokens[i];
      if (tok.type === 'rparen') {
        if (current.length > 0) results.push({ chapter, moves: current });
        return i + 1;
      }
      if (tok.type === 'lparen') {
        const branchPrefix = current.slice(0, Math.max(0, current.length - 1));
        i = walk(i + 1, branchPrefix);
        continue;
      }
      if (tok.type === 'comment') {
        if (current.length > 0) {
          const parsed = extractArrowsAndText(tok.value);
          const last = current[current.length - 1];
          last.comment = last.comment ? `${last.comment} ${parsed.note}`.trim() : parsed.note;
          last.arrows = [...last.arrows, ...parsed.arrows];
        }
        i++;
        continue;
      }
      if (tok.type === 'san') {
        current.push({ san: tok.value, comment: '', arrows: [] });
        i++;
      }
    }

    if (current.length > 0) {
      results.push({ chapter, moves: current });
    }
    return i;
  }

  walk(0, []);
  return results;
}

export function importPgnIntoNodes(
  repertoireId: string,
  rawPgn: string,
  existingNodes: RepertoireNode[],
  defaultChapter?: string,
): { newNodes: RepertoireNode[]; addedCount: number; errors: string[] } {
  const byId = new Map<string, RepertoireNode>();
  for (const n of existingNodes) byId.set(n.id, n);

  const rootId = makeNodeId(repertoireId, null, null);
  if (!byId.has(rootId)) {
    byId.set(rootId, {
      id: rootId,
      repertoireId,
      parentId: null,
      chapter: 'Başlangıç',
      fen: START_FEN,
      normalizedFen: normalizeFen(START_FEN),
      moveSan: null,
      moveUci: null,
      ply: 0,
      sideToMove: 'w',
      note: 'Repertuvar başlangıç konumu.',
      arrows: [],
      isMainline: true,
      createdAt: Date.now(),
    });
  }

  const chapters = splitPgnChapters(rawPgn);
  const errors: string[] = [];
  let addedCount = 0;
  let timestampCursor = Date.now();

  for (const chap of chapters) {
    const chapterName = defaultChapter?.trim() || chap.title;
    const variations = parseBodyToVariations(chapterName, chap.body);

    for (const variation of variations) {
      const chess = new Chess();
      let parentId = rootId;

      for (let plyIdx = 0; plyIdx < variation.moves.length; plyIdx++) {
        const step = variation.moves[plyIdx];
        let moveResult;
        try {
          moveResult = chess.move(step.san);
        } catch {
          errors.push(`Geçersiz hamle "${step.san}" (${chapterName}, yarı-hamle ${plyIdx + 1})`);
          break;
        }
        if (!moveResult) {
          errors.push(`Hamle çözümlenemedi "${step.san}" (${chapterName})`);
          break;
        }

        const uci = `${moveResult.from}${moveResult.to}${moveResult.promotion ?? ''}`;
        const nodeId = makeNodeId(repertoireId, parentId, uci);
        const existing = byId.get(nodeId);

        if (existing) {
          if (!existing.note && step.comment) {
            existing.note = step.comment;
          }
          if (existing.arrows.length === 0 && step.arrows.length > 0) {
            existing.arrows = step.arrows;
          }
        } else {
          timestampCursor += 1;
          byId.set(nodeId, {
            id: nodeId,
            repertoireId,
            parentId,
            chapter: chapterName,
            fen: chess.fen(),
            normalizedFen: normalizeFen(chess.fen()),
            moveSan: moveResult.san,
            moveUci: uci,
            ply: plyIdx + 1,
            sideToMove: chess.turn() as 'w' | 'b',
            note: step.comment,
            arrows: step.arrows,
            isMainline: false,
            createdAt: timestampCursor,
          });
          addedCount += 1;
        }

        parentId = nodeId;
      }
    }
  }

  return {
    newNodes: Array.from(byId.values()),
    addedCount,
    errors,
  };
}
