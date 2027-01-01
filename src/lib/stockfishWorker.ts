import { Chess } from 'chess.js';

export interface EngineEval {
  depth: number;
  cp: number | null; // White perspective centipawns
  mate: number | null; // White perspective mate in N (positive = White mates)
  bestMove: string | null; // UCI e.g. e2e4
  pv: string[];
}

export interface MultiPvLine {
  multipv: number;
  depth: number;
  cp: number | null; // White perspective centipawns
  mate: number | null; // White perspective mate in N
  move: string; // UCI
  pv: string[];
}

export interface CandidateMoveEval {
  move: string; // UCI
  scoreCp: number | null; // White perspective centipawns
  mate: number | null; // White perspective mate in N
  depth: number;
  pv: string[];
}

export interface BotEngineAdapter {
  setStrength(elo: number | null, skillLevelOverride?: number): Promise<void>;
  evaluate(fen: string, depth?: number, onUpdate?: (ev: EngineEval) => void): Promise<EngineEval | null>;
  analyzeMultiPV(fen: string, depth?: number, multiPv?: number): Promise<MultiPvLine[]>;
  evaluateCandidateMoves(fen: string, uciMoves: string[], depth?: number): Promise<CandidateMoveEval[]>;
  resetMultiPv?(): void;
}

export type EngineStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

export const BOT_MIN_ELO = 400;
export const BOT_MAX_ELO = 2800;
export const UCI_ELO_THRESHOLD = 1350;

/**
 * Pure helper mapping target Elo (or null for full strength) to UCI commands.
 * Classic Stockfish UCI_Elo floors around ~1320, so >= 1350 uses UCI_LimitStrength + UCI_Elo,
 * while 400..1349 uses Skill Level 0..8 (paired with MultiPV/depth/cp-band calibration in sacrificeBot).
 */
export function computeStockfishStrengthCommands(
  elo: number | null,
  skillLevelOverride?: number,
): string[] {
  if (elo === null) {
    return [
      'setoption name UCI_LimitStrength value false',
      'setoption name Skill Level value 20',
    ];
  }

  const clamped = Math.round(Math.min(BOT_MAX_ELO, Math.max(BOT_MIN_ELO, elo)));

  if (clamped >= UCI_ELO_THRESHOLD) {
    return [
      'setoption name Skill Level value 20',
      'setoption name UCI_LimitStrength value true',
      `setoption name UCI_Elo value ${clamped}`,
    ];
  }

  const t = (clamped - BOT_MIN_ELO) / (UCI_ELO_THRESHOLD - 1 - BOT_MIN_ELO);
  const computedSkill = Math.max(0, Math.min(8, Math.round(t * 8)));
  const skill =
    typeof skillLevelOverride === 'number'
      ? Math.max(0, Math.min(8, Math.round(skillLevelOverride)))
      : computedSkill;

  return [
    'setoption name UCI_LimitStrength value false',
    `setoption name Skill Level value ${skill}`,
  ];
}

interface PendingSearch {
  id: number;
  fen: string;
  depth: number;
  multiPv: number;
  searchMoves?: string[];
  turnIsBlack: boolean;
  onUpdate?: (ev: EngineEval) => void;
  resolveSingle?: (ev: EngineEval | null) => void;
  resolveMulti?: (lines: MultiPvLine[]) => void;
  latest: EngineEval;
  multiLines: Map<number, MultiPvLine>;
}

interface EngineTransport {
  postMessage: (cmd: string) => void;
  terminate: () => void;
}

interface DesktopStockfishBridge {
  start: () => Promise<{ ok: boolean; error?: string }>;
  send: (cmd: string) => void;
  stop: () => void;
  onMessage: (cb: (line: string) => void) => () => void;
}

interface DesktopClipboardBridge {
  readImageDataUrl: () => Promise<string | null>;
}

declare global {
  interface Window {
    myChessCoachDesktop?: {
      isElectron: boolean;
      stockfish?: DesktopStockfishBridge;
      clipboard?: DesktopClipboardBridge;
    };
  }
}

class StockfishManager implements BotEngineAdapter {
  private transport: EngineTransport | null = null;
  private status: EngineStatus = 'idle';
  private errorReason: string | null = null;
  private initPromise: Promise<boolean> | null = null;
  private searchCounter = 0;
  private activeSearch: PendingSearch | null = null;
  private queuedSearch: PendingSearch | null = null;
  private waitingForReady = false;
  private currentMultiPv = 1;
  private currentStrengthElo: number | null = null;
  private currentSkillOverride: number | undefined = undefined;
  private pendingOptionCommands: string[] = [];
  private statusListeners = new Set<(status: EngineStatus, reason: string | null) => void>();

