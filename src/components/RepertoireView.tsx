import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Key } from 'chessground/types';
import {
  Camera,
  Copy,
  FileUp,
  FolderPlus,
  GitBranch,
  Plus,
  RotateCcw,
  Save,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  db,
  type AnalyzedGame,
  type ArrowAnnotation,
  type Repertoire,
  type RepertoireNode,
  type Side,
} from '../db/database';
import {
  buildNodeIndex,
  formatLinePgn,
  formatMoveNumber,
  getChapters,
  getLineToNode,
  isTrainableNode,
  makeNodeId,
  normalizeFen,
  START_FEN,
  tryPlayUci,
  uciToSquares,
} from '../lib/chessTree';
import type { ExplorerBracket, ExplorerMove } from '../lib/explorerApi';
import { createInitialFsrsRecord } from '../lib/fsrsEngine';
import { importPgnIntoNodes } from '../lib/pgnImport';
import { soundEngine } from '../lib/sound';
import { stockfishEngine, type EngineEval, type EngineStatus } from '../lib/stockfishWorker';
import { BoardPanel } from './BoardPanel';
import { ExplorerPanel } from './ExplorerPanel';

interface RepertoireViewProps {
  repertoires: Repertoire[];
  nodes: RepertoireNode[];
  analyzedGames: AnalyzedGame[];
  lichessToken: string;
  onOpenSettings: () => void;
  stockfishEnabled: boolean;
  engineStatus: EngineStatus;
  engineReason: string | null;
  explorerBracket: ExplorerBracket;
  onExplorerBracketChange: (b: ExplorerBracket) => void;
  externalAnalysisFen?: string | null;
  onClearExternalAnalysisFen?: () => void;
  onOpenOcr?: () => void;
}

