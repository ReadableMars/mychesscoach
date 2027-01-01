import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Loader2,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  db,
  getSetting,
  setSetting,
  type AnalyzedGame,
  type ArrowAnnotation,
  type Repertoire,
  type RepertoireNode,
  type Side,
} from '../db/database';
import {
  formatMoveNumber,
  isTrainableNode,
  makeNodeId,
  normalizeFen,
  START_FEN,
  tryPlayUci,
} from '../lib/chessTree';
import { fetchChessComGames } from '../lib/chesscomApi';
import { createInitialFsrsRecord } from '../lib/fsrsEngine';
import { useI18n } from '../lib/i18n';
import { fetchLichessGames } from '../lib/lichessApi';
import {
  aggregateRecurringLeaks,
  computeOpeningStats,
  detectFirstDeviation,
  type RecurringLeak,
} from '../lib/repertoireDiff';
import {
  formatEvalScore,
  stockfishEngine,
  type EngineEval,
  type EngineStatus,
} from '../lib/stockfishWorker';
import { BoardPanel } from './BoardPanel';

interface AccountAnalyzerViewProps {
  repertoires: Repertoire[];
  nodes: RepertoireNode[];
  analyzedGames: AnalyzedGame[];
  stockfishEnabled: boolean;
  engineStatus: EngineStatus;
  onJumpToTrainer: (repertoireId: string) => void;
}