  public getStatus(): { status: EngineStatus; reason: string | null } {
    return { status: this.status, reason: this.errorReason };
  }

  public getStrength(): number | null {
    return this.currentStrengthElo;
  }

  public subscribeStatus(cb: (status: EngineStatus, reason: string | null) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.status, this.errorReason);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  private setStatus(status: EngineStatus, reason: string | null = null) {
    this.status = status;
    this.errorReason = reason;
    for (const cb of this.statusListeners) {
      cb(status, reason);
    }
  }

  public async init(): Promise<boolean> {
    if (this.status === 'ready' && this.transport) return true;
    if (this.initPromise) return this.initPromise;

    this.setStatus('loading', null);

    this.initPromise = new Promise<boolean>((resolve) => {
      if (typeof window === 'undefined') {
        this.setStatus('unavailable', 'Tarayıcı ortamı bulunamadı.');
        this.initPromise = null;
        resolve(false);
        return;
      }

      let settled = false;
      let uciOkReceived = false;

      const finish = (ok: boolean, reason: string | null = null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (!ok) {
          this.terminateTransport();
          this.setStatus('unavailable', reason ?? 'Stockfish motoru başlatılamadı.');
          this.initPromise = null;
        } else {
          this.setStatus('ready', null);
        }
        resolve(ok);
      };

      const timeout = window.setTimeout(() => {
        finish(false, 'Stockfish UCI yanıtı zaman aşımına uğradı (uciok/readyok alınamadı).');
      }, 15000);

      const handleRawData = (raw: unknown) => {
        const text = typeof raw === 'string' ? raw : String(raw ?? '');
        for (const rawLine of text.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;

          if (line === 'uciok' && !uciOkReceived) {
            uciOkReceived = true;
            this.transport?.postMessage('setoption name Hash value 16');
            this.transport?.postMessage('setoption name MultiPV value 1');
            this.currentMultiPv = 1;
            const strengthCmds = computeStockfishStrengthCommands(
              this.currentStrengthElo,
              this.currentSkillOverride,
            );
            for (const cmd of strengthCmds) {
              this.transport?.postMessage(cmd);
            }
            this.transport?.postMessage('isready');
            continue;
          }

          if (line === 'readyok') {
            if (!settled) {
              finish(true, null);
            } else if (this.waitingForReady) {
              this.waitingForReady = false;
              this.flushPendingOptionsAndSearch();
            }
            continue;
          }

          this.handleEngineLine(line);
        }
      };

      const spawnWebWorker = () => {
        if (typeof Worker === 'undefined') {
          finish(false, 'Web Worker desteklenmiyor.');
          return;
        }
        try {
          const workerUrl = new URL('./stockfish/stockfish.js', window.location.href);
          const worker = new Worker(workerUrl);

          this.transport = {
            postMessage: (cmd: string) => worker.postMessage(cmd),
            terminate: () => worker.terminate(),
          };

          worker.onerror = (ev) => {
            const detail = ev.message ? ` (${ev.message})` : '';
            finish(false, `Stockfish Worker hatası${detail} — URL: ${workerUrl.href}`);
          };

          worker.onmessage = (event: MessageEvent<unknown>) => {
            handleRawData(event.data);
          };

          worker.postMessage('uci');
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          finish(false, `Stockfish Worker oluşturulamadı: ${detail}`);
        }
      };

      const ipcBridge = window.myChessCoachDesktop?.stockfish;
      if (ipcBridge && window.location.protocol === 'file:') {
        void ipcBridge
          .start()
          .then((res) => {
            if (!res.ok) {
              finish(false, res.error ?? 'Masaüstü Stockfish köprüsü başlatılamadı.');
              return;
            }
            const unsub = ipcBridge.onMessage((line) => handleRawData(line));
            this.transport = {
              postMessage: (cmd: string) => ipcBridge.send(cmd),
              terminate: () => {
                unsub();
                ipcBridge.stop();
              },
            };
            ipcBridge.send('uci');
          })
          .catch((err) => {
            finish(false, `Electron Stockfish IPC hatası: ${err instanceof Error ? err.message : String(err)}`);
          });
      } else {
        spawnWebWorker();
      }
    });

    return this.initPromise;
  }

