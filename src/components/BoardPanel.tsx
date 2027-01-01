import React, { useEffect, useMemo, useRef } from 'react';
import { Chess } from 'chess.js';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Config } from 'chessground/config';
import type { DrawBrushes, DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Lightbulb,
  RotateCw,
} from 'lucide-react';
import type { ArrowAnnotation, BrushColor, Side } from '../db/database';
import { useI18n } from '../lib/i18n';
import type { EngineEval, EngineStatus } from '../lib/stockfishWorker';
import { EvalBar } from './EvalBar';

export interface BoardArrowShape {
  orig: string;
  dest?: string;
  brush: string;
}

interface BoardPanelProps {
  fen: string;
  orientation: Side;
  movableColor?: Side | 'both' | 'none';
  lastMove?: [Key, Key];
  autoShapes?: BoardArrowShape[];
  userShapes?: ArrowAnnotation[];
  drawableEnabled?: boolean;
  boardSize?: string;
  className?: string;
  onMove?: (orig: Key, dest: Key) => void;
  onUserShapesChange?: (shapes: ArrowAnnotation[]) => void;
  onFlip?: () => void;
  onFirst?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onLast?: () => void;
  onHint?: () => void;
  canFirst?: boolean;
  canPrev?: boolean;
  canNext?: boolean;
  canLast?: boolean;
  showHintButton?: boolean;
  stockfishEnabled?: boolean;
  hideDefaultEngineArrow?: boolean;
  engineEval?: EngineEval | null;
  engineStatus?: EngineStatus;
  engineReason?: string | null;
  footerExtra?: React.ReactNode;
}

const CUSTOM_BRUSHES: DrawBrushes = {
  green: { key: 'g', color: '#15781B', opacity: 0.9, lineWidth: 10 },
  red: { key: 'r', color: '#ef4444', opacity: 0.92, lineWidth: 11 },
  blue: { key: 'b', color: '#38bdf8', opacity: 0.85, lineWidth: 10 },
  yellow: { key: 'y', color: '#f59e0b', opacity: 0.9, lineWidth: 10 },
  // Feda Analiz & SacrificeBot live arrows
  cyan: { key: 'c', color: '#22d3ee', opacity: 0.95, lineWidth: 13 },
  amber: { key: 'a', color: '#f59e0b', opacity: 0.95, lineWidth: 13 },
  lockin: { key: 'l', color: '#f43f5e', opacity: 0.95, lineWidth: 13 },
  sfGreen: { key: 's', color: '#34d399', opacity: 0.78, lineWidth: 6 },
};

function computeLegalDestsFromChess(chess: Chess): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>();
  for (const m of chess.moves({ verbose: true })) {
    const from = m.from as Key;
    const to = m.to as Key;
    const list = dests.get(from);
    if (list) {
      if (!list.includes(to)) list.push(to);
    } else {
      dests.set(from, [to]);
    }
  }
  return dests;
}

function toDrawShapes(list: BoardArrowShape[] = []): DrawShape[] {
  return list
    .filter((a) => a.orig && a.orig.length === 2)
    .map((a) => ({
      orig: a.orig as Key,
      dest: a.dest && a.dest.length === 2 ? (a.dest as Key) : undefined,
      brush: a.brush,
    }));
}

function fromDrawShapes(shapes: DrawShape[]): ArrowAnnotation[] {
  const allowed = new Set<BrushColor>(['green', 'red', 'blue', 'yellow']);
  return shapes.map((s) => ({
    orig: s.orig,
    dest: s.dest,
    brush: allowed.has(s.brush as BrushColor) ? (s.brush as BrushColor) : 'green',
  }));
}

