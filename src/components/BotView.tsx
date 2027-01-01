import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Key } from 'chessground/types';
import {
  BookOpen,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  Copy,
  Eye,
  Flame,
  Loader2,
  Lock,
  Microscope,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Swords,
  Undo2,
  X,
} from 'lucide-react';
import { getSetting, setSetting, SETTING_KEYS, type Side } from '../db/database';
import { START_FEN, tryPlayUci, uciToSquares } from '../lib/chessTree';
import {
  BOT_ELO_STEP,
  BOT_MAX_ELO,
  BOT_MIN_ELO,
  DEFAULT_BOT_ELO,
  calibrateBotElo,
  chooseSacrificeBotMove,
  clampBotElo,
  computeMoveAccuracyPct,
  createInitialLockInState,
  formatCpAsPawns,
  isPurposefulMaterialSacrifice,
  scoreToBotPerspectiveCp,
  type BotMoveDecision,
  type LockInStateBySide,
} from '../lib/sacrificeBot';
import { soundEngine } from '../lib/sound';
import { useI18n, type TranslationKey } from '../lib/i18n';
import {
  stockfishEngine,
  type EngineEval,
  type EngineStatus,
} from '../lib/stockfishWorker';
import { BoardPanel, type BoardArrowShape } from './BoardPanel';

interface BotViewProps {
  stockfishEnabled: boolean;
  engineStatus: EngineStatus;
  engineReason: string | null;
  externalStartFen?: string | null;
  onClearExternalStartFen?: () => void;
  onOpenOcr: () => void;
  onSendToRepertoire: (fen: string) => void;
}

type ViewTab = 'play' | 'analysis';
type AnalysisBotSide = 'white' | 'black' | 'both';
type ReviewTag = 'brilliant' | 'trap' | 'good' | 'normal' | 'mistake' | 'blunder';

interface ReviewedMove {
  ply: number;
  san: string;
  uci: string;
  mover: Side;
  bestUci: string | null;
  bestSan: string | null;
  cpLoss: number;
  accuracy: number;
  tag: ReviewTag;
  evalWhiteAfterCp: number | null;
  evalWhiteAfterMate: number | null;
}

interface ReviewTagCounts {
  brilliant: number;
  trap: number;
  good: number;
  mistake: number;
  blunder: number;
}

interface GameReviewReport {
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteCounts: ReviewTagCounts;
  blackCounts: ReviewTagCounts;
  moves: ReviewedMove[];
}

function uciMoveToSanSafe(fen: string, uci: string | null): string | null {
  if (!uci || uci.length < 4) return null;
  try {
    const c = new Chess(fen);
    const m = c.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: (uci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? undefined,
    });
    return m?.san ?? uci;
  } catch {
    return uci;
  }
}

function buildPgnFromHistory(
  startFen: string,
  moves: MoveLogEntry[],
  userSide: Side,
  elo: number,
  endFen: string,
): string {
  let result = '*';
  try {
    const endChess = new Chess(endFen);
    if (endChess.isCheckmate()) {
      result = endChess.turn() === 'w' ? '0-1' : '1-0';
    } else if (endChess.isDraw()) {
      result = '1/2-1/2';
    }
  } catch {
    // keep '*'
  }

  const whiteName = userSide === 'white' ? 'Oyuncu' : `Feda Botu (${elo} Elo)`;
  const blackName = userSide === 'black' ? 'Oyuncu' : `Feda Botu (${elo} Elo)`;
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
  const headers = [
    '[Event "MyChessCoach Feda Botu"]',
    '[Site "MyChessCoach Masaüstü"]',
    `[Date "${today}"]`,
    `[White "${whiteName}"]`,
    `[Black "${blackName}"]`,
    `[Result "${result}"]`,
  ];
  if (startFen !== START_FEN) {
    headers.push('[SetUp "1"]');
    headers.push(`[FEN "${startFen}"]`);
  }

  const fenParts = startFen.split(/\s+/);
  const startTurnBlack = fenParts[1] === 'b';
  const startMoveNum = Math.max(1, Number(fenParts[5]) || 1);

  const tokens: string[] = [];
  for (let i = 0; i < moves.length; i++) {
    const isBlack = startTurnBlack ? i % 2 === 0 : i % 2 === 1;
    const moveNum = startMoveNum + Math.floor((i + (startTurnBlack ? 1 : 0)) / 2);
    if (!isBlack) {
      tokens.push(`${moveNum}. ${moves[i].san}`);
    } else if (i === 0) {
      tokens.push(`${moveNum}... ${moves[i].san}`);
    } else {
      tokens.push(moves[i].san);
    }
  }
  tokens.push(result);
  return `${headers.join('\n')}\n\n${tokens.join(' ')}`;
}

const REVIEW_TAG_META: Record<
  ReviewTag,
  { symbol: string; labelKey: TranslationKey; pill: string; brush: string }
> = {
  brilliant: {
    symbol: '!!',
    labelKey: 'bot.tagBrilliant',
    pill: 'bg-cyan-400/20 text-cyan-200 border-cyan-300/45',
    brush: 'cyan',
  },
  trap: {
    symbol: '?!',
    labelKey: 'bot.tagTrap',
    pill: 'bg-amber-400/20 text-amber-200 border-amber-300/45',
    brush: 'amber',
  },
  good: {
    symbol: '!',
    labelKey: 'bot.tagGood',
    pill: 'bg-emerald-400/20 text-emerald-200 border-emerald-300/40',
    brush: 'green',
  },
  normal: {
    symbol: '✓',
    labelKey: 'bot.tagNormal',
    pill: 'bg-white/[0.06] text-slate-300 border-white/10',
    brush: 'blue',
  },
  mistake: {
    symbol: '?',
    labelKey: 'bot.tagMistake',
    pill: 'bg-orange-400/20 text-orange-200 border-orange-400/45',
    brush: 'amber',
  },
  blunder: {
    symbol: '??',
    labelKey: 'bot.tagBlunder',
    pill: 'bg-rose-500/25 text-rose-200 border-rose-400/50',
    brush: 'red',
  },
};

interface MoveLogEntry {
  ply: number;
  san: string;
  uci: string;
  fen: string;
  byBot: boolean;
  styleTag?: string;
  sacrificeKind?: BotMoveDecision['sacrificeKind'];
  comment?: string;
  cpDiffFromBest?: number;
  evalWhiteCp?: number | null;
  evalMate?: number | null;
}

function formatScoreWhite(cp: number | null, mate: number | null): string {
  if (mate !== null) {
    return `${mate > 0 ? '+' : '-'}M${Math.abs(mate)}`;
  }
  if (cp === null) return '0.00';
  return formatCpAsPawns(cp);
}