  public async setStrength(elo: number | null, skillLevelOverride?: number): Promise<void> {
    this.currentStrengthElo =
      elo === null ? null : Math.round(Math.min(BOT_MAX_ELO, Math.max(BOT_MIN_ELO, elo)));
    this.currentSkillOverride = skillLevelOverride;

    const cmds = computeStockfishStrengthCommands(this.currentStrengthElo, skillLevelOverride);
    if (!this.transport || this.status !== 'ready') {
      const ok = await this.init();
      if (!ok || !this.transport) return;
    }

    if (this.activeSearch || this.waitingForReady) {
      this.pendingOptionCommands.push(...cmds);
    } else {
      for (const cmd of cmds) {
        this.transport.postMessage(cmd);
      }
    }
  }

  private flushPendingOptionsAndSearch() {
    if (!this.transport || this.status !== 'ready') return;

    if (this.pendingOptionCommands.length > 0) {
      for (const cmd of this.pendingOptionCommands) {
        this.transport.postMessage(cmd);
        if (cmd === 'setoption name MultiPV value 1') {
          this.currentMultiPv = 1;
        }
      }
      this.pendingOptionCommands = [];
    }

    if (!this.queuedSearch) return;
    const next = this.queuedSearch;
    this.queuedSearch = null;
    this.startJobNow(next);
  }

  private startJobNow(job: PendingSearch) {
    if (!this.transport) return;
    if (this.currentMultiPv !== job.multiPv) {
      this.transport.postMessage(`setoption name MultiPV value ${job.multiPv}`);
      this.currentMultiPv = job.multiPv;
    }
    this.activeSearch = job;
    this.transport.postMessage(`position fen ${job.fen}`);
    if (job.searchMoves && job.searchMoves.length > 0) {
      this.transport.postMessage(`go depth ${job.depth} searchmoves ${job.searchMoves.join(' ')}`);
    } else {
      this.transport.postMessage(`go depth ${job.depth}`);
    }
  }

  private handleEngineLine(line: string) {
    const search = this.activeSearch;
    if (!search || this.waitingForReady) return;

    if (line.startsWith('info ') && line.includes(' score ')) {
      const depthMatch = line.match(/\bdepth\s+(\d+)/);
      const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
      const cpMatch = line.match(/\bscore\s+cp\s+(-?\d+)/);
      const mateMatch = line.match(/\bscore\s+mate\s+(-?\d+)/);
      const pvMatch = line.match(/\bpv\s+(.+)$/);

      const sign = search.turnIsBlack ? -1 : 1;
      const depth = depthMatch ? Number(depthMatch[1]) : search.latest.depth;
      const multipv = multipvMatch ? Number(multipvMatch[1]) : 1;
      const cp = cpMatch ? Number(cpMatch[1]) * sign : null;
      const mate = mateMatch ? Number(mateMatch[1]) * sign : null;
      const pv = pvMatch ? pvMatch[1].trim().split(/\s+/) : [];

      if (pv.length > 0) {
        const prev = search.multiLines.get(multipv);
        if (!prev || depth >= prev.depth) {
          search.multiLines.set(multipv, {
            multipv,
            depth,
            cp,
            mate,
            move: pv[0],
            pv,
          });
        }
      }

      if (multipv === 1) {
        search.latest = {
          depth,
          cp,
          mate,
          bestMove: pv[0] ?? search.latest.bestMove,
          pv: pv.length > 0 ? pv : search.latest.pv,
        };
        search.onUpdate?.({ ...search.latest });
      }
      return;
    }

    if (line.startsWith('bestmove ')) {
      const parts = line.split(/\s+/);
      const best = parts[1] && parts[1] !== '(none)' ? parts[1] : search.latest.bestMove;
      const finalEval: EngineEval = {
        ...search.latest,
        bestMove: best,
      };
      const sortedMulti = Array.from(search.multiLines.values()).sort(
        (a, b) => a.multipv - b.multipv,
      );
      if (sortedMulti.length === 0 && best) {
        sortedMulti.push({
          multipv: 1,
          depth: finalEval.depth,
          cp: finalEval.cp,
          mate: finalEval.mate,
          move: best,
          pv: finalEval.pv.length > 0 ? finalEval.pv : [best],
        });
      }

      this.activeSearch = null;
      search.onUpdate?.(finalEval);
      search.resolveSingle?.(finalEval);
      search.resolveMulti?.(sortedMulti);
    }
  }

