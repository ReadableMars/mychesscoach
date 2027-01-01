import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Key } from 'chessground/types';
import {
  ArrowRight,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  Compass,
  GraduationCap,
  Lightbulb,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type {
  ArrowAnnotation,
  FsrsCardRecord,
  Repertoire,
  RepertoireNode,
  Side,
} from '../db/database';
import {
  buildNodeIndex,
  formatLinePgn,
  formatMoveNumber,
  getChapters,
  getLineToNode,
  START_FEN,
  tryPlayUci,
  uciToSquares,
} from '../lib/chessTree';
import { formatNextInterval, isCardDue, Rating, reviewCardInDb } from '../lib/fsrsEngine';
import { useI18n } from '../lib/i18n';
import { soundEngine } from '../lib/sound';
import { stockfishEngine, type EngineEval, type EngineStatus } from '../lib/stockfishWorker';
import { BoardPanel } from './BoardPanel';

type TrainerMode = 'learn' | 'fsrs';

interface TrainerViewProps {
  repertoires: Repertoire[];
  nodes: RepertoireNode[];
  cards: FsrsCardRecord[];
  initialRepertoireId?: string | null;
  stockfishEnabled: boolean;
  engineStatus: EngineStatus;
  engineReason: string | null;
  onClearInitialScope?: () => void;
}

interface FeedbackBanner {
  tone: 'neutral' | 'success' | 'warning' | 'error' | 'info';
  title: string;
  body: string;
}

export const TrainerView: React.FC<TrainerViewProps> = ({
  repertoires,
  nodes,
  cards,
  initialRepertoireId,
  stockfishEnabled,
  engineStatus,
  engineReason,
  onClearInitialScope,
}) => {
  const { t } = useI18n();
  const [mode, setMode] = useState<TrainerMode>('learn');
  const [selectedRepId, setSelectedRepId] = useState<string>(
    initialRepertoireId ?? repertoires[0]?.id ?? 'all',
  );
  const [selectedChapter, setSelectedChapter] = useState<string>('ALL');
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [practiceAllIfNoDue, setPracticeAllIfNoDue] = useState(false);
  const branchPopoverRef = useRef<HTMLDivElement>(null);

  // Orientation & Engine state
  const [flipped, setFlipped] = useState(false);
  const [engineEval, setEngineEval] = useState<EngineEval | null>(null);

  // FSRS session state
  const [sessionQueue, setSessionQueue] = useState<string[]>([]);
  const [sessionTotal, setSessionTotal] = useState(0);
  const [currentCardId, setCurrentCardId] = useState<string | null>(null);
  const [hadMistakeOnCurrent, setHadMistakeOnCurrent] = useState(false);
  const [usedHintOnCurrent, setUsedHintOnCurrent] = useState(false);
  const [awaitingContinue, setAwaitingContinue] = useState(false);
  const [displayFen, setDisplayFen] = useState(START_FEN);
  const [displayLastMove, setDisplayLastMove] = useState<[Key, Key] | undefined>(undefined);
  const [displayArrows, setDisplayArrows] = useState<ArrowAnnotation[]>([]);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [sessionClean, setSessionClean] = useState(0);
  const [checkingTolerance, setCheckingTolerance] = useState(false);

  // Guided Learn state
  const [learnPhase, setLearnPhase] = useState<'guide' | 'quiz' | 'complete'>('guide');
  const [learnStepIdx, setLearnStepIdx] = useState(0);
  const [learnQuizMistake, setLearnQuizMistake] = useState(false);
  const opponentTimerRef = useRef<number | null>(null);

  const repById = useMemo(() => {
    const map = new Map<string, Repertoire>();
    for (const r of repertoires) map.set(r.id, r);
    return map;
  }, [repertoires]);

  const cardByNodeId = useMemo(() => {
    const map = new Map<string, FsrsCardRecord>();
    for (const c of cards) map.set(c.nodeId, c);
    return map;
  }, [cards]);

  const nodeIndex = useMemo(() => buildNodeIndex(nodes), [nodes]);

  // Effective repertoire for learn mode (always needs a concrete repertoire)
  const effectiveRepId =
    selectedRepId === 'all' ? (repertoires[0]?.id ?? '') : selectedRepId;

  const chaptersForRep = useMemo(() => {
    const repNodes = nodes.filter((n) => n.repertoireId === effectiveRepId);
    return getChapters(repNodes);
  }, [nodes, effectiveRepId]);

  // Close branch popover on outside click
  useEffect(() => {
    if (!branchMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (branchPopoverRef.current && !branchPopoverRef.current.contains(e.target as Node)) {
        setBranchMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [branchMenuOpen]);

  useEffect(() => {
    if (initialRepertoireId) {
      setSelectedRepId(initialRepertoireId);
      setSelectedChapter('ALL');
      setPracticeAllIfNoDue(false);
      onClearInitialScope?.();
    }
  }, [initialRepertoireId, onClearInitialScope]);

  // Keep chapter valid when switching repertoire or entering learn mode
  useEffect(() => {
    if (mode === 'learn') {
      if (selectedRepId === 'all' && repertoires[0]) {
        setSelectedRepId(repertoires[0].id);
      }
      if (chaptersForRep.length > 0 && !chaptersForRep.includes(selectedChapter)) {
        setSelectedChapter(chaptersForRep[0]);
      }
    } else if (selectedChapter !== 'ALL' && !chaptersForRep.includes(selectedChapter)) {
      setSelectedChapter('ALL');
    }
  }, [mode, selectedRepId, repertoires, chaptersForRep, selectedChapter]);

  const scopedCards = useMemo(() => {
    return cards.filter((c) => {
      if (selectedRepId !== 'all' && c.repertoireId !== selectedRepId) return false;
      if (selectedChapter !== 'ALL' && c.chapter !== selectedChapter) return false;
      return true;
    });
  }, [cards, selectedRepId, selectedChapter]);

  const dueScopedCards = useMemo(() => {
    const now = Date.now();
    return scopedCards.filter((c) => isCardDue(c, now)).sort((a, b) => a.due - b.due);
  }, [scopedCards]);

  const activeLearnChapter =
    chaptersForRep.includes(selectedChapter) ? selectedChapter : (chaptersForRep[0] ?? '');

  const learnLine = useMemo(() => {
    if (!effectiveRepId || !activeLearnChapter) return [];
    const chapterNodes = nodes
      .filter(
        (n) =>
          n.repertoireId === effectiveRepId && n.chapter === activeLearnChapter && n.ply > 0,
      )
      .sort((a, b) => b.ply - a.ply);
    if (chapterNodes.length === 0) return [];
    return getLineToNode(chapterNodes[0].id, nodeIndex.byId);
  }, [nodes, effectiveRepId, activeLearnChapter, nodeIndex.byId]);

  const clearTimers = useCallback(() => {
    if (opponentTimerRef.current !== null) {
      window.clearTimeout(opponentTimerRef.current);
      opponentTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const loadFsrsCard = useCallback(
    (nodeId: string | null) => {
      clearTimers();
      setCurrentCardId(nodeId);
      setHadMistakeOnCurrent(false);
      setUsedHintOnCurrent(false);
      setAwaitingContinue(false);
      setDisplayArrows([]);
      setFeedback(null);

      if (!nodeId) {
        setDisplayFen(START_FEN);
        setDisplayLastMove(undefined);
        return;
      }

      const targetNode = nodeIndex.byId.get(nodeId);
      if (!targetNode) return;
      const parentNode = targetNode.parentId ? nodeIndex.byId.get(targetNode.parentId) : null;
      const grandParent = parentNode?.parentId ? nodeIndex.byId.get(parentNode.parentId) : null;

      if (grandParent && parentNode && parentNode.moveUci) {
        setDisplayFen(grandParent.fen);
        setDisplayLastMove(uciToSquares(grandParent.moveUci));
        opponentTimerRef.current = window.setTimeout(() => {
          setDisplayFen(parentNode.fen);
          setDisplayLastMove(uciToSquares(parentNode.moveUci));
          soundEngine.play('move');
        }, 260);
      } else {
        setDisplayFen(parentNode?.fen ?? START_FEN);
        setDisplayLastMove(uciToSquares(parentNode?.moveUci));
      }
    },
    [clearTimers, nodeIndex.byId],
  );

  const startFsrsSession = useCallback(
    (forceAll = false) => {
      const source = forceAll || practiceAllIfNoDue ? scopedCards : dueScopedCards;
      const sorted = [...source].sort((a, b) => {
        const na = nodeIndex.byId.get(a.nodeId);
        const nb = nodeIndex.byId.get(b.nodeId);
        return (na?.ply ?? 0) - (nb?.ply ?? 0);
      });
      const ids = sorted.map((c) => c.nodeId);
      setSessionQueue(ids);
      setSessionTotal(ids.length);
      setSessionReviewed(0);
      setSessionClean(0);
      loadFsrsCard(ids[0] ?? null);
    },
    [scopedCards, dueScopedCards, practiceAllIfNoDue, nodeIndex.byId, loadFsrsCard],
  );

  useEffect(() => {
    if (mode === 'fsrs') {
      startFsrsSession(practiceAllIfNoDue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, selectedRepId, selectedChapter, practiceAllIfNoDue]);

  const startGuidedLearn = useCallback(
    (phase: 'guide' | 'quiz' = 'guide') => {
      clearTimers();
      setLearnPhase(phase);
      setLearnQuizMistake(false);
      setFeedback(null);

      if (learnLine.length === 0) {
        setDisplayFen(START_FEN);
        setDisplayLastMove(undefined);
        setDisplayArrows([]);
        setLearnStepIdx(0);
        return;
      }

      if (phase === 'guide') {
        const idx = Math.min(1, learnLine.length - 1);
        const node = learnLine[idx];
        setLearnStepIdx(idx);
        setDisplayFen(node.fen);
        setDisplayLastMove(uciToSquares(node.moveUci));
        setDisplayArrows(node.arrows);
        setFeedback({
          tone: 'info',
          title: t('trainer.moveProgress', {
            idx,
            total: learnLine.length - 1,
            move: formatMoveNumber(node.ply, node.moveSan ?? ''),
          }),
          body: node.note || t('trainer.defaultStrategicNote'),
        });
      } else {
        const rep = repById.get(effectiveRepId);
        const side: Side = rep?.side ?? 'white';
        const firstQuizIdx = side === 'white' ? 1 : 2;
        if (firstQuizIdx >= learnLine.length) {
          setLearnPhase('complete');
          return;
        }
        const prevNode = learnLine[firstQuizIdx - 1];
        setLearnStepIdx(firstQuizIdx);
        setDisplayArrows([]);
        if (side === 'black' && learnLine[1]) {
          setDisplayFen(START_FEN);
          setDisplayLastMove(undefined);
          opponentTimerRef.current = window.setTimeout(() => {
            setDisplayFen(prevNode.fen);
            setDisplayLastMove(uciToSquares(prevNode.moveUci));
            soundEngine.play('move');
          }, 260);
        } else {
          setDisplayFen(prevNode.fen);
          setDisplayLastMove(uciToSquares(prevNode.moveUci));
        }
        setFeedback({
          tone: 'neutral',
          title: t('trainer.quizStartedTitle'),
          body: t('trainer.quizStartedBody', { chapter: activeLearnChapter }),
        });
      }
    },
    [clearTimers, learnLine, repById, effectiveRepId, activeLearnChapter, t],
  );

  useEffect(() => {
    if (mode === 'learn') {
      startGuidedLearn('guide');
    }
  }, [mode, effectiveRepId, activeLearnChapter, startGuidedLearn]);

  useEffect(() => {
    if (!stockfishEnabled) {
      setEngineEval(null);
      stockfishEngine.stopSearch();
      return;
    }
    let cancelled = false;
    void stockfishEngine.evaluate(displayFen, 12, (ev) => {
      if (!cancelled) setEngineEval(ev);
    });
    return () => {
      cancelled = true;
    };
  }, [displayFen, stockfishEnabled]);

  const currentTargetNode = currentCardId ? (nodeIndex.byId.get(currentCardId) ?? null) : null;
  const currentCard = currentCardId ? (cardByNodeId.get(currentCardId) ?? null) : null;
  const currentRep =
    mode === 'fsrs'
      ? (currentTargetNode ? repById.get(currentTargetNode.repertoireId) : repById.get(effectiveRepId))
      : repById.get(effectiveRepId);

  const naturalOrientation: Side = currentRep?.side ?? 'white';
  const boardOrientation: Side = flipped
    ? naturalOrientation === 'white'
      ? 'black'
      : 'white'
    : naturalOrientation;

  const advanceFsrsQueue = useCallback(
    (requeueCurrent: boolean) => {
      if (!currentCardId) return;
      const rest = sessionQueue.slice(1);
      const nextQueue = requeueCurrent ? [...rest, currentCardId] : rest;
      setSessionQueue(nextQueue);
      if (nextQueue.length === 0) {
        soundEngine.play('mastery');
        loadFsrsCard(null);
      } else {
        loadFsrsCard(nextQueue[0]);
      }
    },
    [currentCardId, sessionQueue, loadFsrsCard],
  );

  const handleHint = useCallback(() => {
    if (mode === 'fsrs' && currentTargetNode && !awaitingContinue && currentTargetNode.moveUci) {
      setUsedHintOnCurrent(true);
      soundEngine.play('hint');
      setDisplayArrows([
        {
          orig: currentTargetNode.moveUci.slice(0, 2),
          dest: currentTargetNode.moveUci.slice(2, 4),
          brush: 'green',
        },
        ...currentTargetNode.arrows,
      ]);
      setFeedback({
        tone: 'info',
        title: t('trainer.hintTitle', { san: currentTargetNode.moveSan ?? '' }),
        body: currentTargetNode.note || t('trainer.hintFsrsBody'),
      });
    } else if (mode === 'learn' && learnPhase === 'quiz') {
      const target = learnLine[learnStepIdx];
      if (!target?.moveUci) return;
      setLearnQuizMistake(true);
      soundEngine.play('hint');
      setDisplayArrows([
        {
          orig: target.moveUci.slice(0, 2),
          dest: target.moveUci.slice(2, 4),
          brush: 'green',
        },
        ...target.arrows,
      ]);
      setFeedback({
        tone: 'info',
        title: t('trainer.hintTitle', { san: target.moveSan ?? '' }),
        body: target.note || t('trainer.hintQuizBody'),
      });
    }
  }, [mode, currentTargetNode, awaitingContinue, learnPhase, learnLine, learnStepIdx, t]);

  const stepLearnGuide = useCallback(
    (delta: number) => {
      if (mode !== 'learn' || learnPhase !== 'guide' || learnLine.length === 0) return;
      const nextIdx = learnStepIdx + delta;
      if (nextIdx >= learnLine.length) {
        startGuidedLearn('quiz');
        return;
      }
      if (nextIdx < 1) return;
      const node = learnLine[nextIdx];
      setLearnStepIdx(nextIdx);
      setDisplayFen(node.fen);
      setDisplayLastMove(uciToSquares(node.moveUci));
      setDisplayArrows(node.arrows);
      soundEngine.play('move');
      setFeedback({
        tone: 'info',
        title: t('trainer.moveProgress', {
          idx: nextIdx,
          total: learnLine.length - 1,
          move: formatMoveNumber(node.ply, node.moveSan ?? ''),
        }),
        body: node.note || t('trainer.defaultDevNote'),
      });
    },
    [mode, learnPhase, learnLine, learnStepIdx, startGuidedLearn, t],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        handleHint();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (mode === 'fsrs' && awaitingContinue) {
          advanceFsrsQueue(hadMistakeOnCurrent);
        } else if (mode === 'learn' && learnPhase === 'guide') {
          stepLearnGuide(1);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (mode === 'learn' && learnPhase === 'guide') {
          stepLearnGuide(-1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, awaitingContinue, hadMistakeOnCurrent, advanceFsrsQueue, handleHint, learnPhase, stepLearnGuide]);

  const handleBoardMove = useCallback(
    async (orig: Key, dest: Key) => {
      if (checkingTolerance) return;
      const played = tryPlayUci(displayFen, orig, dest);
      if (!played) return;

      if (mode === 'fsrs') {
        if (!currentTargetNode || !currentCard || awaitingContinue) return;

        const parentNode = currentTargetNode.parentId
          ? nodeIndex.byId.get(currentTargetNode.parentId)
          : null;
        const siblingMoves = parentNode
          ? (nodeIndex.childrenByParent.get(parentNode.id) ?? [])
          : [currentTargetNode];
        const matchedSibling = siblingMoves.find((s) => s.moveUci === played.uci);

        if (matchedSibling) {
          soundEngine.play(played.isCheck ? 'check' : played.captured ? 'capture' : 'move');
          setDisplayFen(matchedSibling.fen);
          setDisplayLastMove([orig, dest]);
          setDisplayArrows(matchedSibling.arrows);
          setAwaitingContinue(true);

          const grade = hadMistakeOnCurrent
            ? Rating.Again
            : usedHintOnCurrent
              ? Rating.Hard
              : Rating.Good;

          const intervalLabel = formatNextInterval(currentCard, grade);
          await reviewCardInDb(currentCard, grade);

          setSessionReviewed((n) => n + 1);
          if (!hadMistakeOnCurrent && !usedHintOnCurrent) {
            setSessionClean((n) => n + 1);
          }

          setFeedback({
            tone: 'success',
            title: hadMistakeOnCurrent
              ? t('trainer.correctRequeue', { san: matchedSibling.moveSan ?? '' })
              : t('trainer.greatNextInterval', {
                  san: matchedSibling.moveSan ?? '',
                  interval: intervalLabel,
                }),
            body: matchedSibling.note || t('trainer.repMovePlayed'),
          });
          return;
        }

        if (stockfishEnabled && engineStatus === 'ready' && currentTargetNode.moveUci && currentRep) {
          setCheckingTolerance(true);
          setFeedback({
            tone: 'info',
            title: t('trainer.sfEvaluatingTitle'),
            body: t('trainer.sfEvaluatingBody', {
              played: played.san,
              expected: currentTargetNode.moveSan ?? '',
            }),
          });
          const tolerance = await stockfishEngine.compareMoveTolerance(
            displayFen,
            played.uci,
            currentTargetNode.moveUci,
            currentRep.side,
            35,
          );
          setCheckingTolerance(false);

          if (tolerance.withinTolerance) {
            soundEngine.play('hint');
            setFeedback({
              tone: 'warning',
              title: t('trainer.solidAltTitle', { expected: currentTargetNode.moveSan ?? '' }),
              body: t('trainer.solidAltBody', {
                pawns: (Math.max(0, tolerance.diffCp ?? 0) / 100).toFixed(2),
                expected: currentTargetNode.moveSan ?? '',
              }),
            });
            setDisplayFen((f) => f);
            return;
          }
        }

        soundEngine.play('error');
        setHadMistakeOnCurrent(true);
        const hintArrow: ArrowAnnotation[] = currentTargetNode.moveUci
          ? [
              {
                orig: currentTargetNode.moveUci.slice(0, 2),
                dest: currentTargetNode.moveUci.slice(2, 4),
                brush: 'green',
              },
            ]
          : [];
        setDisplayArrows([...hintArrow, ...currentTargetNode.arrows]);
        setFeedback({
          tone: 'error',
          title: t('trainer.expectedMoveTitle', {
            expected: currentTargetNode.moveSan ?? '',
            played: played.san,
          }),
          body:
            currentTargetNode.note ||
            t('trainer.expectedMoveBody', { expected: currentTargetNode.moveSan ?? '' }),
        });
        return;
      }

      if (mode === 'learn' && learnPhase === 'quiz') {
        const target = learnLine[learnStepIdx];
        if (!target) return;

        if (played.uci === target.moveUci) {
          soundEngine.play(played.isCheck ? 'check' : played.captured ? 'capture' : 'move');
          setDisplayFen(target.fen);
          setDisplayLastMove([orig, dest]);
          setDisplayArrows(target.arrows);

          const card = cardByNodeId.get(target.id);
          if (card) {
            await reviewCardInDb(card, learnQuizMistake ? Rating.Hard : Rating.Good);
          }
          setLearnQuizMistake(false);

          const oppIdx = learnStepIdx + 1;
          const nextUserIdx = learnStepIdx + 2;

          if (oppIdx >= learnLine.length) {
            setLearnPhase('complete');
            soundEngine.play('mastery');
            setFeedback({
              tone: 'success',
              title: t('trainer.chapterCompleteTitle', { chapter: activeLearnChapter }),
              body: t('trainer.chapterCompleteBody'),
            });
            return;
          }

          const oppNode = learnLine[oppIdx];
          setFeedback({
            tone: 'success',
            title: t('trainer.correctSan', { san: target.moveSan ?? '' }),
            body: target.note || t('trainer.continuing'),
          });

          opponentTimerRef.current = window.setTimeout(() => {
            setDisplayFen(oppNode.fen);
            setDisplayLastMove(uciToSquares(oppNode.moveUci));
            setDisplayArrows([]);
            soundEngine.play('move');

            if (nextUserIdx >= learnLine.length) {
              setLearnPhase('complete');
              soundEngine.play('mastery');
              setFeedback({
                tone: 'success',
                title: t('trainer.chapterCompleteTitle', { chapter: activeLearnChapter }),
                body: t('trainer.chapterCompleteBody2'),
              });
            } else {
              setLearnStepIdx(nextUserIdx);
            }
          }, 380);
          return;
        }

        soundEngine.play('error');
        setLearnQuizMistake(true);
        const hintArrow: ArrowAnnotation[] = target.moveUci
          ? [
              {
                orig: target.moveUci.slice(0, 2),
                dest: target.moveUci.slice(2, 4),
                brush: 'green',
              },
            ]
          : [];
        setDisplayArrows([...hintArrow, ...target.arrows]);
        setFeedback({
          tone: 'error',
          title: t('trainer.tryAgainTitle', { san: target.moveSan ?? '' }),
          body: target.note || t('trainer.tryAgainBody', { san: target.moveSan ?? '' }),
        });
      }
    },
    [
      checkingTolerance,
      displayFen,
      mode,
      currentTargetNode,
      currentCard,
      awaitingContinue,
      nodeIndex,
      hadMistakeOnCurrent,
      usedHintOnCurrent,
      stockfishEnabled,
      engineStatus,
      currentRep,
      learnPhase,
      learnLine,
      learnStepIdx,
      cardByNodeId,
      learnQuizMistake,
      activeLearnChapter,
    ],
  );

  const lineHistoryText = useMemo(() => {
    if (mode === 'fsrs' && currentTargetNode) {
      const parent = currentTargetNode.parentId ? nodeIndex.byId.get(currentTargetNode.parentId) : null;
      const path = parent ? getLineToNode(parent.id, nodeIndex.byId) : [];
      return formatLinePgn(awaitingContinue ? [...path, currentTargetNode] : path);
    }
    if (mode === 'learn' && learnLine.length > 0) {
      return formatLinePgn(learnLine.slice(0, learnStepIdx + 1));
    }
    return '';
  }, [mode, currentTargetNode, nodeIndex.byId, awaitingContinue, learnLine, learnStepIdx]);

  const progressPct = useMemo(() => {
    if (mode === 'learn') {
      if (learnPhase === 'complete') return 100;
      const denom = Math.max(1, learnLine.length - 1);
      return Math.min(100, Math.round((learnStepIdx / denom) * 100));
    }
    if (sessionTotal === 0) return 100;
    const done = Math.max(0, sessionTotal - sessionQueue.length);
    return Math.min(100, Math.round((done / sessionTotal) * 100));
  }, [mode, learnPhase, learnStepIdx, learnLine.length, sessionTotal, sessionQueue.length]);

  const movableColor: Side | 'none' =
    mode === 'fsrs'
      ? currentTargetNode && !awaitingContinue && !checkingTolerance
        ? naturalOrientation
        : 'none'
      : learnPhase === 'quiz'
        ? naturalOrientation
        : 'none';

  const branchButtonLabel =
    mode === 'learn'
      ? activeLearnChapter || t('trainer.selectVariation')
      : selectedChapter === 'ALL'
        ? t('trainer.allVariations')
        : selectedChapter;

  return (
    <div className="flex flex-col gap-4 h-full">
      {/* Single Clean Top Bar: Opening Selector + 2 Mode Tabs + Compact Branch Popover */}
      <div className="glass-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        {/* Opening Selector */}
        <div className="flex flex-wrap items-center gap-1.5">
          {mode === 'fsrs' && (
            <button
              type="button"
              onClick={() => {
                setSelectedRepId('all');
                setSelectedChapter('ALL');
                setPracticeAllIfNoDue(false);
              }}
              className={`glass-btn px-3.5 py-2 text-sm ${selectedRepId === 'all' ? 'glass-btn-primary' : ''}`}
            >
              {t('common.all')}
            </button>
          )}
          {repertoires.map((rep) => {
            const active = (mode === 'learn' ? effectiveRepId : selectedRepId) === rep.id;
            return (
              <button
                key={rep.id}
                type="button"
                onClick={() => {
                  setSelectedRepId(rep.id);
                  setPracticeAllIfNoDue(false);
                }}
                className={`glass-btn px-3.5 py-2 text-sm ${active ? 'glass-btn-primary' : ''}`}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: rep.accent }} />
                {rep.name.replace(' Saldırısı', '').replace(' Savunması', '')}
              </button>
            );
          })}
        </div>

        {/* Mode Tabs + Compact Branch Popover */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-2xl bg-black/35 p-1 border border-white/10">
            <button
              type="button"
              onClick={() => setMode('learn')}
              className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-medium transition cursor-pointer ${
                mode === 'learn'
                  ? 'bg-emerald-400/25 text-emerald-100 border border-emerald-300/35'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <BookOpenCheck className="h-4 w-4" />
              {t('trainer.learn')}
            </button>
            <button
              type="button"
              onClick={() => setMode('fsrs')}
              className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-medium transition cursor-pointer ${
                mode === 'fsrs'
                  ? 'bg-sky-400/25 text-sky-100 border border-sky-300/35'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <GraduationCap className="h-4 w-4" />
              {t('trainer.review')}
              <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[11px] font-semibold">
                {dueScopedCards.length}
              </span>
            </button>
          </div>

          {/* Compact Branch Selector Popover */}
          {chaptersForRep.length > 0 && (mode === 'learn' || selectedRepId !== 'all') && (
            <div className="relative" ref={branchPopoverRef}>
              <button
                type="button"
                onClick={() => setBranchMenuOpen((o) => !o)}
                className="glass-btn px-3.5 py-2 text-sm max-w-[260px]"
              >
                <span className="truncate">{branchButtonLabel}</span>
                <ChevronDown className={`h-4 w-4 shrink-0 transition ${branchMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {branchMenuOpen && (
                <div className="glass-dock absolute right-0 top-full mt-2 z-40 w-72 max-h-80 overflow-y-auto rounded-2xl p-2 space-y-1">
                  {mode === 'fsrs' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedChapter('ALL');
                        setBranchMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm transition cursor-pointer ${
                        selectedChapter === 'ALL'
                          ? 'bg-sky-400/25 text-white'
                          : 'text-slate-300 hover:bg-white/[0.08]'
                      }`}
                    >
                      <span>{t('trainer.allVariations')}</span>
                      {selectedChapter === 'ALL' && <Check className="h-4 w-4 text-sky-300" />}
                    </button>
                  )}
                  {chaptersForRep.map((ch) => {
                    const isActive =
                      mode === 'learn' ? activeLearnChapter === ch : selectedChapter === ch;
                    return (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => {
                          setSelectedChapter(ch);
                          setBranchMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition cursor-pointer ${
                          isActive
                            ? 'bg-sky-400/25 text-white'
                            : 'text-slate-300 hover:bg-white/[0.08]'
                        }`}
                      >
                        <span className="truncate">{ch}</span>
                        {isActive && <Check className="h-4 w-4 shrink-0 text-sky-300" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Hero Full-Viewport Workspace: Large Board + Single Focused Coaching Card */}
      <div className="flex-1 trainer-view-grid">
        <div className="min-w-0 flex justify-center">
          <BoardPanel
            className="trainer-board-panel"
            boardSize=""
            fen={displayFen}
            orientation={boardOrientation}
            movableColor={movableColor}
            lastMove={displayLastMove}
            autoShapes={displayArrows}
            drawableEnabled
            onMove={handleBoardMove}
            onFlip={() => setFlipped((v) => !v)}
            onHint={handleHint}
            showHintButton={
              (mode === 'fsrs' && Boolean(currentTargetNode) && !awaitingContinue) ||
              (mode === 'learn' && learnPhase === 'quiz')
            }
            onPrev={mode === 'learn' && learnPhase === 'guide' ? () => stepLearnGuide(-1) : undefined}
            onNext={
              mode === 'learn' && learnPhase === 'guide'
                ? () => stepLearnGuide(1)
                : mode === 'fsrs' && awaitingContinue
                  ? () => advanceFsrsQueue(hadMistakeOnCurrent)
                  : undefined
            }
            canPrev={mode === 'learn' && learnPhase === 'guide' && learnStepIdx > 1}
            canNext={
              (mode === 'learn' && learnPhase === 'guide') || (mode === 'fsrs' && awaitingContinue)
            }
            stockfishEnabled={stockfishEnabled}
            engineEval={engineEval}
            engineStatus={engineStatus}
            engineReason={engineReason}
            footerExtra={
              currentRep && (
                <span className="glass-pill text-xs">
                  {currentRep.side === 'white' ? t('trainer.whiteRep') : t('trainer.blackRep')}
                </span>
              )
            }
          />
        </div>

        {/* ONE Focused, Beginner-Friendly Liquid Glass Coaching Card */}
        <div className="glass-panel min-w-0 p-6 flex flex-col justify-between gap-6 min-h-[420px]">
          <div className="space-y-5">
            {/* Header & Progress */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: currentRep?.accent ?? '#38bdf8' }}
                  />
                  {mode === 'learn'
                    ? learnPhase === 'guide'
                      ? t('trainer.guidedLearn')
                      : learnPhase === 'quiz'
                        ? t('trainer.instantQuiz')
                        : t('trainer.completed')
                    : t('trainer.fsrsSession')}
                </span>

                <span className="text-sm font-semibold text-sky-300 tabular-nums">
                  {mode === 'learn'
                    ? `${Math.min(learnStepIdx, Math.max(0, learnLine.length - 1))} / ${Math.max(0, learnLine.length - 1)}`
                    : t('trainer.cardsLeft', { count: sessionQueue.length })}
                </span>
              </div>

              <h2 className="text-2xl font-bold tracking-tight text-white leading-snug">
                {mode === 'fsrs'
                  ? currentTargetNode?.chapter ?? currentRep?.name ?? t('trainer.allCardsDone')
                  : activeLearnChapter || currentRep?.name}
              </h2>

              <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${progressPct}%`,
                    background: `linear-gradient(90deg, ${currentRep?.accent ?? '#38bdf8'}, #e2e8f0)`,
                  }}
                />
              </div>
            </div>

            {/* Move Sequence Ribbon */}
            {lineHistoryText && (
              <div className="rounded-2xl bg-black/35 border border-white/10 px-4 py-2.5 font-mono text-sm text-slate-200 leading-relaxed">
                {lineHistoryText}
              </div>
            )}

            {/* Strategic Note & Live Feedback */}
            {feedback ? (
              <div
                className={`rounded-2xl border p-5 space-y-2.5 transition ${
                  feedback.tone === 'success'
                    ? 'bg-emerald-500/12 border-emerald-400/35 text-emerald-50'
                    : feedback.tone === 'error'
                      ? 'bg-rose-500/14 border-rose-400/35 text-rose-50'
                      : feedback.tone === 'warning'
                        ? 'bg-amber-500/14 border-amber-400/35 text-amber-50'
                        : 'bg-sky-500/12 border-sky-400/30 text-sky-50'
                }`}
              >
                <div className="flex items-center gap-2.5 text-base font-semibold">
                  {feedback.tone === 'success' && <CheckCircle2 className="h-5 w-5 text-emerald-300 shrink-0" />}
                  {feedback.tone === 'error' && <ShieldAlert className="h-5 w-5 text-rose-300 shrink-0" />}
                  {feedback.tone === 'warning' && <Sparkles className="h-5 w-5 text-amber-300 shrink-0" />}
                  {(feedback.tone === 'info' || feedback.tone === 'neutral') && (
                    <Compass className="h-5 w-5 text-sky-300 shrink-0" />
                  )}
                  <span>{feedback.title}</span>
                </div>
                <p className="text-[15px] leading-relaxed text-slate-100/95">{feedback.body}</p>
              </div>
            ) : mode === 'fsrs' && currentTargetNode ? (
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-2">
                <p className="text-base font-medium text-white">{t('trainer.yourTurn')}</p>
                <p className="text-[15px] text-slate-300 leading-relaxed">
                  {t('trainer.yourTurnDesc')}
                </p>
              </div>
            ) : null}

            {/* Empty / Finished FSRS State */}
            {mode === 'fsrs' && !currentTargetNode && (
              <div className="glass-panel-soft p-6 text-center space-y-3">
                <Trophy className="mx-auto h-10 w-10 text-emerald-300" />
                <h3 className="text-lg font-semibold text-white">
                  {sessionReviewed > 0 ? t('trainer.sessionCompleteTitle') : t('trainer.noDueTitle')}
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {sessionReviewed > 0
                    ? t('trainer.sessionCompleteBody', { reviewed: sessionReviewed, clean: sessionClean })
                    : t('trainer.noDueBody')}
                </p>
              </div>
            )}
          </div>

          {/* Clear Primary Action Bar */}
          <div className="space-y-3 border-t border-white/10 pt-4">
            {mode === 'learn' && learnPhase === 'guide' && (
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => stepLearnGuide(1)}
                  className="glass-btn glass-btn-primary flex-1 py-3.5 text-base font-semibold"
                >
                  {learnStepIdx >= learnLine.length - 1 ? t('trainer.testIt') : t('trainer.nextMove')}
                  <ArrowRight className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => startGuidedLearn('quiz')}
                  className="glass-btn glass-btn-emerald px-5 py-3.5 text-sm font-semibold"
                >
                  <Play className="h-4 w-4" />
                  {t('trainer.testIt')}
                </button>
              </div>
            )}

            {mode === 'learn' && learnPhase === 'quiz' && (
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleHint}
                  className="glass-btn flex-1 py-3 text-sm font-semibold text-amber-200 border-amber-300/35"
                >
                  <Lightbulb className="h-4 w-4" />
                  {t('trainer.showHint')}
                </button>
                <button
                  type="button"
                  onClick={() => startGuidedLearn('guide')}
                  className="glass-btn px-5 py-3 text-sm"
                >
                  {t('trainer.backToGuide')}
                </button>
              </div>
            )}

            {mode === 'learn' && learnPhase === 'complete' && (
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const idx = chaptersForRep.indexOf(activeLearnChapter);
                    const nextCh = chaptersForRep[(idx + 1) % chaptersForRep.length];
                    if (nextCh) setSelectedChapter(nextCh);
                  }}
                  className="glass-btn glass-btn-emerald flex-1 py-3.5 text-base font-semibold"
                >
                  {t('trainer.nextVariation')}
                  <ArrowRight className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => startGuidedLearn('quiz')}
                  className="glass-btn px-5 py-3.5 text-sm"
                >
                  <RefreshCw className="h-4 w-4" />
                  {t('trainer.quizAgain')}
                </button>
              </div>
            )}

            {mode === 'fsrs' && currentTargetNode && awaitingContinue && (
              <button
                type="button"
                onClick={() => advanceFsrsQueue(hadMistakeOnCurrent)}
                className="glass-btn glass-btn-primary w-full py-3.5 text-base font-semibold"
              >
                {t('trainer.nextMove')}
                <ArrowRight className="h-5 w-5" />
              </button>
            )}

            {mode === 'fsrs' && currentTargetNode && !awaitingContinue && (
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleHint}
                  className="glass-btn flex-1 py-3 text-sm font-semibold text-amber-200 border-amber-300/35"
                >
                  <Lightbulb className="h-4 w-4" />
                  {t('trainer.showHint')}
                </button>
                {stockfishEnabled && (
                  <span className="glass-pill text-xs text-emerald-200 border-emerald-400/25 py-1.5 px-3">
                    {t('trainer.smartTolerance')}
                  </span>
                )}
              </div>
            )}

            {mode === 'fsrs' && !currentTargetNode && (
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPracticeAllIfNoDue(true);
                    startFsrsSession(true);
                  }}
                  className="glass-btn glass-btn-primary flex-1 py-3 text-sm font-semibold"
                >
                  <RefreshCw className="h-4 w-4" />
                  {t('trainer.practiceAll', { count: scopedCards.length })}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('learn')}
                  className="glass-btn glass-btn-emerald px-5 py-3 text-sm font-semibold"
                >
                  <BookOpenCheck className="h-4 w-4" />
                  {t('trainer.learnMode')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