export const BoardPanel: React.FC<BoardPanelProps> = ({
  fen,
  orientation,
  movableColor = 'both',
  lastMove,
  autoShapes,
  userShapes,
  drawableEnabled = true,
  boardSize = 'clamp(480px, 74vh, 680px)',
  className = '',
  onMove,
  onUserShapesChange,
  onFlip,
  onFirst,
  onPrev,
  onNext,
  onLast,
  onHint,
  canFirst = false,
  canPrev = false,
  canNext = false,
  canLast = false,
  showHintButton = false,
  stockfishEnabled = false,
  hideDefaultEngineArrow = false,
  engineEval = null,
  engineStatus = 'idle',
  engineReason = null,
  footerExtra,
}) => {
  const { t } = useI18n();
  const shellRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<Api | null>(null);
  const onMoveRef = useRef(onMove);
  const onUserShapesChangeRef = useRef(onUserShapesChange);

  onMoveRef.current = onMove;
  onUserShapesChangeRef.current = onUserShapesChange;

  const lastMoveKey = lastMove ? `${lastMove[0]}-${lastMove[1]}` : '';
  const autoShapesKey = useMemo(
    () => (autoShapes ?? []).map((s) => `${s.orig}:${s.dest ?? ''}:${s.brush}`).join('|'),
    [autoShapes],
  );
  const userShapesKey = useMemo(
    () =>
      userShapes === undefined
        ? '__undefined__'
        : userShapes.map((s) => `${s.orig}:${s.dest ?? ''}:${s.brush}`).join('|'),
    [userShapes],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chess = new Chess(fen);
    const turnColor: Side = chess.turn() === 'w' ? 'white' : 'black';
    const canMove = movableColor !== 'none';
    const initialDests = canMove ? computeLegalDestsFromChess(chess) : new Map<Key, Key[]>();

    const api = Chessground(el, {
      fen,
      orientation,
      turnColor,
      coordinates: true,
      animation: { enabled: true, duration: 210 },
      highlight: { lastMove: true, check: true },
      draggable: { enabled: true, showGhost: true },
      selectable: { enabled: true },
      drawable: {
        enabled: drawableEnabled,
        visible: true,
        eraseOnClick: true,
        brushes: CUSTOM_BRUSHES,
        onChange: (shapes) => {
          onUserShapesChangeRef.current?.(fromDrawShapes(shapes));
        },
      },
      movable: {
        free: false,
        color: canMove ? movableColor : undefined,
        dests: initialDests,
        showDests: canMove,
        rookCastle: true,
        events: {
          after: (orig, dest) => {
            onMoveRef.current?.(orig, dest);
          },
        },
      },
    });

    apiRef.current = api;

    let rafId: number | null = null;
    const scheduleRedraw = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        api.redrawAll();
      });
    };

    // Ensure bounds are synced immediately after initial layout paint
    scheduleRedraw();

    const ro = new ResizeObserver(scheduleRedraw);
    ro.observe(el);
    if (shellRef.current) {
      ro.observe(shellRef.current);
    }
    if (el.parentElement) {
      ro.observe(el.parentElement);
    }
    window.addEventListener('resize', scheduleRedraw);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('resize', scheduleRedraw);
      ro.disconnect();
      api.destroy();
      apiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;

    const chess = new Chess(fen);
    const turnColor: Side = chess.turn() === 'w' ? 'white' : 'black';
    const canMove = movableColor !== 'none';
    const dests = canMove ? computeLegalDestsFromChess(chess) : new Map<Key, Key[]>();

    const config: Config = {
      fen,
      orientation,
      turnColor,
      check: chess.inCheck() ? turnColor : false,
      lastMove: lastMove ? [lastMove[0], lastMove[1]] : undefined,
      draggable: { enabled: true, showGhost: true },
      selectable: { enabled: true },
      movable: {
        free: false,
        color: canMove ? movableColor : undefined,
        dests,
        showDests: canMove,
      },
      drawable: {
        enabled: drawableEnabled,
        brushes: CUSTOM_BRUSHES,
      },
    };

    api.set(config);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, orientation, movableColor, lastMoveKey, drawableEnabled]);

  // Update arrows independently via setAutoShapes so async analysis never cancels an active piece drag
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;

    const mergedAuto: BoardArrowShape[] = [...(autoShapes ?? [])];
    if (
      stockfishEnabled &&
      !hideDefaultEngineArrow &&
      engineEval?.bestMove &&
      engineEval.bestMove.length >= 4
    ) {
      mergedAuto.push({
        orig: engineEval.bestMove.slice(0, 2),
        dest: engineEval.bestMove.slice(2, 4),
        brush: 'blue',
      });
    }

    api.setAutoShapes(toDrawShapes(mergedAuto));
    if (userShapes !== undefined) {
      api.setShapes(toDrawShapes(userShapes));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoShapesKey, userShapesKey, stockfishEnabled, hideDefaultEngineArrow, engineEval?.bestMove]);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    const raf = window.requestAnimationFrame(() => api.redrawAll());
    return () => window.cancelAnimationFrame(raf);
  }, [boardSize, className]);

  const shellStyle = boardSize
    ? ({ '--board-size': boardSize } as React.CSSProperties)
    : undefined;

  return (
    <div className={`flex flex-col gap-2.5 w-fit max-w-full ${className}`.trim()} style={shellStyle}>
      <div ref={shellRef} className="cg-shell flex items-stretch gap-3 max-w-full">
        <div className="cg-shell-backdrop" aria-hidden="true" />
        <EvalBar
          evaluation={engineEval}
          orientation={orientation}
          status={engineStatus}
          reason={engineReason}
          enabled={stockfishEnabled}
        />
        <div className="cg-board-wrap shrink-0">
          <div ref={containerRef} className="h-full w-full" />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5">
          {onFirst && (
            <button
              type="button"
              onClick={onFirst}
              disabled={!canFirst}
              className="glass-btn px-2.5 py-2 text-xs"
              title={t('board.firstMove')}
            >
              <ChevronsLeft className="h-4 w-4" />
            </button>
          )}
          {onPrev && (
            <button
              type="button"
              onClick={onPrev}
              disabled={!canPrev}
              className="glass-btn px-2.5 py-2 text-xs"
              title={t('board.prevMove')}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
          {onNext && (
            <button
              type="button"
              onClick={onNext}
              disabled={!canNext}
              className="glass-btn px-2.5 py-2 text-xs"
              title={t('board.nextMove')}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
          {onLast && (
            <button
              type="button"
              onClick={onLast}
              disabled={!canLast}
              className="glass-btn px-2.5 py-2 text-xs"
              title={t('board.lastMove')}
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
          )}
          {onFlip && (
            <button
              type="button"
              onClick={onFlip}
              className="glass-btn px-3 py-2 text-xs"
              title={t('board.flipTitle')}
            >
              <RotateCw className="h-4 w-4" />
              <span>{t('board.flip')}</span>
            </button>
          )}
          {showHintButton && onHint && (
            <button
              type="button"
              onClick={onHint}
              className="glass-btn px-3.5 py-2 text-xs text-amber-200 border-amber-300/30"
              title={t('board.hintTitle')}
            >
              <Lightbulb className="h-4 w-4" />
              {t('board.hint')}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-300">
          {stockfishEnabled && engineEval?.bestMove && (
            <span className="glass-pill text-sky-200 border-sky-400/25">
              SF d{engineEval.depth}: <strong className="font-mono">{engineEval.bestMove}</strong>
            </span>
          )}
          {footerExtra}
        </div>
      </div>
    </div>
  );
};