export const AccountAnalyzerView: React.FC<AccountAnalyzerViewProps> = ({
  repertoires,
  nodes,
  analyzedGames,
  stockfishEnabled,
  engineStatus,
  onJumpToTrainer,
}) => {
  const { t } = useI18n();
  const [lichessUser, setLichessUser] = useState('');
  const [chesscomUser, setChesscomUser] = useState('');
  const [loading, setLoading] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sideFilter, setSideFilter] = useState<'all' | Side>('all');

  // Selected leak preview
  const [selectedLeakKey, setSelectedLeakKey] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [suggestedEval, setSuggestedEval] = useState<EngineEval | null>(null);
  const [suggestingEngine, setSuggestingEngine] = useState(false);
  const [fixToast, setFixToast] = useState<string | null>(null);

  useEffect(() => {
    void getSetting<string>('lichessUsername', '').then(setLichessUser);
    void getSetting<string>('chesscomUsername', '').then(setChesscomUser);
  }, []);

  // Re-evaluate deviations whenever repertoires/nodes or games update
  const gamesWithLiveDiff = useMemo(() => {
    return analyzedGames.map((g) => ({
      ...g,
      deviation: detectFirstDeviation(g, repertoires, nodes),
    }));
  }, [analyzedGames, repertoires, nodes]);

  const filteredGames = useMemo(
    () =>
      sideFilter === 'all'
        ? gamesWithLiveDiff
        : gamesWithLiveDiff.filter((g) => g.userColor === sideFilter),
    [gamesWithLiveDiff, sideFilter],
  );

  const openingStats = useMemo(() => computeOpeningStats(filteredGames), [filteredGames]);
  const recurringLeaks = useMemo(() => aggregateRecurringLeaks(filteredGames), [filteredGames]);

  const selectedLeak: RecurringLeak | null = useMemo(() => {
    if (recurringLeaks.length === 0) return null;
    return recurringLeaks.find((l) => l.key === selectedLeakKey) ?? recurringLeaks[0];
  }, [recurringLeaks, selectedLeakKey]);

  // Compute Stockfish best reply for selected leak
  useEffect(() => {
    if (!selectedLeak) {
      setSuggestedEval(null);
      return;
    }

    // If opponent deviated, we want Stockfish's best reply AFTER opponent's novelty move
    const targetFen =
      selectedLeak.deviator === 'opponent'
        ? tryPlayUci(
            selectedLeak.fenBefore,
            selectedLeak.playedUci.slice(0, 2),
            selectedLeak.playedUci.slice(2, 4),
            selectedLeak.playedUci[4],
          )?.fen ?? selectedLeak.fenBefore
        : selectedLeak.fenBefore;

    if (!stockfishEnabled) {
      setSuggestedEval(null);
      return;
    }

    let cancelled = false;
    setSuggestingEngine(true);
    void stockfishEngine
      .evaluate(targetFen, 14, (ev) => {
        if (!cancelled) setSuggestedEval(ev);
      })
      .finally(() => {
        if (!cancelled) setSuggestingEngine(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedLeak, stockfishEnabled]);

  const runFetch = async (targets: Array<'lichess' | 'chesscom'>) => {
    setErrorMsg(null);
    setLoading(true);
    setFixToast(null);

    try {
      await setSetting('lichessUsername', lichessUser.trim());
      await setSetting('chesscomUsername', chesscomUser.trim());

      const fetched: AnalyzedGame[] = [];
      const errors: string[] = [];

      if (targets.includes('lichess') && lichessUser.trim()) {
        try {
          const lg = await fetchLichessGames(lichessUser.trim(), 60, setProgressMsg);
          fetched.push(...lg);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : t('analyzer.errLichess'));
        }
      }

      if (targets.includes('chesscom') && chesscomUser.trim()) {
        try {
          const cg = await fetchChessComGames(chesscomUser.trim(), 2, 60, setProgressMsg);
          fetched.push(...cg);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : t('analyzer.errChesscom'));
        }
      }

      if (fetched.length === 0 && errors.length === 0) {
        setErrorMsg(t('analyzer.errNoUser'));
        setLoading(false);
        setProgressMsg(null);
        return;
      }

      setProgressMsg(t('analyzer.comparing'));
      const diffed = fetched.map((g) => ({
        ...g,
        deviation: detectFirstDeviation(g, repertoires, nodes),
      }));

      await db.transaction('rw', [db.analyzedGames], async () => {
        for (const p of targets) {
          if ((p === 'lichess' && lichessUser.trim()) || (p === 'chesscom' && chesscomUser.trim())) {
            await db.analyzedGames.where('platform').equals(p).delete();
          }
        }
        if (diffed.length > 0) {
          await db.analyzedGames.bulkPut(diffed);
        }
      });

      if (errors.length > 0) {
        setErrorMsg(errors.join(' • '));
      }
      setProgressMsg(t('analyzer.savedProgress', { count: diffed.length }));
    } finally {
      setLoading(false);
    }
  };

  const handleRequestEngineSuggestion = async () => {
    if (!selectedLeak) return;
    const targetFen =
      selectedLeak.deviator === 'opponent'
        ? tryPlayUci(
            selectedLeak.fenBefore,
            selectedLeak.playedUci.slice(0, 2),
            selectedLeak.playedUci.slice(2, 4),
            selectedLeak.playedUci[4],
          )?.fen ?? selectedLeak.fenBefore
        : selectedLeak.fenBefore;

    setSuggestingEngine(true);
    const ev = await stockfishEngine.evaluate(targetFen, 14, setSuggestedEval);
    if (ev) setSuggestedEval(ev);
    setSuggestingEngine(false);
  };

  const handleAddFixToRepertoireAndFsrs = async (leak: RecurringLeak) => {
    const rep = repertoires.find((r) => r.id === leak.repertoireId);
    if (!rep) return;

    const now = Date.now();

    if (leak.deviator === 'user') {
      // User forgot existing prep -> reset all expected children FSRS cards to due NOW!
      const expectedNodeIds = leak.expectedMovesUci.map((uci) =>
        makeNodeId(leak.repertoireId, leak.parentNodeId, uci),
      );

      await db.transaction('rw', [db.fsrsCards], async () => {
        for (const nid of expectedNodeIds) {
          const existingCard = await db.fsrsCards.get(nid);
          if (existingCard) {
            await db.fsrsCards.update(nid, { due: now });
          } else {
            const node = await db.nodes.get(nid);
            if (node && isTrainableNode(node, rep.side)) {
              await db.fsrsCards.put(createInitialFsrsRecord(node, now));
            }
          }
        }
      });

      setFixToast(
        t('analyzer.toastQueued', { moves: leak.expectedMovesSan.join(' / ') }),
      );
      return;
    }

    // Opponent played a novelty outside our tree -> add opponent's move + Stockfish's best reply!
    const oppPlayed = tryPlayUci(
      leak.fenBefore,
      leak.playedUci.slice(0, 2),
      leak.playedUci.slice(2, 4),
      leak.playedUci[4],
    );
    if (!oppPlayed) return;

    const oppNodeId = makeNodeId(rep.id, leak.parentNodeId, oppPlayed.uci);
    const oppNode: RepertoireNode = {
      id: oppNodeId,
      repertoireId: rep.id,
      parentId: leak.parentNodeId,
      chapter: t('analyzer.oppChapter', {
        chapter: leak.chapter,
        move: formatMoveNumber(leak.ply, oppPlayed.san),
      }),
      fen: oppPlayed.fen,
      normalizedFen: normalizeFen(oppPlayed.fen),
      moveSan: oppPlayed.san,
      moveUci: oppPlayed.uci,
      ply: leak.ply,
      sideToMove: oppPlayed.sideToMove,
      note: t('analyzer.oppNote', { count: leak.occurrences }),
      arrows: [{ orig: oppPlayed.uci.slice(0, 2), dest: oppPlayed.uci.slice(2, 4), brush: 'red' }],
      isMainline: false,
      createdAt: now,
    };

    let replyNode: RepertoireNode | null = null;
    const bestReplyUci = suggestedEval?.bestMove;

    if (bestReplyUci && bestReplyUci.length >= 4) {
      const replyPlayed = tryPlayUci(
        oppPlayed.fen,
        bestReplyUci.slice(0, 2),
        bestReplyUci.slice(2, 4),
        bestReplyUci[4],
      );
      if (replyPlayed) {
        const replyNodeId = makeNodeId(rep.id, oppNodeId, replyPlayed.uci);
        replyNode = {
          id: replyNodeId,
          repertoireId: rep.id,
          parentId: oppNodeId,
          chapter: oppNode.chapter,
          fen: replyPlayed.fen,
          normalizedFen: normalizeFen(replyPlayed.fen),
          moveSan: replyPlayed.san,
          moveUci: replyPlayed.uci,
          ply: leak.ply + 1,
          sideToMove: replyPlayed.sideToMove,
          note: t('analyzer.sfReplyNote', {
            eval: formatEvalScore(suggestedEval),
            san: oppPlayed.san,
          }),
          arrows: [
            { orig: replyPlayed.uci.slice(0, 2), dest: replyPlayed.uci.slice(2, 4), brush: 'green' },
          ],
          isMainline: true,
          createdAt: now + 1,
        };
      }
    }

    await db.transaction('rw', [db.nodes, db.fsrsCards, db.repertoires], async () => {
      await db.nodes.put(oppNode);
      if (replyNode) {
        await db.nodes.put(replyNode);
        if (isTrainableNode(replyNode, rep.side)) {
          await db.fsrsCards.put(createInitialFsrsRecord(replyNode, now));
        }
      }
      await db.repertoires.update(rep.id, { updatedAt: now });
    });

    setFixToast(
      replyNode
        ? t('analyzer.toastAddedWithReply', { opp: oppPlayed.san, reply: replyNode.moveSan ?? '' })
        : t('analyzer.toastAddedOpp', { opp: oppPlayed.san }),
    );
  };

  // Preview board arrows for selected leak
  const leakBoardState = useMemo(() => {
    if (!selectedLeak) {
      return {
        fen: START_FEN,
        arrows: [] as ArrowAnnotation[],
        orientation: 'white' as Side,
        bestReplySan: null as string | null,
      };
    }

    const arrows: ArrowAnnotation[] = [
      {
        orig: selectedLeak.playedUci.slice(0, 2),
        dest: selectedLeak.playedUci.slice(2, 4),
        brush: 'red',
      },
    ];

    for (const uci of selectedLeak.expectedMovesUci) {
      if (uci.length >= 4) {
        arrows.push({ orig: uci.slice(0, 2), dest: uci.slice(2, 4), brush: 'green' });
      }
    }

    let bestReplySan: string | null = null;
    if (selectedLeak.deviator === 'opponent' && suggestedEval?.bestMove) {
      const afterOpp = tryPlayUci(
        selectedLeak.fenBefore,
        selectedLeak.playedUci.slice(0, 2),
        selectedLeak.playedUci.slice(2, 4),
        selectedLeak.playedUci[4],
      );
      if (afterOpp) {
        const reply = tryPlayUci(
          afterOpp.fen,
          suggestedEval.bestMove.slice(0, 2),
          suggestedEval.bestMove.slice(2, 4),
          suggestedEval.bestMove[4],
        );
        if (reply) bestReplySan = reply.san;
      }
    }

    return {
      fen: selectedLeak.fenBefore,
      arrows,
      orientation: selectedLeak.userColor,
      bestReplySan,
    };
  }, [selectedLeak, suggestedEval]);

  const previewOrientation: Side = flipped
    ? leakBoardState.orientation === 'white'
      ? 'black'
      : 'white'
    : leakBoardState.orientation;

  const totalWins = filteredGames.filter((g) => g.result === 'win').length;
  const totalDraws = filteredGames.filter((g) => g.result === 'draw').length;
  const totalLosses = filteredGames.filter((g) => g.result === 'loss').length;

  return (
    <div className="space-y-5">
      {/* Dual-Platform Account Fetch Panel */}
      <div className="glass-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Activity className="h-4 w-4 text-sky-300" />
              {t('analyzer.title')}
            </h2>
            <p className="text-xs text-slate-400">
              {t('analyzer.desc')}
            </p>
          </div>
          {analyzedGames.length > 0 && (
            <span className="glass-pill text-sky-200 border-sky-300/30">
              {t('analyzer.savedGames', { count: analyzedGames.length })}
            </span>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <div className="space-y-1">
            <label className="text-[11px] text-slate-400">{t('analyzer.lichessUser')}</label>
            <input
              type="text"
              value={lichessUser}
              onChange={(e) => setLichessUser(e.target.value)}
              placeholder={t('analyzer.placeholderLichess')}
              className="glass-input w-full px-3 py-2 text-xs"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] text-slate-400">{t('analyzer.chesscomUser')}</label>
            <input
              type="text"
              value={chesscomUser}
              onChange={(e) => setChesscomUser(e.target.value)}
              placeholder={t('analyzer.placeholderChesscom')}
              className="glass-input w-full px-3 py-2 text-xs"
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void runFetch(['lichess', 'chesscom'])}
              className="glass-btn glass-btn-primary px-4 py-2 text-xs h-[34px]"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              {t('analyzer.analyze')}
            </button>
            <button
              type="button"
              disabled={loading || !lichessUser.trim()}
              onClick={() => void runFetch(['lichess'])}
              className="glass-btn px-3 py-2 text-xs h-[34px]"
            >
              Lichess
            </button>
            <button
              type="button"
              disabled={loading || !chesscomUser.trim()}
              onClick={() => void runFetch(['chesscom'])}
              className="glass-btn px-3 py-2 text-xs h-[34px]"
            >
              Chess.com
            </button>
          </div>
        </div>

        {progressMsg && (
          <div className="rounded-xl bg-sky-500/12 border border-sky-400/25 px-3.5 py-2 text-xs text-sky-100 flex items-center gap-2">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />}
            {progressMsg}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-xl bg-rose-500/14 border border-rose-400/30 px-3.5 py-2 text-xs text-rose-100">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Filter & Summary Row */}
      {analyzedGames.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {(['all', 'white', 'black'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setSideFilter(f)}
                className={`glass-btn px-3 py-1.5 text-xs ${sideFilter === f ? 'glass-btn-primary' : ''}`}
              >
                {f === 'all' ? t('common.all') : f === 'white' ? `♔ ${t('common.white')}` : `♚ ${t('common.black')}`}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="glass-pill text-emerald-200 border-emerald-400/25">{totalWins} {t('common.winShort')}</span>
            <span className="glass-pill text-slate-200">{totalDraws} {t('common.drawShort')}</span>
            <span className="glass-pill text-rose-200 border-rose-400/25">{totalLosses} {t('common.lossShort')}</span>
            <span className="glass-pill text-amber-200 border-amber-400/25">
              {t('analyzer.differentLeaks', { count: recurringLeaks.length })}
            </span>
          </div>
        </div>
      )}

      {/* Recurring Leaks + Interactive Board Preview */}
      {analyzedGames.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,460px)_1fr] items-start">
          <div className="glass-panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-300" />
                {t('analyzer.topLeaks')}
              </h3>
              <span className="text-[11px] text-slate-400">
                {t('analyzer.positionsCount', { count: recurringLeaks.length })}
              </span>
            </div>

            {recurringLeaks.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                {t('analyzer.noLeaks')}
              </div>
            ) : (
              <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                {recurringLeaks.map((leak) => {
                  const active = selectedLeak?.key === leak.key;
                  return (
                    <button
                      key={leak.key}
                      type="button"
                      onClick={() => {
                        setSelectedLeakKey(leak.key);
                        setFixToast(null);
                      }}
                      className={`w-full rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                        active
                          ? 'bg-white/[0.12] border-sky-300/45 shadow-lg'
                          : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            leak.deviator === 'user'
                              ? 'bg-rose-500/20 text-rose-200 border border-rose-400/35'
                              : 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                          }`}
                        >
                          {leak.deviator === 'user' ? t('analyzer.userLeak') : t('analyzer.oppLeak')}
                        </span>
                        <span className="text-[11px] text-slate-300 font-medium">
                          {t('analyzer.gamesBreakdown', {
                            total: leak.occurrences,
                            w: leak.wins,
                            d: leak.draws,
                            l: leak.losses,
                          })}
                        </span>
                      </div>

                      <div className="mt-2 flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">
                          {leak.repertoireName} • {formatMoveNumber(leak.ply, leak.playedSan)}
                        </span>
                        {leak.expectedMovesSan.length > 0 && (
                          <span className="shrink-0 font-mono text-[11px] text-emerald-300">
                            {t('analyzer.prepLabel', { moves: leak.expectedMovesSan.join(', ') })}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400 truncate">{leak.chapter}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Interactive Board Preview + One-Click Fix */}
          <div className="space-y-4">
            {selectedLeak ? (
              <div className="glass-panel p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      {t('analyzer.firstDeviation', {
                        rep: selectedLeak.repertoireName,
                        move: formatMoveNumber(selectedLeak.ply, selectedLeak.playedSan),
                      })}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {t('analyzer.arrowLegend', {
                        played: selectedLeak.playedSan,
                        expected: selectedLeak.expectedMovesSan.join(', ') || t('analyzer.newBranch'),
                      })}
                    </p>
                  </div>
                  <a
                    href={selectedLeak.sampleGameUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="glass-btn px-2.5 py-1.5 text-[11px]"
                  >
                    {t('analyzer.sampleGame')}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <div className="flex justify-center">
                  <BoardPanel
                    className="analyzer-board-panel"
                    boardSize=""
                    fen={leakBoardState.fen}
                    orientation={previewOrientation}
                    movableColor="none"
                    autoShapes={leakBoardState.arrows}
                    onFlip={() => setFlipped((v) => !v)}
                    stockfishEnabled={stockfishEnabled}
                    engineEval={suggestedEval}
                    engineStatus={engineStatus}
                  />
                </div>

                {selectedLeak.note && (
                  <div className="rounded-xl bg-white/[0.05] border border-white/10 p-3 text-xs text-slate-300 leading-relaxed">
                    <strong className="text-sky-200">{t('analyzer.repNote')} </strong>
                    {selectedLeak.note}
                  </div>
                )}

                {selectedLeak.deviator === 'opponent' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-500/10 border border-sky-400/25 p-3 text-xs">
                    <div className="flex items-center gap-2 text-sky-100">
                      <Cpu className="h-4 w-4 text-sky-300" />
                      {suggestingEngine ? (
                        <span>{t('analyzer.sfComputing')}</span>
                      ) : leakBoardState.bestReplySan ? (
                        <span>
                          {t('analyzer.sfSuggests')}{' '}
                          <strong className="font-mono text-white">{leakBoardState.bestReplySan}</strong>{' '}
                          ({formatEvalScore(suggestedEval)})
                        </span>
                      ) : (
                        <span>{t('analyzer.sfPrompt')}</span>
                      )}
                    </div>
                    {!stockfishEnabled && (
                      <button
                        type="button"
                        onClick={() => void handleRequestEngineSuggestion()}
                        disabled={suggestingEngine}
                        className="glass-btn px-2.5 py-1 text-[11px]"
                      >
                        <RefreshCw className={`h-3 w-3 ${suggestingEngine ? 'animate-spin' : ''}`} />
                        {t('analyzer.getEngineReply')}
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleAddFixToRepertoireAndFsrs(selectedLeak)}
                    className="glass-btn glass-btn-emerald flex-1 py-2.5 text-xs"
                  >
                    <PlusCircle className="h-4 w-4" />
                    {t('analyzer.addFixBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpToTrainer(selectedLeak.repertoireId)}
                    className="glass-btn glass-btn-primary px-4 py-2.5 text-xs"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {t('analyzer.trainNow')}
                  </button>
                </div>

                {fixToast && (
                  <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-3.5 py-2 text-xs text-emerald-100">
                    {fixToast}
                  </div>
                )}
              </div>
            ) : (
              <div className="glass-panel p-8 text-center text-xs text-slate-400">
                {t('analyzer.selectLeakPrompt')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Opening-by-Opening W/D/L Table */}
      {openingStats.length > 0 && (
        <div className="glass-panel p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">{t('analyzer.openingTableTitle')}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase text-slate-400">
                  <th className="py-2 pr-3">{t('analyzer.colOpening')}</th>
                  <th className="py-2 px-2">{t('analyzer.colColor')}</th>
                  <th className="py-2 px-2 text-right">{t('analyzer.colGames')}</th>
                  <th className="py-2 px-3 w-44">{t('analyzer.colDist')}</th>
                  <th className="py-2 px-2 text-right">{t('analyzer.colScore')}</th>
                  <th className="py-2 pl-2 text-right">{t('analyzer.colLeaks')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {openingStats.slice(0, 18).map((row) => {
                  const wPct = (row.wins / row.total) * 100;
                  const dPct = (row.draws / row.total) * 100;
                  const lPct = (row.losses / row.total) * 100;
                  return (
                    <tr key={`${row.side}_${row.openingName}`} className="hover:bg-white/[0.04]">
                      <td className="py-2.5 pr-3 font-medium text-slate-100">
                        {row.eco ? <span className="mr-1.5 font-mono text-sky-300">{row.eco}</span> : null}
                        {row.openingName}
                      </td>
                      <td className="py-2.5 px-2 text-slate-300">
                        {row.side === 'white' ? `♔ ${t('common.white')}` : `♚ ${t('common.black')}`}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-slate-200">{row.total}</td>
                      <td className="py-2.5 px-3">
                        <div className="flex h-2 w-full overflow-hidden rounded-full bg-white/10">
                          <div className="bg-emerald-400" style={{ width: `${wPct}%` }} />
                          <div className="bg-slate-400" style={{ width: `${dPct}%` }} />
                          <div className="bg-rose-400" style={{ width: `${lPct}%` }} />
                        </div>
                        <div className="mt-0.5 flex justify-between text-[10px] text-slate-400 tabular-nums">
                          <span>{row.wins}{t('common.winShort')}</span>
                          <span>{row.draws}{t('common.drawShort')}</span>
                          <span>{row.losses}{t('common.lossShort')}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-semibold text-white tabular-nums">
                        {row.winRate}%
                      </td>
                      <td className="py-2.5 pl-2 text-right tabular-nums">
                        {row.leakCount > 0 ? (
                          <span className="text-amber-300 font-medium">{row.leakCount}</span>
                        ) : (
                          <span className="text-slate-500">0</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