  private cancelInFlight() {
    if (this.queuedSearch) {
      const q = this.queuedSearch;
      this.queuedSearch = null;
      q.resolveSingle?.(null);
      q.resolveMulti?.([]);
    }
    if (this.activeSearch) {
      const pending = this.activeSearch;
      this.activeSearch = null;
      pending.resolveSingle?.(pending.latest.bestMove ? pending.latest : null);
      pending.resolveMulti?.(
        Array.from(pending.multiLines.values()).sort((a, b) => a.multipv - b.multipv),
      );
      if (this.transport && this.status === 'ready') {
        this.waitingForReady = true;
        this.transport.postMessage('stop');
        this.transport.postMessage('isready');
      }
    }
  }

  public stopSearch() {
    this.cancelInFlight();
  }

  public async evaluate(
    fen: string,
    depth = 12,
    onUpdate?: (ev: EngineEval) => void,
  ): Promise<EngineEval | null> {
    const ok = await this.init();
    if (!ok || !this.transport) return null;

    this.cancelInFlight();

    const searchId = ++this.searchCounter;
    const turnIsBlack = fen.split(/\s+/)[1] === 'b';

    return new Promise<EngineEval | null>((resolve) => {
      const job: PendingSearch = {
        id: searchId,
        fen,
        depth,
        multiPv: 1,
        turnIsBlack,
        onUpdate,
        resolveSingle: resolve,
        latest: { depth: 0, cp: 0, mate: null, bestMove: null, pv: [] },
        multiLines: new Map(),
      };

      if (this.waitingForReady) {
        this.queuedSearch = job;
      } else {
        if (this.pendingOptionCommands.length > 0) {
          for (const cmd of this.pendingOptionCommands) {
            this.transport!.postMessage(cmd);
          }
          this.pendingOptionCommands = [];
        }
        this.startJobNow(job);
      }
    });
  }

  public async evaluateMultiPv(
    fen: string,
    depth = 10,
    multiPv = 4,
  ): Promise<MultiPvLine[]> {
    const ok = await this.init();
    if (!ok || !this.transport) return [];

    this.cancelInFlight();

    const clampedPv = Math.max(1, Math.min(16, Math.round(multiPv)));
    const searchId = ++this.searchCounter;
    const turnIsBlack = fen.split(/\s+/)[1] === 'b';

    return new Promise<MultiPvLine[]>((resolve) => {
      const job: PendingSearch = {
        id: searchId,
        fen,
        depth,
        multiPv: clampedPv,
        turnIsBlack,
        resolveMulti: resolve,
        latest: { depth: 0, cp: 0, mate: null, bestMove: null, pv: [] },
        multiLines: new Map(),
      };

      if (this.waitingForReady) {
        this.queuedSearch = job;
      } else {
        if (this.pendingOptionCommands.length > 0) {
          for (const cmd of this.pendingOptionCommands) {
            this.transport!.postMessage(cmd);
          }
          this.pendingOptionCommands = [];
        }
        this.startJobNow(job);
      }
    });
  }

  public async analyzeMultiPV(
    fen: string,
    depth = 8,
    multiPv = 10,
  ): Promise<MultiPvLine[]> {
    return this.evaluateMultiPv(fen, depth, multiPv);
  }

  public async evaluateSpecificMoves(
    fen: string,
    uciMoves: string[],
    depth = 9,
  ): Promise<MultiPvLine[]> {
    const uniqueMoves = Array.from(
      new Set(uciMoves.map((m) => m.trim().toLowerCase()).filter((m) => m.length >= 4)),
    );
    if (uniqueMoves.length === 0) return [];

    const ok = await this.init();
    if (!ok || !this.transport) return [];

    this.cancelInFlight();

    const clampedPv = Math.max(1, Math.min(16, uniqueMoves.length));
    const searchId = ++this.searchCounter;
    const turnIsBlack = fen.split(/\s+/)[1] === 'b';

    return new Promise<MultiPvLine[]>((resolve) => {
      const job: PendingSearch = {
        id: searchId,
        fen,
        depth,
        multiPv: clampedPv,
        searchMoves: uniqueMoves,
        turnIsBlack,
        resolveMulti: resolve,
        latest: { depth: 0, cp: 0, mate: null, bestMove: null, pv: [] },
        multiLines: new Map(),
      };

      if (this.waitingForReady) {
        this.queuedSearch = job;
      } else {
        if (this.pendingOptionCommands.length > 0) {
          for (const cmd of this.pendingOptionCommands) {
            this.transport!.postMessage(cmd);
          }
          this.pendingOptionCommands = [];
        }
        this.startJobNow(job);
      }
    });
  }