export const RepertoireView: React.FC<RepertoireViewProps> = ({
  repertoires,
  nodes,
  analyzedGames,
  lichessToken,
  onOpenSettings,
  stockfishEnabled,
  engineStatus,
  engineReason,
  explorerBracket,
  onExplorerBracketChange,
  externalAnalysisFen,
  onClearExternalAnalysisFen,
  onOpenOcr,
}) => {
  const [activeRepId, setActiveRepId] = useState<string>(repertoires[0]?.id ?? '');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeChapterFilter, setActiveChapterFilter] = useState<string>('ALL');
  const [flipped, setFlipped] = useState(false);
  const [engineEval, setEngineEval] = useState<EngineEval | null>(null);

  // Free OCR / custom FEN analysis mode
  const [analysisHistory, setAnalysisHistory] = useState<Array<{ fen: string; san?: string; uci?: string }>>([]);
  const [analysisIdx, setAnalysisIdx] = useState<number>(0);
  const isAnalysisMode = analysisHistory.length > 0;
  const activeAnalysisEntry = isAnalysisMode ? analysisHistory[analysisIdx] ?? analysisHistory[0] : null;

  const [noteDraft, setNoteDraft] = useState('');
  const [chapterDraft, setChapterDraft] = useState('');
  const [saveToast, setSaveToast] = useState<string | null>(null);

  const [pgnModalOpen, setPgnModalOpen] = useState(false);
  const [pgnText, setPgnText] = useState('');
  const [pgnChapter, setPgnChapter] = useState('');
  const [pgnMsg, setPgnMsg] = useState<string | null>(null);

  const [newRepOpen, setNewRepOpen] = useState(false);
  const [newRepName, setNewRepName] = useState('');
  const [newRepSide, setNewRepSide] = useState<Side>('white');
  const [newRepDesc, setNewRepDesc] = useState('');

  const activeRep = useMemo(
    () => repertoires.find((r) => r.id === activeRepId) ?? repertoires[0] ?? null,
    [repertoires, activeRepId],
  );

  const repNodes = useMemo(
    () => nodes.filter((n) => n.repertoireId === activeRep?.id),
    [nodes, activeRep?.id],
  );

  const index = useMemo(() => buildNodeIndex(repNodes), [repNodes]);
  const chapters = useMemo(() => getChapters(repNodes), [repNodes]);

  useEffect(() => {
    if (activeRep && activeRep.id !== activeRepId) {
      setActiveRepId(activeRep.id);
    }
  }, [activeRep, activeRepId]);

  useEffect(() => {
    if (!selectedNodeId || !index.byId.has(selectedNodeId)) {
      setSelectedNodeId(index.root?.id ?? null);
    }
  }, [selectedNodeId, index]);

  const currentNode = selectedNodeId ? (index.byId.get(selectedNodeId) ?? index.root) : index.root;
  const currentChildren = currentNode ? (index.childrenByParent.get(currentNode.id) ?? []) : [];
  const currentLine = useMemo(
    () => (currentNode ? getLineToNode(currentNode.id, index.byId) : []),
    [currentNode, index.byId],
  );

  useEffect(() => {
    setNoteDraft(currentNode?.note ?? '');
    setChapterDraft(currentNode?.chapter ?? '');
  }, [currentNode?.id, currentNode?.note, currentNode?.chapter]);

  useEffect(() => {
    if (!externalAnalysisFen) return;
    setAnalysisHistory([{ fen: externalAnalysisFen }]);
    setAnalysisIdx(0);
    setFlipped(false);
    onClearExternalAnalysisFen?.();
  }, [externalAnalysisFen, onClearExternalAnalysisFen]);

  const activeBoardFen = activeAnalysisEntry?.fen ?? currentNode?.fen ?? START_FEN;

  useEffect(() => {
    if (!stockfishEnabled) {
      setEngineEval(null);
      stockfishEngine.stopSearch();
      return;
    }
    let cancelled = false;
    void stockfishEngine.evaluate(activeBoardFen, 12, (ev) => {
      if (!cancelled) setEngineEval(ev);
    });
    return () => {
      cancelled = true;
    };
  }, [activeBoardFen, stockfishEnabled]);

  const flashToast = (msg: string) => {
    setSaveToast(msg);
    window.setTimeout(() => setSaveToast(null), 2400);
  };

  const playOrAddMove = useCallback(
    async (uci: string, customNote?: string) => {
      if (!activeRep || !currentNode) return;
      const existing = currentChildren.find((c) => c.moveUci === uci);
      if (existing) {
        soundEngine.play('move');
        setSelectedNodeId(existing.id);
        return;
      }

      const played = tryPlayUci(currentNode.fen, uci.slice(0, 2), uci.slice(2, 4), uci[4]);
      if (!played) return;

      const newNode: RepertoireNode = {
        id: makeNodeId(activeRep.id, currentNode.id, played.uci),
        repertoireId: activeRep.id,
        parentId: currentNode.id,
        chapter: currentNode.ply === 0 ? activeRep.name : currentNode.chapter,
        fen: played.fen,
        normalizedFen: normalizeFen(played.fen),
        moveSan: played.san,
        moveUci: played.uci,
        ply: currentNode.ply + 1,
        sideToMove: played.sideToMove,
        note: customNote ?? '',
        arrows: [],
        isMainline: currentChildren.length === 0,
        createdAt: Date.now(),
      };

      await db.transaction('rw', [db.nodes, db.fsrsCards, db.repertoires], async () => {
        await db.nodes.put(newNode);
        if (isTrainableNode(newNode, activeRep.side)) {
          await db.fsrsCards.put(createInitialFsrsRecord(newNode));
        }
        await db.repertoires.update(activeRep.id, { updatedAt: Date.now() });
      });

      soundEngine.play(played.isCheck ? 'check' : played.captured ? 'capture' : 'move');
      setSelectedNodeId(newNode.id);
      flashToast(`${played.san} repertuvara eklendi`);
    },
    [activeRep, currentNode, currentChildren],
  );

  const handleBoardMove = useCallback(
    (orig: Key, dest: Key) => {
      if (isAnalysisMode && activeAnalysisEntry) {
        const played = tryPlayUci(activeAnalysisEntry.fen, orig, dest);
        if (!played) return;
        const truncated = analysisHistory.slice(0, analysisIdx + 1);
        truncated.push({ fen: played.fen, san: played.san, uci: played.uci });
        setAnalysisHistory(truncated);
        setAnalysisIdx(truncated.length - 1);
        soundEngine.play(played.isCheck ? 'check' : played.captured ? 'capture' : 'move');
        return;
      }
      void playOrAddMove(`${orig}${dest}`);
    },
    [activeAnalysisEntry, analysisHistory, analysisIdx, isAnalysisMode, playOrAddMove],
  );

  const handleExplorerAdd = useCallback(
    (move: ExplorerMove) => {
      void playOrAddMove(
        move.uci,
        `Açılış Gezgini (${explorerBracket}): %${move.frequencyPct.toFixed(0)} sıklık, B:%${move.whitePct.toFixed(0)} / =:%${move.drawPct.toFixed(0)} / S:%${move.blackPct.toFixed(0)}.`,
      );
    },
    [playOrAddMove, explorerBracket],
  );

  const handleSaveNote = async () => {
    if (!currentNode) return;
    await db.nodes.update(currentNode.id, {
      note: noteDraft.trim(),
      chapter: chapterDraft.trim() || currentNode.chapter,
    });
    flashToast('Not kaydedildi');
  };

  const handleUserShapesChange = useCallback(
    async (shapes: ArrowAnnotation[]) => {
      if (!currentNode) return;
      await db.nodes.update(currentNode.id, { arrows: shapes });
    },
    [currentNode],
  );

  const handleDeleteSelectedSubtree = async () => {
    if (!currentNode || currentNode.ply === 0) return;
    const toDelete: string[] = [];
    const stack = [currentNode.id];
    while (stack.length > 0) {
      const id = stack.pop()!;
      toDelete.push(id);
      const kids = index.childrenByParent.get(id) ?? [];
      for (const k of kids) stack.push(k.id);
    }
    const parentId = currentNode.parentId;
    await db.transaction('rw', [db.nodes, db.fsrsCards], async () => {
      await db.nodes.bulkDelete(toDelete);
      await db.fsrsCards.bulkDelete(toDelete);
    });
    setSelectedNodeId(parentId);
    flashToast(`${toDelete.length} hamle silindi`);
  };

  const handleToggleMainline = async () => {
    if (!currentNode || !currentNode.parentId) return;
    const siblings = index.childrenByParent.get(currentNode.parentId) ?? [];
    await db.transaction('rw', [db.nodes], async () => {
      for (const sib of siblings) {
        await db.nodes.update(sib.id, { isMainline: sib.id === currentNode.id });
      }
    });
    flashToast(`${currentNode.moveSan} ana hat olarak işaretlendi`);
  };

  const handlePgnImport = async () => {
    if (!activeRep || !pgnText.trim()) return;
    const { newNodes, addedCount, errors } = importPgnIntoNodes(
      activeRep.id,
      pgnText,
      repNodes,
      pgnChapter,
    );

    const existingIds = new Set(repNodes.map((n) => n.id));
    const addedNodes = newNodes.filter((n) => !existingIds.has(n.id));
    const newCards = addedNodes
      .filter((n) => isTrainableNode(n, activeRep.side))
      .map((n) => createInitialFsrsRecord(n));

    await db.transaction('rw', [db.nodes, db.fsrsCards, db.repertoires], async () => {
      await db.nodes.bulkPut(newNodes);
      if (newCards.length > 0) await db.fsrsCards.bulkPut(newCards);
      await db.repertoires.update(activeRep.id, { updatedAt: Date.now() });
    });

    if (errors.length > 0) {
      setPgnMsg(`${addedCount} yeni düğüm eklendi. Uyarı: ${errors[0]}`);
    } else {
      setPgnMsg(`${addedCount} yeni hamle ve ${newCards.length} FSRS kartı eklendi!`);
      setPgnText('');
    }
  };

  const handleCreateRepertoire = async () => {
    const name = newRepName.trim();
    if (!name) return;
    const id = `rep-custom-${Date.now()}`;
    const now = Date.now();
    const rootNode: RepertoireNode = {
      id: makeNodeId(id, null, null),
      repertoireId: id,
      parentId: null,
      chapter: name,
      fen: START_FEN,
      normalizedFen: normalizeFen(START_FEN),
      moveSan: null,
      moveUci: null,
      ply: 0,
      sideToMove: 'w',
      note: newRepDesc.trim() || `${name} repertuvar başlangıcı.`,
      arrows: [],
      isMainline: true,
      createdAt: now,
    };

    await db.transaction('rw', [db.repertoires, db.nodes], async () => {
      await db.repertoires.put({
        id,
        name,
        side: newRepSide,
        description: newRepDesc.trim() || 'Özel kullanıcı repertuvarı.',
        accent: newRepSide === 'white' ? '#38bdf8' : '#f472b6',
        isStarter: false,
        createdAt: now,
        updatedAt: now,
      });
      await db.nodes.put(rootNode);
    });

    setActiveRepId(id);
    setSelectedNodeId(rootNode.id);
    setActiveChapterFilter('ALL');
    setNewRepName('');
    setNewRepDesc('');
    setNewRepOpen(false);
    flashToast(`"${name}" oluşturuldu`);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (e.key === 'ArrowLeft' && currentNode?.parentId) {
        e.preventDefault();
        setSelectedNodeId(currentNode.parentId);
      } else if (e.key === 'ArrowRight' && currentChildren.length > 0) {
        e.preventDefault();
        setSelectedNodeId(currentChildren[0].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentNode, currentChildren]);

  const naturalOrientation: Side = activeRep?.side ?? 'white';
  const boardOrientation: Side = flipped
    ? naturalOrientation === 'white'
      ? 'black'
      : 'white'
    : naturalOrientation;

  const existingChildUcis = useMemo(
    () => new Set(currentChildren.map((c) => c.moveUci ?? '')),
    [currentChildren],
  );

  // Build clean, compact variation rows grouped by chapter (each chapter = one clean clickable line!)
  const variationLines = useMemo(() => {
    const chapterList = activeChapterFilter === 'ALL' ? chapters : [activeChapterFilter];
    return chapterList
      .map((chap) => {
        const chapNodes = repNodes
          .filter((n) => n.chapter === chap && n.ply > 0)
          .sort((a, b) => b.ply - a.ply);
        if (chapNodes.length === 0) return null;
        const leaf = chapNodes[0];
        const path = getLineToNode(leaf.id, index.byId).filter((n) => n.ply > 0);
        return { chapter: chap, path };
      })
      .filter((x): x is { chapter: string; path: RepertoireNode[] } => x !== null);
  }, [chapters, activeChapterFilter, repNodes, index.byId]);

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="glass-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {repertoires.map((rep) => (
            <button
              key={rep.id}
              type="button"
              onClick={() => {
                setActiveRepId(rep.id);
                setSelectedNodeId(null);
                setActiveChapterFilter('ALL');
              }}
              className={`glass-btn px-3.5 py-2 text-sm ${
                activeRep?.id === rep.id ? 'glass-btn-primary' : ''
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: rep.accent }} />
              {rep.name}
              <span className="text-xs opacity-70">({rep.side === 'white' ? 'B' : 'S'})</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenOcr && (
            <button
              type="button"
              onClick={onOpenOcr}
              className="glass-btn px-3.5 py-2 text-xs text-emerald-200 border-emerald-400/30"
            >
              <Camera className="h-4 w-4" />
              Fotoğraftan Tara (OCR)
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setPgnMsg(null);
              setPgnModalOpen(true);
            }}
            className="glass-btn px-3.5 py-2 text-xs"
          >
            <FileUp className="h-4 w-4 text-sky-300" />
            PGN İçe Aktar
          </button>
          <button
            type="button"
            onClick={() => setNewRepOpen(true)}
            className="glass-btn glass-btn-emerald px-3.5 py-2 text-xs"
          >
            <FolderPlus className="h-4 w-4" />
            Yeni Repertuvar
          </button>
        </div>
      </div>

      {/* OCR Free Analysis Mode Banner */}
      {isAnalysisMode && activeAnalysisEntry && (
        <div className="glass-panel-soft border-emerald-400/30 bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs font-semibold text-emerald-200">
              📸 OCR Analiz Modu — Canlı Stockfish Değerlendirmesi
            </div>
            <div className="font-mono text-[11px] text-slate-300 truncate max-w-[680px]">
              {activeAnalysisEntry.fen}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(activeAnalysisEntry.fen);
                flashToast('FEN kopyalandı');
              }}
              className="glass-btn px-3 py-1.5 text-xs"
            >
              <Copy className="h-3.5 w-3.5" />
              FEN Kopyala
            </button>
            <button
              type="button"
              onClick={() => {
                setAnalysisHistory([]);
                setAnalysisIdx(0);
              }}
              className="glass-btn glass-btn-primary px-3 py-1.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Repertuvara Dön
            </button>
          </div>
        </div>
      )}

      {/* Main Full-Viewport Grid: Large Board + Clean Right Workbench */}
      <div className="repertoire-view-grid">
        <div className="min-w-0 space-y-4">
          <div className="flex justify-center">
            <BoardPanel
              className="repertoire-board-panel"
              boardSize=""
              fen={activeBoardFen}
              orientation={boardOrientation}
              movableColor="both"
              lastMove={uciToSquares(isAnalysisMode ? activeAnalysisEntry?.uci : currentNode?.moveUci)}
              userShapes={isAnalysisMode ? [] : (currentNode?.arrows ?? [])}
              drawableEnabled
              onMove={handleBoardMove}
              onUserShapesChange={isAnalysisMode ? undefined : handleUserShapesChange}
              onFlip={() => setFlipped((v) => !v)}
              onPrev={() => {
                if (isAnalysisMode) {
                  if (analysisIdx > 0) setAnalysisIdx((i) => i - 1);
                } else if (currentNode?.parentId) {
                  setSelectedNodeId(currentNode.parentId);
                }
              }}
              onNext={() => {
                if (isAnalysisMode) {
                  if (analysisIdx < analysisHistory.length - 1) setAnalysisIdx((i) => i + 1);
                } else if (currentChildren[0]) {
                  setSelectedNodeId(currentChildren[0].id);
                }
              }}
              canPrev={isAnalysisMode ? analysisIdx > 0 : Boolean(currentNode?.parentId)}
              canNext={isAnalysisMode ? analysisIdx < analysisHistory.length - 1 : currentChildren.length > 0}
              stockfishEnabled={stockfishEnabled}
              engineEval={engineEval}
              engineStatus={engineStatus}
              engineReason={engineReason}
              footerExtra={
                <span className="text-xs text-slate-400">
                  {isAnalysisMode ? 'Serbest analiz: tahtada hamle deneyebilirsiniz' : 'Sağ tıkla ok çiz (otomatik kaydolur)'}
                </span>
              }
            />
          </div>

          <ExplorerPanel
            fen={activeBoardFen}
            bracket={explorerBracket}
            onBracketChange={onExplorerBracketChange}
            existingChildUcis={existingChildUcis}
            lichessToken={lichessToken}
            analyzedGames={analyzedGames}
            onOpenSettings={onOpenSettings}
            onPreviewMove={(uci) => void playOrAddMove(uci)}
            onAddMoveToRepertoire={handleExplorerAdd}
          />
        </div>

        {/* Right Column: Compact Variation List + Selected Node Inspector */}
        <div className="min-w-0 space-y-4">
          {/* Compact Variation List (No per-row Delete clutter!) */}
          <div className="glass-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-sky-300" />
                <h3 className="text-base font-semibold text-white">Varyantlar</h3>
                <span className="text-xs text-slate-400">({variationLines.length} hat)</span>
              </div>
              {chapters.length > 1 && (
                <select
                  value={activeChapterFilter}
                  onChange={(e) => setActiveChapterFilter(e.target.value)}
                  className="glass-input px-2.5 py-1.5 text-xs max-w-[210px]"
                  aria-label="Varyant filtresi"
                >
                  <option value="ALL">Tüm Hatlar</option>
                  {chapters.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
              {variationLines.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-400">
                  Henüz hamle yok. Tahtada hamle oynayarak repertuvarınızı oluşturun.
                </p>
              ) : (
                variationLines.map(({ chapter, path }) => (
                  <div
                    key={chapter}
                    className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3 space-y-2"
                  >
                    <div className="text-xs font-semibold text-sky-200">{chapter}</div>
                    <div className="flex flex-wrap gap-1">
                      {path.map((node) => {
                        const selected = node.id === currentNode?.id;
                        return (
                          <button
                            key={node.id}
                            type="button"
                            onClick={() => {
                              setSelectedNodeId(node.id);
                              soundEngine.play('move');
                            }}
                            className={`rounded-lg px-2 py-1 font-mono text-xs transition cursor-pointer ${
                              selected
                                ? 'bg-sky-400/30 text-white border border-sky-300/60 font-semibold'
                                : 'bg-white/[0.05] text-slate-200 hover:bg-white/[0.12] border border-transparent'
                            }`}
                          >
                            {formatMoveNumber(node.ply, node.moveSan ?? '')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Direct Continuations from Current Node */}
            {currentChildren.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2.5">
                <span className="text-xs text-slate-400 mr-1">Sonraki hamleler:</span>
                {currentChildren.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => {
                      setSelectedNodeId(child.id);
                      soundEngine.play('move');
                    }}
                    className="glass-btn px-2.5 py-1 text-xs font-mono"
                  >
                    {child.moveSan}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Selected Move Node Inspector (Edit / Note / Delete ONLY here!) */}
          <div className="glass-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs uppercase tracking-wider text-slate-400">Seçili Hamle</span>
                <h3 className="text-lg font-semibold text-white">
                  {currentNode?.ply === 0
                    ? `${activeRep?.name} — Başlangıç`
                    : formatMoveNumber(currentNode?.ply ?? 0, currentNode?.moveSan ?? '')}
                </h3>
              </div>

              {currentNode && currentNode.ply > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleMainline()}
                    className={`glass-btn px-3 py-1.5 text-xs ${
                      currentNode.isMainline ? 'text-amber-200 border-amber-300/40' : ''
                    }`}
                  >
                    <Star className="h-3.5 w-3.5" />
                    Ana Hat
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSelectedSubtree()}
                    className="glass-btn px-3 py-1.5 text-xs text-rose-200 border-rose-400/35"
                    title="Seçili hamleyi ve devamını sil"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Seçiliyi Sil
                  </button>
                </div>
              )}
            </div>

            {currentLine.length > 1 && (
              <div className="rounded-xl bg-black/35 border border-white/10 px-3 py-2 font-mono text-xs text-slate-300">
                {formatLinePgn(currentLine)}
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-400">Bölüm / Varyant Adı</label>
              <input
                type="text"
                value={chapterDraft}
                onChange={(e) => setChapterDraft(e.target.value)}
                placeholder="Örn: Trompowsky vs 2...Ne4"
                className="glass-input w-full px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-400">
                Stratejik &quot;Neden?&quot; Notu
              </label>
              <textarea
                rows={4}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Bu hamlenin amacını ve stratejik planını yazın..."
                className="glass-input w-full resize-none px-3 py-2.5 text-sm leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleSaveNote()}
                className="glass-btn glass-btn-primary px-4 py-2 text-sm"
              >
                <Save className="h-4 w-4" />
                Notu Kaydet
              </button>
              {saveToast && <span className="text-sm font-medium text-emerald-300">{saveToast}</span>}
            </div>
          </div>
        </div>
      </div>

      {/* PGN Import Modal */}
      {pgnModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
          onClick={() => setPgnModalOpen(false)}
        >
          <div className="glass-panel w-full max-w-xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-white">
                  PGN / Lichess Study İçe Aktar — {activeRep?.name}
                </h2>
                <p className="text-xs text-slate-400">
                  Parantezli varyantları, yorumları ve [%cal] oklarını destekler.
                </p>
              </div>
              <button type="button" onClick={() => setPgnModalOpen(false)} className="glass-btn p-2">
                <X className="h-4 w-4" />
              </button>
            </div>

            <input
              type="text"
              value={pgnChapter}
              onChange={(e) => setPgnChapter(e.target.value)}
              placeholder="Bölüm adı (opsiyonel)"
              className="glass-input w-full px-3 py-2 text-sm"
            />

            <textarea
              rows={8}
              value={pgnText}
              onChange={(e) => setPgnText(e.target.value)}
              placeholder="1. d4 Nf6 2. Bg5 Ne4 3. Bf4 c5 (3... d5 4. e3) 4. f3 Qa5+ 5. c3 Nf6 6. d5"
              className="glass-input w-full font-mono px-3 py-2 text-xs"
            />

            {pgnMsg && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-3 py-2 text-xs text-emerald-100">
                {pgnMsg}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPgnModalOpen(false)} className="glass-btn px-4 py-2 text-xs">
                Kapat
              </button>
              <button
                type="button"
                onClick={() => void handlePgnImport()}
                className="glass-btn glass-btn-primary px-4 py-2 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Repertuvara Ekle
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Repertoire Modal */}
      {newRepOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
          onClick={() => setNewRepOpen(false)}
        >
          <div className="glass-panel w-full max-w-md p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Yeni Repertuvar Oluştur</h2>
              <button type="button" onClick={() => setNewRepOpen(false)} className="glass-btn p-2">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <input
                type="text"
                value={newRepName}
                onChange={(e) => setNewRepName(e.target.value)}
                placeholder="Örn: Sicilya Najdorf veya Şah-Hint"
                className="glass-input w-full px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewRepSide('white')}
                  className={`glass-btn py-2 text-sm ${newRepSide === 'white' ? 'glass-btn-primary' : ''}`}
                >
                  ♔ Beyaz
                </button>
                <button
                  type="button"
                  onClick={() => setNewRepSide('black')}
                  className={`glass-btn py-2 text-sm ${newRepSide === 'black' ? 'glass-btn-primary' : ''}`}
                >
                  ♚ Siyah
                </button>
              </div>
              <textarea
                rows={3}
                value={newRepDesc}
                onChange={(e) => setNewRepDesc(e.target.value)}
                placeholder="Kısa açıklama (opsiyonel)"
                className="glass-input w-full px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewRepOpen(false)} className="glass-btn px-4 py-2 text-xs">
                İptal
              </button>
              <button
                type="button"
                onClick={() => void handleCreateRepertoire()}
                className="glass-btn glass-btn-emerald px-4 py-2 text-xs"
              >
                Oluştur
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