export const BotView: React.FC<BotViewProps> = ({
  stockfishEnabled,
  engineStatus,
  engineReason,
  externalStartFen,
  onClearExternalStartFen,
  onOpenOcr,
  onSendToRepertoire,
}) => {
  const { t } = useI18n();
  const [viewTab, setViewTab] = useState<ViewTab>('play');
  const [showPlayArrow, setShowPlayArrow] = useState<boolean>(false);
  const [analysisBotSide, setAnalysisBotSide] = useState<AnalysisBotSide>('white');

  const [elo, setElo] = useState<number>(DEFAULT_BOT_ELO);
  const [eloInput, setEloInput] = useState<string>(String(DEFAULT_BOT_ELO));
  const [autoRecovery, setAutoRecovery] = useState<boolean>(true);
  const [maxBrilliant, setMaxBrilliant] = useState<boolean>(true);
  const [settingsLoaded, setSettingsLoaded] = useState<boolean>(false);

  const [userSide, setUserSide] = useState<Side>('white');
  const [flipped, setFlipped] = useState<boolean>(false);

  // Shared move history across Play & Feda Analiz
  const [fenHistory, setFenHistory] = useState<string[]>([START_FEN]);
  const [moveHistory, setMoveHistory] = useState<MoveLogEntry[]>([]);
  const [plyIndex, setPlyIndex] = useState<number>(0);

  // Strictly per-color Lock-In state so White & Black never leak across sides
  const [lockInBySide, setLockInBySide] = useState<LockInStateBySide>(createInitialLockInState);
  const lockInRef = useRef<LockInStateBySide>(lockInBySide);
  lockInRef.current = lockInBySide;

  const [thinking, setThinking] = useState<boolean>(false);
  const [lastPlayDecision, setLastPlayDecision] = useState<BotMoveDecision | null>(null);
  const [engineEval, setEngineEval] = useState<EngineEval | null>(null);

  // Live Feda Stockfish Analysis state
  const [analysisDecision, setAnalysisDecision] = useState<BotMoveDecision | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState<boolean>(false);

  // Built-in Local Post-Game Review + PGN copy feedback
  const [reviewOpen, setReviewOpen] = useState<boolean>(false);
  const [reviewRunning, setReviewRunning] = useState<boolean>(false);
  const [reviewProgress, setReviewProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [reviewReport, setReviewReport] = useState<GameReviewReport | null>(null);
  const [pgnCopied, setPgnCopied] = useState<boolean>(false);

  const turnTokenRef = useRef<number>(0);
  const analysisTokenRef = useRef<number>(0);
  const reviewTokenRef = useRef<number>(0);

  const startFen = fenHistory[0] ?? START_FEN;
  const currentFen = fenHistory[plyIndex] ?? startFen;
  const isAtLatest = plyIndex === fenHistory.length - 1;
  const playBotSide: Side = userSide === 'white' ? 'black' : 'white';

  // Load persisted Elo & Lock-In preference from Dexie
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [savedElo, savedRecovery] = await Promise.all([
        getSetting<number>(SETTING_KEYS.botElo, DEFAULT_BOT_ELO),
        getSetting<boolean>(SETTING_KEYS.botAutoRecovery, true),
      ]);
      if (!mounted) return;
      const clamped = clampBotElo(savedElo);
      setElo(clamped);
      setEloInput(String(clamped));
      setAutoRecovery(Boolean(savedRecovery));
      setSettingsLoaded(true);
    })();

    return () => {
      mounted = false;
      turnTokenRef.current += 1;
      analysisTokenRef.current += 1;
      reviewTokenRef.current += 1;
      stockfishEngine.stopSearch();
      void stockfishEngine.setStrength(null);
    };
  }, []);

  const calibration = useMemo(() => calibrateBotElo(elo), [elo]);

  const inspectGameOver = useCallback(
    (targetFen: string): string | null => {
      try {
        const c = new Chess(targetFen);
        if (c.isCheckmate()) {
          const winner = c.turn() === 'w' ? t('common.black') : t('common.white');
          return t('bot.checkmate', { winner });
        }
        if (c.isStalemate()) return t('bot.stalemate');
        if (c.isThreefoldRepetition()) return t('bot.threefold');
        if (c.isInsufficientMaterial()) return t('bot.insufficient');
        if (c.isDraw()) return t('bot.draw');
        return null;
      } catch {
        return null;
      }
    },
    [t],
  );

  const currentTurnSide: Side = useMemo(() => {
    try {
      return new Chess(currentFen).turn() === 'w' ? 'white' : 'black';
    } catch {
      return 'white';
    }
  }, [currentFen]);

  const currentGameOverText = useMemo(
    () => inspectGameOver(currentFen),
    [currentFen, inspectGameOver],
  );

  const applyElo = useCallback((nextRaw: number) => {
    const clamped = clampBotElo(nextRaw);
    setElo(clamped);
    setEloInput(String(clamped));
    void setSetting(SETTING_KEYS.botElo, clamped);
  }, []);

  const commitEloInput = () => {
    const parsed = Number(eloInput.replace(/[^\d]/g, ''));
    if (!Number.isFinite(parsed) || eloInput.trim() === '') {
      setEloInput(String(elo));
      return;
    }
    applyElo(parsed);
  };

  const handleToggleAutoRecovery = () => {
    const next = !autoRecovery;
    setAutoRecovery(next);
    void setSetting(SETTING_KEYS.botAutoRecovery, next);
    if (!next) {
      setLockInBySide(createInitialLockInState());
    }
  };

  const handleSwitchTab = (nextTab: ViewTab) => {
    if (nextTab === viewTab) return;
    turnTokenRef.current += 1;
    analysisTokenRef.current += 1;
    stockfishEngine.stopSearch();
    setThinking(false);
    setAnalysisLoading(false);
    setViewTab(nextTab);
  };

  const startNewGame = useCallback(
    (customFen = START_FEN, side: Side = userSide) => {
      turnTokenRef.current += 1;
      analysisTokenRef.current += 1;
      reviewTokenRef.current += 1;
      stockfishEngine.stopSearch();
      let safeFen = customFen;
      try {
        const validate = new Chess(customFen);
        safeFen = validate.fen();
      } catch {
        safeFen = START_FEN;
      }

      setFenHistory([safeFen]);
      setMoveHistory([]);
      setPlyIndex(0);
      setLockInBySide(createInitialLockInState());
      setThinking(false);
      setLastPlayDecision(null);
      setEngineEval(null);
      setAnalysisDecision(null);
      setAnalysisLoading(false);
      setReviewOpen(false);
      setReviewRunning(false);
      setReviewReport(null);
      setUserSide(side);
      setFlipped(false);
    },
    [userSide],
  );

  // Load external FEN sent from BoardOcrModal
  useEffect(() => {
    if (!externalStartFen) return;
    const turnChar = externalStartFen.trim().split(/\s+/)[1];
    const sideFromFen: Side = turnChar === 'b' ? 'black' : 'white';
    startNewGame(externalStartFen, sideFromFen);
    onClearExternalStartFen?.();
  }, [externalStartFen, onClearExternalStartFen, startNewGame]);

  // History navigation
  const goFirst = useCallback(() => setPlyIndex(0), []);
  const goPrev = useCallback(() => setPlyIndex((p) => Math.max(0, p - 1)), []);
  const goNext = useCallback(
    () => setPlyIndex((p) => Math.min(fenHistory.length - 1, p + 1)),
    [fenHistory.length],
  );
  const goLast = useCallback(
    () => setPlyIndex(Math.max(0, fenHistory.length - 1)),
    [fenHistory.length],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'Home') {
        e.preventDefault();
        goFirst();
      } else if (e.key === 'End') {
        e.preventDefault();
        goLast();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goFirst, goLast, goNext, goPrev]);

  const commitMoveFromPly = useCallback(
    (
      orig: Key,
      dest: Key,
      promotion?: 'q' | 'r' | 'b' | 'n',
      meta?: {
        byBot?: boolean;
        styleTag?: string;
        sacrificeKind?: BotMoveDecision['sacrificeKind'];
        comment?: string;
        cpDiffFromBest?: number;
        evalWhiteCp?: number | null;
        evalMate?: number | null;
      },
    ): boolean => {
      const played = tryPlayUci(currentFen, orig, dest, promotion);
      if (!played) return false;

      const baseFens = fenHistory.slice(0, plyIndex + 1);
      const baseMoves = moveHistory.slice(0, plyIndex);
      const nextPly = baseMoves.length + 1;

      const nextEntry: MoveLogEntry = {
        ply: nextPly,
        san: played.san,
        uci: played.uci,
        fen: played.fen,
        byBot: Boolean(meta?.byBot),
        styleTag: meta?.styleTag,
        sacrificeKind: meta?.sacrificeKind,
        comment: meta?.comment,
        cpDiffFromBest: meta?.cpDiffFromBest,
        evalWhiteCp: meta?.evalWhiteCp,
        evalMate: meta?.evalMate,
      };

      setFenHistory([...baseFens, played.fen]);
      setMoveHistory([...baseMoves, nextEntry]);
      setPlyIndex(nextPly);
      setReviewReport(null);
      soundEngine.play(played.isCheck ? 'check' : played.captured ? 'capture' : 'move');
      return true;
    },
    [currentFen, fenHistory, moveHistory, plyIndex],
  );

  // Trigger bot move in "Botla Oyna" mode (uses ONLY playBotSide's Lock-In state)
  useEffect(() => {
    if (viewTab !== 'play' || !settingsLoaded || !isAtLatest || currentGameOverText) return;
    if (currentTurnSide === userSide) return;

    const myToken = ++turnTokenRef.current;
    analysisTokenRef.current += 1;
    setAnalysisLoading(false);
    setThinking(true);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const decision = await chooseSacrificeBotMove(currentFen, {
            targetElo: elo,
            lockInBySide: lockInRef.current,
            autoRecovery,
            maxBrilliant,
            allowLockInForTurn: true,
          });
          if (turnTokenRef.current !== myToken || !decision) {
            if (turnTokenRef.current === myToken) setThinking(false);
            return;
          }

          setLockInBySide(decision.nextLockInBySide);
          setLastPlayDecision(decision);
          setEngineEval(decision.engineEval);
          setFenHistory((prev) => [...prev, decision.fenAfter]);
          setMoveHistory((prev) => {
            const nextPly = prev.length + 1;
            setPlyIndex(nextPly);
            return [
              ...prev,
              {
                ply: nextPly,
                san: decision.san,
                uci: decision.uci,
                fen: decision.fenAfter,
                byBot: true,
                styleTag: decision.styleTag,
                sacrificeKind: decision.sacrificeKind,
                comment: decision.comment,
                cpDiffFromBest: decision.cpDiffFromBest,
                evalWhiteCp: decision.evalWhiteCp,
                evalMate: decision.evalMate,
              },
            ];
          });

          const afterChess = new Chess(decision.fenAfter);
          soundEngine.play(
            afterChess.inCheck() ? 'check' : decision.san.includes('x') ? 'capture' : 'move',
          );
        } finally {
          if (turnTokenRef.current === myToken) {
            setThinking(false);
          }
        }
      })();
    }, 220);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    autoRecovery,
    currentFen,
    currentGameOverText,
    currentTurnSide,
    elo,
    isAtLatest,
    maxBrilliant,
    settingsLoaded,
    userSide,
    viewTab,
  ]);

  // Live "Feda Stockfish" arrow analysis in Feda Analiz (or when Feda Oku is ON in Botla Oyna)
  const liveArrowActive = viewTab === 'analysis' || (viewTab === 'play' && showPlayArrow);

  const allowLockInForAnalysisTurn =
    viewTab === 'analysis'
      ? analysisBotSide === 'both' || analysisBotSide === currentTurnSide
      : currentTurnSide === playBotSide;

  useEffect(() => {
    if (!liveArrowActive || !settingsLoaded || currentGameOverText) {
      setAnalysisDecision(null);
      setAnalysisLoading(false);
      return;
    }

    if (viewTab === 'play' && (thinking || (isAtLatest && currentTurnSide !== userSide))) {
      return;
    }

    const myAnalysisToken = ++analysisTokenRef.current;
    setAnalysisLoading(true);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const decision = await chooseSacrificeBotMove(currentFen, {
            targetElo: elo,
            lockInBySide: lockInRef.current,
            autoRecovery,
            maxBrilliant,
            allowLockInForTurn: allowLockInForAnalysisTurn,
            deterministic: true,
          });
          if (analysisTokenRef.current !== myAnalysisToken) return;
          setAnalysisDecision(decision);
          if (decision) {
            setEngineEval(decision.engineEval);
            // Update ONLY the analyzed side's Lock-In state if allowed for this turn
            if (viewTab === 'analysis' && allowLockInForAnalysisTurn) {
              setLockInBySide(decision.nextLockInBySide);
            }
          }
        } finally {
          if (analysisTokenRef.current === myAnalysisToken) {
            setAnalysisLoading(false);
          }
        }
      })();
    }, 120);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    allowLockInForAnalysisTurn,
    analysisBotSide,
    autoRecovery,
    currentFen,
    currentGameOverText,
    currentTurnSide,
    elo,
    isAtLatest,
    liveArrowActive,
    maxBrilliant,
    settingsLoaded,
    thinking,
    userSide,
    viewTab,
  ]);

  const handleBoardMove = useCallback(
    (orig: Key, dest: Key) => {
      if (currentGameOverText) return;

      if (viewTab === 'analysis') {
        analysisTokenRef.current += 1;
        setAnalysisDecision(null);
        commitMoveFromPly(orig, dest);
        return;
      }

      if (thinking || currentTurnSide !== userSide) return;
      turnTokenRef.current += 1;
      analysisTokenRef.current += 1;
      setAnalysisDecision(null);
      commitMoveFromPly(orig, dest, undefined, { byBot: false });
    },
    [commitMoveFromPly, currentGameOverText, currentTurnSide, thinking, userSide, viewTab],
  );

  const handlePlaySuggestedUci = useCallback(
    (
      uci: string,
      meta?: {
        styleTag?: string;
        sacrificeKind?: BotMoveDecision['sacrificeKind'];
        comment?: string;
        cpDiffFromBest?: number;
        evalWhiteCp?: number | null;
        evalMate?: number | null;
      },
    ) => {
      if (!uci || uci.length < 4 || currentGameOverText) return;
      const orig = uci.slice(0, 2) as Key;
      const dest = uci.slice(2, 4) as Key;
      const promo = (uci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? undefined;
      analysisTokenRef.current += 1;
      setAnalysisDecision(null);
      commitMoveFromPly(orig, dest, promo, {
        byBot: false,
        styleTag: meta?.styleTag,
        sacrificeKind: meta?.sacrificeKind,
        comment: meta?.comment,
        cpDiffFromBest: meta?.cpDiffFromBest,
        evalWhiteCp: meta?.evalWhiteCp,
        evalMate: meta?.evalMate,
      });
    },
    [commitMoveFromPly, currentGameOverText],
  );

  const handleTakeback = () => {
    if (plyIndex === 0 && moveHistory.length === 0) return;
    turnTokenRef.current += 1;
    analysisTokenRef.current += 1;
    stockfishEngine.stopSearch();
    setThinking(false);
    setAnalysisDecision(null);
    setLockInBySide(createInitialLockInState());

    if (viewTab === 'analysis') {
      const nextLen = Math.max(0, plyIndex - 1);
      setMoveHistory((prev) => prev.slice(0, nextLen));
      setFenHistory((prev) => prev.slice(0, nextLen + 1));
      setPlyIndex(nextLen);
      return;
    }

    const nextMoves = moveHistory.slice(0, plyIndex);
    if (nextMoves.length > 0 && nextMoves[nextMoves.length - 1].byBot) {
      nextMoves.pop();
    }
    if (nextMoves.length > 0 && !nextMoves[nextMoves.length - 1].byBot) {
      nextMoves.pop();
    }

    const nextLen = nextMoves.length;
    setMoveHistory(nextMoves);
    setFenHistory((prev) => prev.slice(0, nextLen + 1));
    setPlyIndex(nextLen);
  };

  const handleCopyPgn = async () => {
    const pgn = buildPgnFromHistory(
      startFen,
      moveHistory,
      userSide,
      elo,
      fenHistory[fenHistory.length - 1] ?? startFen,
    );
    try {
      await navigator.clipboard.writeText(pgn);
      setPgnCopied(true);
      window.setTimeout(() => setPgnCopied(false), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const handleRunLocalGameReview = async () => {
    if (moveHistory.length === 0) return;
    const myReviewToken = ++reviewTokenRef.current;
    turnTokenRef.current += 1;
    analysisTokenRef.current += 1;
    stockfishEngine.stopSearch();
    setThinking(false);
    setAnalysisLoading(false);
    setReviewOpen(true);
    setReviewRunning(true);
    setReviewReport(null);

    const snapshotFens = [...fenHistory];
    const snapshotMoves = [...moveHistory];
    const totalPositions = snapshotFens.length;
    setReviewProgress({ done: 0, total: totalPositions });

    try {
      await stockfishEngine.setStrength(null);
      const evals: Array<EngineEval | null> = [];
      for (let i = 0; i < totalPositions; i++) {
        if (reviewTokenRef.current !== myReviewToken) return;
        let ev: EngineEval | null = null;
        try {
          const checkOver = new Chess(snapshotFens[i]);
          if (checkOver.isCheckmate()) {
            // Side to move is mated
            ev = {
              depth: 10,
              cp: null,
              mate: checkOver.turn() === 'w' ? -1 : 1,
              bestMove: null,
              pv: [],
            };
          } else if (checkOver.isDraw()) {
            ev = { depth: 10, cp: 0, mate: null, bestMove: null, pv: [] };
          } else {
            ev = await stockfishEngine.evaluate(snapshotFens[i], 10);
          }
        } catch {
          ev = null;
        }
        evals.push(ev);
        if (reviewTokenRef.current !== myReviewToken) return;
        setReviewProgress({ done: i + 1, total: totalPositions });
      }

      const reviewed: ReviewedMove[] = [];
      const whiteAccs: number[] = [];
      const blackAccs: number[] = [];
      const whiteCounts: ReviewTagCounts = { brilliant: 0, trap: 0, good: 0, mistake: 0, blunder: 0 };
      const blackCounts: ReviewTagCounts = { brilliant: 0, trap: 0, good: 0, mistake: 0, blunder: 0 };

      for (let i = 0; i < snapshotMoves.length; i++) {
        const mv = snapshotMoves[i];
        const fenBefore = snapshotFens[i];
        const evBefore = evals[i];
        const evAfter = evals[i + 1];
        const turnChar = fenBefore.split(/\s+/)[1] === 'b' ? 'b' : 'w';
        const mover: Side = turnChar === 'w' ? 'white' : 'black';

        const bestMoverCp = scoreToBotPerspectiveCp(
          evBefore?.cp ?? 0,
          evBefore?.mate ?? null,
          turnChar,
        );
        const playedMoverCp = scoreToBotPerspectiveCp(
          evAfter?.cp ?? 0,
          evAfter?.mate ?? null,
          turnChar,
        );
        const cpLoss = Math.max(0, Math.round(bestMoverCp - playedMoverCp));
        const acc = computeMoveAccuracyPct(bestMoverCp, playedMoverCp);

        const bestUci = evBefore?.bestMove ?? null;
        const bestSan = uciMoveToSanSafe(fenBefore, bestUci);

        const isSac =
          mv.sacrificeKind === 'brilliant' ||
          isPurposefulMaterialSacrifice(fenBefore, mv.uci);

        let tag: ReviewTag = 'normal';
        if (
          mv.sacrificeKind === 'brilliant' ||
          (isSac && cpLoss <= 65 && bestMoverCp >= -150 && bestMoverCp <= 750)
        ) {
          tag = 'brilliant';
        } else if (mv.sacrificeKind === 'trap' && cpLoss <= 240) {
          tag = 'trap';
        } else if (
          cpLoss >= 220 ||
          (playedMoverCp <= -9000 && bestMoverCp > -9000)
        ) {
          tag = 'blunder';
        } else if (cpLoss >= 95) {
          tag = 'mistake';
        } else if (cpLoss <= 35 || mv.uci === bestUci) {
          tag = 'good';
        }

        if (mover === 'white') {
          whiteAccs.push(acc);
          if (tag !== 'normal') whiteCounts[tag] += 1;
        } else {
          blackAccs.push(acc);
          if (tag !== 'normal') blackCounts[tag] += 1;
        }

        reviewed.push({
          ply: mv.ply,
          san: mv.san,
          uci: mv.uci,
          mover,
          bestUci,
          bestSan,
          cpLoss,
          accuracy: acc,
          tag,
          evalWhiteAfterCp: evAfter?.cp ?? null,
          evalWhiteAfterMate: evAfter?.mate ?? null,
        });
      }

      const avg = (arr: number[]) =>
        arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 100;

      if (reviewTokenRef.current !== myReviewToken) return;
      setReviewReport({
        whiteAccuracy: Number(avg(whiteAccs).toFixed(1)),
        blackAccuracy: Number(avg(blackAccs).toFixed(1)),
        whiteCounts,
        blackCounts,
        moves: reviewed,
      });
    } finally {
      if (reviewTokenRef.current === myReviewToken) {
        setReviewRunning(false);
      }
    }
  };

  const activeReviewedMove = useMemo(() => {
    if (!reviewOpen || !reviewReport || plyIndex <= 0) return null;
    return reviewReport.moves[plyIndex - 1] ?? null;
  }, [plyIndex, reviewOpen, reviewReport]);

  // Sync EvalBar when stepping through reviewed moves
  useEffect(() => {
    if (!activeReviewedMove) return;
    setEngineEval({
      depth: 10,
      cp: activeReviewedMove.evalWhiteAfterCp,
      mate: activeReviewedMove.evalWhiteAfterMate,
      bestMove: activeReviewedMove.bestUci,
      pv: activeReviewedMove.bestUci ? [activeReviewedMove.bestUci] : [],
    });
  }, [activeReviewedMove]);

  // Live arrows for BoardPanel (Post-Game Review arrows take precedence when Review drawer is open)
  const liveArrows: BoardArrowShape[] = useMemo(() => {
    if (activeReviewedMove) {
      const shapes: BoardArrowShape[] = [];
      if (
        activeReviewedMove.bestUci &&
        activeReviewedMove.bestUci.length >= 4 &&
        activeReviewedMove.bestUci !== activeReviewedMove.uci
      ) {
        shapes.push({
          orig: activeReviewedMove.bestUci.slice(0, 2),
          dest: activeReviewedMove.bestUci.slice(2, 4),
          brush: 'sfGreen',
        });
      }
      if (activeReviewedMove.uci.length >= 4) {
        shapes.push({
          orig: activeReviewedMove.uci.slice(0, 2),
          dest: activeReviewedMove.uci.slice(2, 4),
          brush: REVIEW_TAG_META[activeReviewedMove.tag].brush,
        });
      }
      return shapes;
    }

    if (!liveArrowActive || !analysisDecision) return [];
    const shapes: BoardArrowShape[] = [];
    const objUci = analysisDecision.objectiveBest?.uci;
    const recUci = analysisDecision.uci;

    if (objUci && objUci.length >= 4) {
      shapes.push({ orig: objUci.slice(0, 2), dest: objUci.slice(2, 4), brush: 'sfGreen' });
    }

    if (recUci && recUci.length >= 4) {
      const primaryBrush =
        analysisDecision.sacrificeKind === 'brilliant'
          ? 'cyan'
          : analysisDecision.sacrificeKind === 'trap'
            ? 'amber'
            : analysisDecision.sacrificeKind === 'lock_in'
              ? 'lockin'
              : analysisDecision.sacrificeKind === 'tactical'
                ? 'amber'
                : recUci !== objUci
                  ? 'blue'
                  : null;

      if (primaryBrush) {
        shapes.push({ orig: recUci.slice(0, 2), dest: recUci.slice(2, 4), brush: primaryBrush });
      }
    }

    return shapes;
  }, [activeReviewedMove, analysisDecision, liveArrowActive]);

  const boardOrientation: Side = flipped
    ? userSide === 'white'
      ? 'black'
      : 'white'
    : userSide;

  const activeEntry = plyIndex > 0 ? moveHistory[plyIndex - 1] : null;
  const lastMoveSquares = useMemo(() => uciToSquares(activeEntry?.uci), [activeEntry?.uci]);

  const movableColor: Side | 'both' | 'none' = useMemo(() => {
    if (currentGameOverText) return 'none';
    if (viewTab === 'analysis') return 'both';
    if (thinking) return 'none';
    return currentTurnSide === userSide ? userSide : 'none';
  }, [currentGameOverText, currentTurnSide, thinking, userSide, viewTab]);

  // Decision shown in the Live Recommendation Strip
  const displayDecision = liveArrowActive ? analysisDecision : lastPlayDecision;

  // Per-side active Lock-In mode badge
  const activeLockMode =
    viewTab === 'play'
      ? lockInBySide[playBotSide]
      : allowLockInForAnalysisTurn
        ? lockInBySide[currentTurnSide]
        : 'SHOWMAN';

  const badgeMeta = useMemo(() => {
    if (!displayDecision) return null;
    switch (displayDecision.sacrificeKind) {
      case 'brilliant':
        return {
          short: '!!',
          label: '!! Parlak Feda',
          pill: 'bg-cyan-400/20 text-cyan-200 border-cyan-300/45',
          row: 'border-cyan-400/35 bg-cyan-500/10',
          dot: 'bg-cyan-400',
        };
      case 'trap':
        return {
          short: '?!',
          label: '?! Tuzak',
          pill: 'bg-amber-400/20 text-amber-200 border-amber-300/45',
          row: 'border-amber-400/35 bg-amber-500/10',
          dot: 'bg-amber-400',
        };
      case 'lock_in':
        return {
          short: '🔥',
          label: '🔥 Lock-In',
          pill: 'bg-rose-500/25 text-rose-200 border-rose-400/50',
          row: 'border-rose-400/40 bg-rose-500/10',
          dot: 'bg-rose-500',
        };
      case 'tactical':
        return {
          short: '⚡',
          label: '⚡ Taktik',
          pill: 'bg-amber-400/15 text-amber-100 border-amber-300/35',
          row: 'border-amber-300/25 bg-amber-400/[0.06]',
          dot: 'bg-amber-400',
        };
      default:
        return {
          short: '♟',
          label: '♟ Sağlam',
          pill: 'bg-sky-400/15 text-sky-200 border-sky-300/30',
          row: 'border-white/12 bg-white/[0.04]',
          dot: 'bg-sky-400',
        };
    }
  }, [displayDecision]);

  const statusLineText = useMemo(() => {
    if (currentGameOverText) return currentGameOverText;
    if (viewTab === 'analysis') {
      if (analysisLoading) return t('bot.statusCalculating');
      const turnLabel = currentTurnSide === 'white' ? t('common.white') : t('common.black');
      if (!allowLockInForAnalysisTurn) return t('bot.statusLockOff', { turn: turnLabel });
      return t('bot.statusTurnMode', {
        turn: turnLabel,
        mode:
          activeLockMode === 'LOCK_IN'
            ? t('bot.statusLockActive')
            : t('bot.statusShowman', { elo }),
      });
    }
    if (thinking) return t('bot.statusThinking');
    if (!isAtLatest) return t('bot.statusHistory', { ply: plyIndex, total: moveHistory.length });
    return currentTurnSide === userSide
      ? t('bot.statusYourTurn', {
          side: userSide === 'white' ? t('common.white') : t('common.black'),
        })
      : t('bot.statusBotTurn');
  }, [
    activeLockMode,
    allowLockInForAnalysisTurn,
    analysisLoading,
    currentGameOverText,
    currentTurnSide,
    elo,
    isAtLatest,
    moveHistory.length,
    plyIndex,
    t,
    thinking,
    userSide,
    viewTab,
  ]);

  return (
    <div className="bot-view-root space-y-3">
      {/* 1-Row Decluttered Top Bar: [Botla Oyna | Feda Analiz] + [Taraf] + [OCR] + [Yeni Maç] */}
      <div className="glass-panel px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Mode Switch */}
          <div className="flex items-center rounded-xl bg-black/35 p-0.5 border border-white/10">
            <button
              type="button"
              onClick={() => handleSwitchTab('play')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                viewTab === 'play'
                  ? 'bg-gradient-to-r from-amber-400/30 to-rose-500/30 text-white border border-amber-300/40'
                  : 'text-slate-300 hover:text-white border border-transparent'
              }`}
            >
              <Swords className="h-3.5 w-3.5 shrink-0" />
              {t('bot.playTab')}
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('analysis')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                viewTab === 'analysis'
                  ? 'bg-gradient-to-r from-cyan-400/30 to-emerald-400/30 text-white border border-cyan-300/45'
                  : 'text-slate-300 hover:text-white border border-transparent'
              }`}
            >
              <Microscope className="h-3.5 w-3.5 shrink-0" />
              {t('bot.analysisTab')}
            </button>
          </div>

          {/* Taraf Selector */}
          {viewTab === 'play' ? (
            <div
              className="flex items-center rounded-xl bg-black/30 p-0.5 border border-white/10"
              title={t('bot.yourColor')}
            >
              <button
                type="button"
                onClick={() => startNewGame(START_FEN, 'white')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                  userSide === 'white'
                    ? 'bg-white/18 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                ♔ {t('common.white')}
              </button>
              <button
                type="button"
                onClick={() => startNewGame(START_FEN, 'black')}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                  userSide === 'black'
                    ? 'bg-white/18 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                ♚ {t('common.black')}
              </button>
            </div>
          ) : (
            <div
              className="flex items-center rounded-xl bg-black/30 p-0.5 border border-white/10"
              title={t('bot.botSideTitle')}
            >
              <span className="px-2 text-[11px] text-slate-400 hidden sm:inline">{t('bot.botLabel')}</span>
              {(
                [
                  { id: 'white', label: t('common.white') },
                  { id: 'black', label: t('common.black') },
                  { id: 'both', label: t('common.both') },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setAnalysisBotSide(opt.id);
                    setLockInBySide(createInitialLockInState());
                  }}
                  className={`rounded-lg px-2 py-1 text-xs font-medium transition cursor-pointer ${
                    analysisBotSide === opt.id
                      ? 'bg-cyan-400/25 text-cyan-100 border border-cyan-300/35'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Quick Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {moveHistory.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                if (reviewReport && !reviewRunning) {
                  setReviewOpen((v) => !v);
                } else {
                  void handleRunLocalGameReview();
                }
              }}
              className={`glass-btn px-2.5 py-1.5 text-xs ${
                reviewOpen
                  ? 'bg-violet-500/25 text-violet-100 border-violet-300/45'
                  : 'text-violet-200 border-violet-400/30'
              }`}
              title={t('bot.gameReviewTitle')}
            >
              {reviewRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ClipboardCheck className="h-3.5 w-3.5" />
              )}
              <span>{t('bot.gameReview')}</span>
            </button>
          )}
          {moveHistory.length > 0 && (
            <button
              type="button"
              onClick={() => void handleCopyPgn()}
              className="glass-btn px-2.5 py-1.5 text-xs text-slate-200"
              title={t('bot.copyPgnTitle')}
            >
              {pgnCopied ? (
                <Check className="h-3.5 w-3.5 text-emerald-300" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">{pgnCopied ? t('common.copied') : 'PGN'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSendToRepertoire(currentFen)}
            className="glass-btn px-2.5 py-1.5 text-xs text-sky-200 border-sky-400/30"
            title={t('bot.sendToRepTitle')}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{t('bot.sendToRep')}</span>
          </button>
          <button
            type="button"
            onClick={onOpenOcr}
            className="glass-btn px-2.5 py-1.5 text-xs text-emerald-200 border-emerald-400/30"
            title={t('bot.ocrTitle')}
          >
            <Camera className="h-3.5 w-3.5" />
            <span>OCR</span>
          </button>
          <button
            type="button"
            onClick={() => startNewGame(START_FEN, userSide)}
            className="glass-btn glass-btn-primary px-2.5 py-1.5 text-xs"
            title={t('bot.newGameTitle')}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t('bot.newGame')}</span>
          </button>
        </div>
      </div>

      {/* Responsive Main Grid: Board + ONE Compact Right Panel */}
      <div className="bot-view-grid">
        {/* Left: Dynamic-Sized Board (no giant bottom status banner) */}
        <div className="min-w-0 flex justify-center">
          <BoardPanel
            className="bot-board-panel"
            boardSize=""
            fen={currentFen}
            orientation={boardOrientation}
            movableColor={movableColor}
            lastMove={lastMoveSquares}
            autoShapes={liveArrows}
            drawableEnabled
            onMove={handleBoardMove}
            onFlip={() => setFlipped((v) => !v)}
            stockfishEnabled={viewTab === 'analysis' || reviewOpen ? true : stockfishEnabled}
            hideDefaultEngineArrow={liveArrowActive || Boolean(activeReviewedMove)}
            engineEval={engineEval}
            engineStatus={engineStatus}
            engineReason={engineReason}
            footerExtra={
              viewTab === 'play' ? (
                <button
                  type="button"
                  onClick={() => setShowPlayArrow((v) => !v)}
                  className={`glass-btn px-2.5 py-1 text-[11px] ${
                    showPlayArrow
                      ? 'text-cyan-200 border-cyan-400/45 bg-cyan-500/15'
                      : 'text-slate-300'
                  }`}
                  title={t('bot.sacArrowTitle')}
                >
                  <Eye className="h-3 w-3" />
                  {t('bot.sacArrow')}
                </button>
              ) : startFen !== START_FEN ? (
                <span className="rounded-md bg-emerald-400/15 px-2 py-0.5 text-[10px] text-emerald-200 border border-emerald-400/30">
                  {t('bot.customFen')}
                </span>
              ) : null
            }
          />
        </div>

        {/* Right: ONE Clean Compact Glass Panel (280–316px on desktop) */}
        <div className="glass-panel bot-right-panel p-3.5 flex flex-col gap-3">
          {/* 1. Live Recommendation Strip + 1-Line Status Pill */}
          <div className="space-y-2">
            {/* 1-Line Status Pill */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-black/30 border border-white/10 px-2.5 py-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {activeLockMode === 'LOCK_IN' ? (
                  <Lock className="h-3.5 w-3.5 text-rose-400 shrink-0 animate-pulse" />
                ) : (
                  <Flame className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                )}
                <span className="text-[11px] font-medium text-slate-200 truncate" title={statusLineText}>
                  {statusLineText}
                </span>
              </div>
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold border ${
                  activeLockMode === 'LOCK_IN'
                    ? 'bg-rose-500/20 text-rose-200 border-rose-400/40'
                    : 'bg-sky-500/15 text-sky-200 border-sky-400/30'
                }`}
              >
                {activeLockMode === 'LOCK_IN' ? 'LOCK-IN' : `${elo}`}
              </span>
            </div>

            {/* Row 1: Feda Önerisi */}
            <div
              className={`rounded-xl border px-2.5 py-2 flex items-center justify-between gap-2 ${
                badgeMeta ? badgeMeta.row : 'border-white/10 bg-white/[0.03]'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    badgeMeta ? badgeMeta.dot : 'bg-slate-500'
                  }`}
                />
                <span className="text-[11px] font-medium text-slate-300 truncate">{t('bot.sacSuggestion')}</span>
                {badgeMeta && (
                  <span
                    className={`shrink-0 rounded border px-1 py-0.5 text-[10px] font-bold leading-none ${badgeMeta.pill}`}
                  >
                    {badgeMeta.short}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-mono text-sm font-bold text-white">
                  {displayDecision ? displayDecision.san : '—'}
                </span>
                <span className="rounded bg-black/35 px-1.5 py-0.5 font-mono text-[11px] text-sky-200 border border-white/10">
                  {displayDecision
                    ? formatScoreWhite(displayDecision.evalWhiteCp, displayDecision.evalMate)
                    : '0.00'}
                </span>
                {viewTab === 'analysis' && displayDecision && (
                  <button
                    type="button"
                    onClick={() =>
                      handlePlaySuggestedUci(displayDecision.uci, {
                        styleTag: displayDecision.styleTag,
                        sacrificeKind: displayDecision.sacrificeKind,
                        comment: displayDecision.comment,
                        cpDiffFromBest: displayDecision.cpDiffFromBest,
                        evalWhiteCp: displayDecision.evalWhiteCp,
                        evalMate: displayDecision.evalMate,
                      })
                    }
                    className="glass-btn h-6 w-6 p-0 text-cyan-200 border-cyan-300/35"
                    title={t('bot.playMove', { san: displayDecision.san })}
                  >
                    <Play className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Row 2: Stockfish #1 */}
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] px-2.5 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                <span className="text-[11px] font-medium text-emerald-200 truncate">Stockfish #1</span>
                {displayDecision?.objectiveBest.depth ? (
                  <span className="text-[10px] font-mono text-slate-400">
                    d{displayDecision.objectiveBest.depth}
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-mono text-sm font-bold text-emerald-100">
                  {displayDecision ? displayDecision.objectiveBest.san : '—'}
                </span>
                <span className="rounded bg-black/35 px-1.5 py-0.5 font-mono text-[11px] text-emerald-200 border border-emerald-400/20">
                  {displayDecision
                    ? formatScoreWhite(
                        displayDecision.objectiveBest.cpWhite,
                        displayDecision.objectiveBest.mateWhite,
                      )
                    : '0.00'}
                </span>
                {viewTab === 'analysis' && displayDecision && (
                  <button
                    type="button"
                    onClick={() =>
                      handlePlaySuggestedUci(displayDecision.objectiveBest.uci, {
                        styleTag: 'Sağlam',
                        sacrificeKind: 'solid',
                        comment: `SF #1: ${displayDecision.objectiveBest.san}`,
                        cpDiffFromBest: 0,
                        evalWhiteCp: displayDecision.objectiveBest.cpWhite,
                        evalMate: displayDecision.objectiveBest.mateWhite,
                      })
                    }
                    className="glass-btn h-6 w-6 p-0 text-emerald-200 border-emerald-300/30"
                    title={t('bot.playMove', { san: displayDecision.objectiveBest.san })}
                  >
                    <Play className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {displayDecision?.comment && (
              <p
                className="px-1 text-[11px] text-slate-400 truncate"
                title={displayDecision.comment}
              >
                {displayDecision.comment}
              </p>
            )}
          </div>

          {/* 2. Compact Elo, Maksimum !! & Lock-In Bar */}
          <div className="border-t border-white/10 pt-2.5 space-y-2">
            <div className="flex items-center gap-2">
              <span title={calibration.tierLabel} className="inline-flex shrink-0">
                <Sparkles className="h-3.5 w-3.5 text-sky-300" />
              </span>
              <input
                type="range"
                min={BOT_MIN_ELO}
                max={BOT_MAX_ELO}
                step={BOT_ELO_STEP}
                value={Math.round(elo / BOT_ELO_STEP) * BOT_ELO_STEP}
                onChange={(e) => applyElo(Number(e.target.value))}
                aria-label={t('bot.eloSlider')}
                title={t('bot.targetEloTip', { elo, tier: calibration.tierLabel })}
                className="flex-1 min-w-0 accent-sky-400 cursor-pointer"
              />
              <input
                type="number"
                min={BOT_MIN_ELO}
                max={BOT_MAX_ELO}
                step={50}
                value={eloInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setEloInput(val);
                  const n = Number(val);
                  if (Number.isFinite(n) && n >= BOT_MIN_ELO && n <= BOT_MAX_ELO) {
                    setElo(Math.round(n));
                    void setSetting(SETTING_KEYS.botElo, Math.round(n));
                  }
                }}
                onBlur={commitEloInput}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitEloInput();
                }}
                aria-label={t('bot.targetElo')}
                className="glass-input w-16 px-1.5 py-1 text-center font-mono text-xs font-bold text-sky-200 shrink-0"
              />
            </div>

            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                role="switch"
                aria-checked={maxBrilliant}
                onClick={() => setMaxBrilliant((v) => !v)}
                title={t('bot.maxBrilliantTitle')}
                className={`flex-1 flex items-center justify-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  maxBrilliant
                    ? 'bg-cyan-500/20 text-cyan-100 border-cyan-400/45'
                    : 'bg-white/[0.05] text-slate-400 border-white/10 hover:text-slate-200'
                }`}
              >
                <Sparkles className="h-3 w-3 shrink-0" />
                <span>{t('bot.maxBrilliant')}</span>
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={autoRecovery}
                onClick={handleToggleAutoRecovery}
                title={t('bot.lockInTitle')}
                className={`flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer shrink-0 ${
                  autoRecovery
                    ? 'bg-rose-500/20 text-rose-200 border-rose-400/40'
                    : 'bg-white/[0.05] text-slate-400 border-white/10 hover:text-slate-200'
                }`}
              >
                <ShieldAlert className="h-3 w-3" />
                <span>{t('bot.lockIn')}</span>
              </button>
            </div>
          </div>

          {/* 3. Compact Move History with inline |< < > >| controls directly above */}
          <div className="border-t border-white/10 pt-2.5 flex flex-col gap-2 min-h-0 flex-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-semibold text-slate-200">
                {t('bot.moves')}{' '}
                <span className="font-mono text-[11px] font-normal text-slate-400">
                  ({plyIndex}/{moveHistory.length})
                </span>
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={goFirst}
                  disabled={plyIndex === 0}
                  className="glass-btn h-6 w-6 p-0"
                  title={t('board.firstMove')}
                >
                  <ChevronsLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={goPrev}
                  disabled={plyIndex === 0}
                  className="glass-btn h-6 w-6 p-0"
                  title={t('board.prevMove')}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  disabled={plyIndex >= fenHistory.length - 1}
                  className="glass-btn h-6 w-6 p-0"
                  title={t('board.nextMove')}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={goLast}
                  disabled={plyIndex >= fenHistory.length - 1}
                  className="glass-btn h-6 w-6 p-0"
                  title={t('board.lastMove')}
                >
                  <ChevronsRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleTakeback}
                  disabled={plyIndex === 0}
                  className="glass-btn h-6 w-6 p-0 text-amber-200"
                  title={t('bot.takebackTitle')}
                >
                  <Undo2 className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div className="max-h-[240px] min-h-[120px] overflow-y-auto pr-0.5">
              {moveHistory.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  {t('bot.emptyMoves')}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {moveHistory.map((h, i) => {
                    const isSelected = plyIndex === i + 1;
                    const colorClass =
                      h.sacrificeKind === 'brilliant'
                        ? 'bg-cyan-400/20 text-cyan-100 border-cyan-300/45'
                        : h.sacrificeKind === 'trap'
                          ? 'bg-amber-400/20 text-amber-100 border-amber-300/45'
                          : h.sacrificeKind === 'lock_in' || h.styleTag === 'Kilitleme (Lock-In)'
                            ? 'bg-rose-500/20 text-rose-100 border-rose-400/45'
                            : h.byBot
                              ? 'bg-white/[0.06] text-slate-200 border-white/10'
                              : 'bg-sky-400/15 text-sky-100 border-sky-300/30';

                    return (
                      <button
                        key={`${h.ply}-${h.uci}-${i}`}
                        type="button"
                        onClick={() => setPlyIndex(i + 1)}
                        className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] border transition cursor-pointer ${colorClass} ${
                          isSelected
                            ? 'ring-1 ring-white/90 brightness-125 font-bold'
                            : 'hover:brightness-125'
                        }`}
                        title={h.comment ?? `${h.san}`}
                      >
                        {Math.ceil(h.ply / 2)}.{h.ply % 2 === 0 ? '..' : ''}
                        {h.san}
                        {h.sacrificeKind === 'brilliant'
                          ? '!!'
                          : h.sacrificeKind === 'trap'
                            ? '?!'
                            : h.sacrificeKind === 'lock_in'
                              ? '🔥'
                              : ''}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {/* Post-Game CTA when game finishes */}
            {currentGameOverText && moveHistory.length >= 2 && !reviewOpen && (
              <div className="rounded-xl border border-violet-400/35 bg-violet-500/12 p-2.5 space-y-2">
                <div className="text-[11px] font-semibold text-violet-100">
                  {currentGameOverText}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleRunLocalGameReview()}
                    className="glass-btn glass-btn-primary flex-1 py-1.5 text-[11px]"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    {t('bot.reviewSummaryBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyPgn()}
                    className="glass-btn px-2.5 py-1.5 text-[11px]"
                  >
                    <Copy className="h-3 w-3" />
                    {pgnCopied ? t('common.copied') : t('bot.copyPgn')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Built-in Local Stockfish Post-Game Review Panel */}
      {reviewOpen && (
        <div className="glass-panel p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-violet-300" />
              <h3 className="text-sm font-semibold text-white">{t('bot.reviewPanelTitle')}</h3>
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                {t('bot.reviewLegend')}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyPgn()}
                className="glass-btn px-2.5 py-1 text-xs"
              >
                {pgnCopied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                {pgnCopied ? t('bot.pgnCopied') : t('bot.copyPgn')}
              </button>
              <button
                type="button"
                onClick={() => onSendToRepertoire(currentFen)}
                className="glass-btn px-2.5 py-1 text-xs text-sky-200 border-sky-400/30"
              >
                <BookOpen className="h-3.5 w-3.5" />
                {t('bot.sendPosToRep')}
              </button>
              <button
                type="button"
                onClick={() => {
                  reviewTokenRef.current += 1;
                  setReviewRunning(false);
                  setReviewOpen(false);
                }}
                className="glass-btn h-7 w-7 p-0"
                title={t('bot.closeReview')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {reviewRunning ? (
            <div className="space-y-2 py-3">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-300" />
                  {t('bot.reviewRunning')}
                </span>
                <span className="font-mono text-sky-300">
                  {reviewProgress.done} / {reviewProgress.total}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-400 transition-all duration-150"
                  style={{
                    width: `${
                      reviewProgress.total > 0
                        ? Math.round((reviewProgress.done / reviewProgress.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          ) : reviewReport ? (
            <div className="space-y-3">
              {/* Accuracy Comparison Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    {
                      label: userSide === 'white' ? t('bot.whiteYou') : t('bot.whiteBot', { elo }),
                      acc: reviewReport.whiteAccuracy,
                      counts: reviewReport.whiteCounts,
                    },
                    {
                      label: userSide === 'black' ? t('bot.blackYou') : t('bot.blackBot', { elo }),
                      acc: reviewReport.blackAccuracy,
                      counts: reviewReport.blackCounts,
                    },
                  ] as const
                ).map((sideStats) => (
                  <div key={sideStats.label} className="glass-panel-soft p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">{sideStats.label}</span>
                      <span className="font-mono text-base font-bold text-sky-200 tabular-nums">
                        {sideStats.acc.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-400 via-emerald-400 to-cyan-300"
                        style={{ width: `${Math.min(100, Math.max(4, sideStats.acc))}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1 text-[10px]">
                      <span className="rounded border px-1.5 py-0.5 bg-cyan-400/15 text-cyan-200 border-cyan-300/35">
                        !! {sideStats.counts.brilliant} {t('bot.countBrilliant')}
                      </span>
                      <span className="rounded border px-1.5 py-0.5 bg-amber-400/15 text-amber-200 border-amber-300/35">
                        ?! {sideStats.counts.trap} {t('bot.countTrap')}
                      </span>
                      <span className="rounded border px-1.5 py-0.5 bg-emerald-400/15 text-emerald-200 border-emerald-300/35">
                        ! {sideStats.counts.good} {t('bot.countGood')}
                      </span>
                      <span className="rounded border px-1.5 py-0.5 bg-orange-400/15 text-orange-200 border-orange-300/35">
                        ? {sideStats.counts.mistake} {t('bot.countMistake')}
                      </span>
                      <span className="rounded border px-1.5 py-0.5 bg-rose-500/20 text-rose-200 border-rose-400/40">
                        ?? {sideStats.counts.blunder} {t('bot.countBlunder')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Active Reviewed Move Inspector */}
              {activeReviewedMove && (
                <div className="rounded-xl bg-black/30 border border-white/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[11px] font-bold ${REVIEW_TAG_META[activeReviewedMove.tag].pill}`}
                    >
                      {t(REVIEW_TAG_META[activeReviewedMove.tag].labelKey)}
                    </span>
                    <span className="font-mono font-bold text-white">
                      {Math.ceil(activeReviewedMove.ply / 2)}.
                      {activeReviewedMove.mover === 'black' ? '..' : ''}
                      {activeReviewedMove.san}
                    </span>
                    {activeReviewedMove.bestSan &&
                      activeReviewedMove.bestUci !== activeReviewedMove.uci && (
                        <span className="text-slate-300">
                          {t('bot.bestMove')}{' '}
                          <strong className="font-mono text-emerald-300">
                            {activeReviewedMove.bestSan}
                          </strong>
                        </span>
                      )}
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-slate-300">
                    <span>
                      {t('bot.evaluation')}{' '}
                      <strong className="text-sky-200">
                        {formatScoreWhite(
                          activeReviewedMove.evalWhiteAfterCp,
                          activeReviewedMove.evalWhiteAfterMate,
                        )}
                      </strong>
                    </span>
                    <span>
                      {t('bot.diff')}{' '}
                      <strong className="text-amber-200">
                        {formatCpAsPawns(-activeReviewedMove.cpLoss)}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Clickable Move-by-Move Review List */}
              <div className="max-h-44 overflow-y-auto pr-1">
                <div className="flex flex-wrap gap-1.5">
                  {reviewReport.moves.map((rm) => {
                    const meta = REVIEW_TAG_META[rm.tag];
                    const selected = plyIndex === rm.ply;
                    return (
                      <button
                        key={`rev-${rm.ply}-${rm.uci}`}
                        type="button"
                        onClick={() => setPlyIndex(rm.ply)}
                        className={`rounded-lg border px-2 py-1 font-mono text-[11px] transition cursor-pointer flex items-center gap-1 ${meta.pill} ${
                          selected ? 'ring-1 ring-white brightness-125 font-bold' : 'hover:brightness-125'
                        }`}
                        title={`${t(meta.labelKey)}${rm.bestSan && rm.bestUci !== rm.uci ? ` • ${t('bot.bestMove')} ${rm.bestSan}` : ''} • ${t('bot.accuracyTip', { acc: rm.accuracy.toFixed(0) })}`}
                      >
                        <span>
                          {Math.ceil(rm.ply / 2)}.{rm.mover === 'black' ? '..' : ''}
                          {rm.san}
                        </span>
                        {rm.tag !== 'normal' && <span className="font-bold">{meta.symbol}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