  public resetMultiPv(): void {
    if (!this.transport || this.status !== 'ready') return;
    if (this.currentMultiPv === 1) return;
    if (!this.activeSearch && !this.waitingForReady) {
      this.transport.postMessage('setoption name MultiPV value 1');
      this.currentMultiPv = 1;
    } else {
      this.pendingOptionCommands.push('setoption name MultiPV value 1');
    }
  }

  public async evaluateCandidateMoves(
    fen: string,
    uciMoves: string[],
    depth = 9,
  ): Promise<CandidateMoveEval[]> {
    const uniqueMoves = Array.from(
      new Set(uciMoves.map((m) => m.trim().toLowerCase()).filter((m) => m.length >= 4)),
    );
    if (uniqueMoves.length === 0) return [];

    const results = new Map<string, CandidateMoveEval>();

    try {
      const batchLines = await this.evaluateSpecificMoves(fen, uniqueMoves, depth);
      for (const line of batchLines) {
        const key = line.move.trim().toLowerCase();
        if (!key || results.has(key)) continue;
        results.set(key, {
          move: key,
          scoreCp: line.cp,
          mate: line.mate,
          depth: line.depth,
          pv: line.pv.length > 0 ? line.pv : [key],
        });
      }

      // Fallback sequential single-PV check for any candidate omitted from the MultiPV searchmoves pass
      const missing = uniqueMoves.filter((m) => !results.has(m));
      for (const mv of missing) {
        const single = await this.evaluateSpecificMoves(fen, [mv], depth);
        const hit = single.find((l) => l.move.trim().toLowerCase() === mv) ?? single[0];
        if (hit) {
          results.set(mv, {
            move: mv,
            scoreCp: hit.cp,
            mate: hit.mate,
            depth: hit.depth,
            pv: hit.pv.length > 0 ? hit.pv : [mv],
          });
        }
      }
    } finally {
      this.resetMultiPv();
    }

    return uniqueMoves
      .map((m) => results.get(m))
      .filter((item): item is CandidateMoveEval => item !== undefined);
  }

  public async compareMoveTolerance(
    fenBefore: string,
    playedUci: string,
    expectedUci: string,
    userSide: 'white' | 'black',
    thresholdCp = 35,
  ): Promise<{ withinTolerance: boolean; diffCp: number | null }> {
    const ok = await this.init();
    if (!ok) return { withinTolerance: false, diffCp: null };

    const evalAfterMove = async (uci: string): Promise<number | null> => {
      const chess = new Chess(fenBefore);
      try {
        const res = chess.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: (uci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? undefined,
        });
        if (!res) return null;
      } catch {
        return null;
      }
      const ev = await this.evaluate(chess.fen(), 9);
      if (!ev) return null;
      if (ev.mate !== null) return ev.mate > 0 ? 10000 : -10000;
      return ev.cp;
    };

    const expectedCp = await evalAfterMove(expectedUci);
    const playedCp = await evalAfterMove(playedUci);

    if (expectedCp === null || playedCp === null) {
      return { withinTolerance: false, diffCp: null };
    }

    const lossCp = userSide === 'white' ? expectedCp - playedCp : playedCp - expectedCp;
    return {
      withinTolerance: lossCp <= thresholdCp,
      diffCp: Math.round(lossCp),
    };
  }

  private terminateTransport() {
    if (this.transport) {
      this.transport.terminate();
      this.transport = null;
    }
    this.waitingForReady = false;
    this.activeSearch = null;
    this.queuedSearch = null;
    this.pendingOptionCommands = [];
    this.currentMultiPv = 1;
  }

  public dispose() {
    this.stopSearch();
    this.terminateTransport();
    this.initPromise = null;
    this.setStatus('idle', null);
  }
}

export const stockfishEngine = new StockfishManager();

export function formatEvalScore(ev: EngineEval | null): string {
  if (!ev) return '0.00';
  if (ev.mate !== null) {
    return `${ev.mate > 0 ? '+' : '-'}M${Math.abs(ev.mate)}`;
  }
  if (ev.cp === null) return '0.00';
  const pawns = ev.cp / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`;
}
