import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { Chess } from 'chess.js';
import {
  chooseSacrificeBotMove,
  createInitialLockInState,
  scoreToBotPerspectiveCp,
  type BotEngineAdapter,
  type LockInStateBySide,
} from '../src/lib/sacrificeBot';
import {
  computeStockfishStrengthCommands,
  type CandidateMoveEval,
  type EngineEval,
  type MultiPvLine,
} from '../src/lib/stockfishWorker';

/**
 * Headless Node UCI engine adapter wrapping `public/stockfish/stockfish.js`
 * over stdio so the exact same `sacrificeBot.ts` runs outside Electron without mocks.
 */
class NodeStockfishAdapter implements BotEngineAdapter {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private lineWaiters: Array<(line: string) => void> = [];
  private ready = false;
  private currentMultiPv = 1;
  private busy: Promise<void> = Promise.resolve();

  public async init(): Promise<void> {
    if (this.ready && this.proc) return;
    const sfDir = path.resolve(process.cwd(), 'public', 'stockfish');
    const wrapper = [
      "const fs = require('fs');",
      "const path = require('path');",
      "const readline = require('readline');",
      'const dir = process.argv[1];',
      'process.chdir(dir);',
      'global.onmessage = null;',
      "global.postMessage = (msg) => process.stdout.write(String(msg) + '\\n');",
      'global.close = () => process.exit(0);',
      "const sfFile = path.join(dir, 'stockfish.js');",
      "const code = fs.readFileSync(sfFile, 'utf8');",
      "const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', code);",
      'const mod = { exports: {} };',
      'fn(require, mod, mod.exports, sfFile, dir);',
      'const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });',
      "rl.on('line', (line) => {",
      '  const cmd = line.trim();',
      "  if (cmd && typeof global.onmessage === 'function') global.onmessage({ data: cmd });",
      '});',
    ].join('\n');

    this.proc = spawn(process.execPath, ['-e', wrapper, sfDir], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk: string) => {
      this.buffer += chunk;
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        const waiters = [...this.lineWaiters];
        for (const fn of waiters) fn(line);
      }
    });

    this.send('uci');
    await this.waitForLine((l) => l === 'uciok', 8000);
    this.send('setoption name Hash value 16');
    this.send('setoption name MultiPV value 1');
    this.currentMultiPv = 1;
    await this.syncReady();
    this.ready = true;
  }

  private send(cmd: string): void {
    this.proc?.stdin.write(`${cmd}\n`);
  }

  private waitForLine(predicate: (line: string) => boolean, timeoutMs = 8000): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.lineWaiters = this.lineWaiters.filter((w) => w !== onLine);
        reject(new Error(`UCI timeout after ${timeoutMs}ms`));
      }, timeoutMs);
      const onLine = (line: string) => {
        if (predicate(line)) {
          clearTimeout(timer);
          this.lineWaiters = this.lineWaiters.filter((w) => w !== onLine);
          resolve(line);
        }
      };
      this.lineWaiters.push(onLine);
    });
  }

  private async syncReady(): Promise<void> {
    this.send('isready');
    await this.waitForLine((l) => l === 'readyok', 5000);
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.busy.then(fn, fn);
    this.busy = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  public async setStrength(elo: number | null, skillLevelOverride?: number): Promise<void> {
    await this.init();
    return this.runSerialized(async () => {
      const cmds = computeStockfishStrengthCommands(elo, skillLevelOverride);
      for (const cmd of cmds) this.send(cmd);
      await this.syncReady();
    });
  }

  private async runSearchInternal(
    fen: string,
    depth: number,
    multiPv: number,
    searchMoves?: string[],
  ): Promise<{ best: EngineEval; lines: MultiPvLine[] }> {
    await this.init();
    const turnIsBlack = fen.split(/\s+/)[1] === 'b';
    const clampedPv = Math.max(1, Math.min(16, Math.round(multiPv)));

    if (this.currentMultiPv !== clampedPv) {
      this.send(`setoption name MultiPV value ${clampedPv}`);
      this.currentMultiPv = clampedPv;
    }
    await this.syncReady();
    this.send(`position fen ${fen}`);

    const multiLines = new Map<number, MultiPvLine>();
    let latest: EngineEval = { depth: 0, cp: 0, mate: null, bestMove: null, pv: [] };

    const onInfo = (line: string) => {
      if (!line.startsWith('info ') || !line.includes(' score ')) return;
      const depthMatch = line.match(/\bdepth\s+(\d+)/);
      const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
      const cpMatch = line.match(/\bscore\s+cp\s+(-?\d+)/);
      const mateMatch = line.match(/\bscore\s+mate\s+(-?\d+)/);
      const pvMatch = line.match(/\bpv\s+(.+)$/);

      const sign = turnIsBlack ? -1 : 1;
      const d = depthMatch ? Number(depthMatch[1]) : latest.depth;
      const mpv = multipvMatch ? Number(multipvMatch[1]) : 1;
      const cp = cpMatch ? Number(cpMatch[1]) * sign : null;
      const mate = mateMatch ? Number(mateMatch[1]) * sign : null;
      const pv = pvMatch ? pvMatch[1].trim().split(/\s+/) : [];

      if (pv.length > 0) {
        const prev = multiLines.get(mpv);
        if (!prev || d >= prev.depth) {
          multiLines.set(mpv, { multipv: mpv, depth: d, cp, mate, move: pv[0], pv });
        }
      }
      if (mpv === 1) {
        latest = {
          depth: d,
          cp,
          mate,
          bestMove: pv[0] ?? latest.bestMove,
          pv: pv.length > 0 ? pv : latest.pv,
        };
      }
    };

    this.lineWaiters.push(onInfo);
    try {
      const goCmd =
        searchMoves && searchMoves.length > 0
          ? `go depth ${depth} searchmoves ${searchMoves.join(' ')}`
          : `go depth ${depth}`;
      this.send(goCmd);
      const bestLine = await this.waitForLine((l) => l.startsWith('bestmove '), 10000);
      const parts = bestLine.split(/\s+/);
      const bestMove = parts[1] && parts[1] !== '(none)' ? parts[1] : latest.bestMove;
      latest = { ...latest, bestMove };
    } finally {
      this.lineWaiters = this.lineWaiters.filter((w) => w !== onInfo);
    }

    const sorted = Array.from(multiLines.values()).sort((a, b) => a.multipv - b.multipv);
    if (sorted.length === 0 && latest.bestMove) {
      sorted.push({
        multipv: 1,
        depth: latest.depth,
        cp: latest.cp,
        mate: latest.mate,
        move: latest.bestMove,
        pv: latest.pv.length > 0 ? latest.pv : [latest.bestMove],
      });
    }
    return { best: latest, lines: sorted };
  }

  public async evaluate(fen: string, depth = 12): Promise<EngineEval | null> {
    return this.runSerialized(async () => {
      const { best } = await this.runSearchInternal(fen, depth, 1);
      return best;
    });
  }

  public async analyzeMultiPV(fen: string, depth = 8, multiPv = 10): Promise<MultiPvLine[]> {
    return this.runSerialized(async () => {
      const { lines } = await this.runSearchInternal(fen, depth, multiPv);
      return lines;
    });
  }

  public async evaluateCandidateMoves(
    fen: string,
    uciMoves: string[],
    depth = 8,
  ): Promise<CandidateMoveEval[]> {
    const unique = Array.from(
      new Set(uciMoves.map((m) => m.trim().toLowerCase()).filter((m) => m.length >= 4)),
    );
    if (unique.length === 0) return [];

    return this.runSerialized(async () => {
      const map = new Map<string, CandidateMoveEval>();
      try {
        const { lines } = await this.runSearchInternal(fen, depth, unique.length, unique);
        for (const l of lines) {
          const key = l.move.trim().toLowerCase();
          if (!key || map.has(key)) continue;
          map.set(key, {
            move: key,
            scoreCp: l.cp,
            mate: l.mate,
            depth: l.depth,
            pv: l.pv.length > 0 ? l.pv : [key],
          });
        }
        const missing = unique.filter((m) => !map.has(m));
        for (const mv of missing) {
          const { lines: single } = await this.runSearchInternal(fen, depth, 1, [mv]);
          const hit = single.find((l) => l.move.trim().toLowerCase() === mv) ?? single[0];
          if (hit) {
            map.set(mv, {
              move: mv,
              scoreCp: hit.cp,
              mate: hit.mate,
              depth: hit.depth,
              pv: hit.pv.length > 0 ? hit.pv : [mv],
            });
          }
        }
      } finally {
        if (this.currentMultiPv !== 1) {
          this.send('setoption name MultiPV value 1');
          this.currentMultiPv = 1;
          await this.syncReady();
        }
      }

      return unique
        .map((m) => map.get(m))
        .filter((x): x is CandidateMoveEval => x !== undefined);
    });
  }

  public resetMultiPv(): void {
    if (!this.proc || !this.ready || this.currentMultiPv === 1) return;
    this.send('setoption name MultiPV value 1');
    this.currentMultiPv = 1;
  }

  public dispose(): void {
    if (!this.proc) return;
    try {
      this.send('quit');
    } catch {
      // ignore
    }
    this.proc.kill();
    this.proc = null;
    this.ready = false;
  }
}

// ---------------------------------------------------------------------------
// Accuracy / Elo Metrics (Lichess Win%-drop formula + realistic ChessRank mapping)
// ---------------------------------------------------------------------------
function cpToWinPct(cp: number): number {
  const clamped = Math.max(-1200, Math.min(1200, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

function moveAccuracy(bestBotCp: number, playedBotCp: number): number {
  const winBefore = cpToWinPct(bestBotCp);
  const winAfter = cpToWinPct(playedBotCp);
  const drop = Math.max(0, winBefore - winAfter);
  const acc = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.max(0, Math.min(100, acc));
}

function estimateRatingFromAccuracy(accuracyPct: number, acpl: number): number {
  // Blended accuracy & ACPL estimate calibrated to Chess.com/ChessRank ~72-83% => 1000-1350 Elo
  const accBased = 450 + (accuracyPct - 55) * 32;
  const acplBased = 2250 - acpl * 10.5;
  return Math.round(Math.max(400, Math.min(2800, accBased * 0.65 + acplBased * 0.35)));
}

// ---------------------------------------------------------------------------
// Suite A: 5 Tactical Brilliant (!!) FENs
// ---------------------------------------------------------------------------
const SUITE_A: Array<{ name: string; fen: string; expectedHint: string }> = [
  {
    name: 'Greek Gift Bxh7+',
    fen: 'r1bq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQ1RK1 w - - 0 8',
    expectedHint: 'd3h7',
  },
  {
    name: 'Fried Liver Nxf7',
    fen: 'r1bqkb1r/ppp2ppp/2n5/3np1N1/2B5/8/PPPP1PPP/RNBQK2R w KQkq - 0 6',
    expectedHint: 'g5f7',
  },
  {
    name: 'Counter-Sacrifice Qh5! (Nd4 en prise)',
    fen: 'r1b1r1k1/ppq2ppp/1bn5/2p1p1N1/2BN4/8/PPP2PPP/R2Q1RK1 w - - 0 12',
    expectedHint: 'd1h5',
  },
  {
    name: 'Exchange Sac Rxf6',
    fen: 'r2q1rk1/pbp1bppp/1p1p1n2/4p3/3P4/2NQ4/PPB3PP/R1B2RK1 w - - 0 13',
    expectedHint: 'f1f6',
  },
  {
    name: 'Queen Sac Smothered Mate Qg8+',
    fen: 'r4r1k/ppp3pp/3p3N/8/8/1Q6/PPP2PPP/R5K1 w - - 0 20',
    expectedHint: 'b3g8',
  },
];

// ---------------------------------------------------------------------------
// ~1000 Elo Opponent Policy (depth 7, 80–280 cp noise, avoids mate-in-1)
// ---------------------------------------------------------------------------
async function pickOpponentMove(engine: NodeStockfishAdapter, fen: string): Promise<string | null> {
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  if (legal.length === 0) return null;

  const oppColor = chess.turn();
  const lines = await engine.analyzeMultiPV(fen, 7, 4);
  if (lines.length === 0) {
    const m = legal[Math.floor(Math.random() * legal.length)];
    return `${m.from}${m.to}${m.promotion ?? ''}`;
  }

  const scored = lines.map((l) => ({
    uci: l.move,
    cp: scoreToBotPerspectiveCp(l.cp, l.mate, oppColor),
    mate: l.mate === null ? null : oppColor === 'w' ? l.mate : -l.mate,
  }));
  scored.sort((a, b) => b.cp - a.cp);

  const best = scored[0];
  // Play forced mate-in-1 if available
  if (best.mate === 1) return best.uci;

  const safeNonTop = scored
    .slice(1)
    .filter((c) => !(c.mate !== null && c.mate === -1));

  // ~70% of moves add 80–280 cp human noise
  if (safeNonTop.length > 0 && Math.random() < 0.72) {
    const inBand = safeNonTop.filter((c) => {
      const loss = best.cp - c.cp;
      return loss >= 80 && loss <= 280;
    });
    if (inBand.length > 0) {
      return inBand[Math.floor(Math.random() * inBand.length)].uci;
    }
    const within = safeNonTop.filter((c) => best.cp - c.cp <= 300);
    if (within.length > 0) {
      return within[Math.floor(Math.random() * within.length)].uci;
    }
  }
  return best.uci;
}

async function main() {
  const totalStart = performance.now();
  const engine = new NodeStockfishAdapter();
  await engine.init();

  try {
    // -----------------------------------------------------------------------
    // Suite A
    // -----------------------------------------------------------------------
    let suiteAPass = 0;
    console.log('=== SUITE A: 5 Tactical Brilliant (!!) FENs ===');
    for (const tc of SUITE_A) {
      const t0 = performance.now();
      const decision = await chooseSacrificeBotMove(tc.fen, {
        targetElo: 1000,
        autoRecovery: true,
        maxBrilliant: true,
        deterministic: true,
        engine,
      });
      const dt = Math.round(performance.now() - t0);
      const isBr = decision?.sacrificeKind === 'brilliant';
      if (isBr) suiteAPass += 1;
      console.log(
        `  [${isBr ? 'PASS' : 'MISS'}] ${tc.name}: played=${decision?.san ?? 'none'} (${decision?.uci ?? '-'}) kind=${decision?.sacrificeKind ?? '-'} diff=${decision?.cpDiffFromBest ?? 0}cp (${dt}ms)`,
      );
    }

    // -----------------------------------------------------------------------
    // Suite B: 4 Simulated Games (2 White, 2 Black) @ 1000 Elo, 40 moves max
    // -----------------------------------------------------------------------
    console.log('\n=== SUITE B: 4 Games @ 1000 Elo (Maksimum !! ON, Lock-In ON, 40 moves) ===');
    const sides: Array<'w' | 'b'> = ['w', 'b', 'w', 'b'];
    let wins = 0;
    let draws = 0;
    let losses = 0;
    let totalBrilliants = 0;
    let totalTraps = 0;
    let totalEmptyBlunders = 0;
    let totalLockInTriggers = 0;
    let totalBotMoves = 0;
    let totalBotMs = 0;
    const trickyGaps: number[] = [];
    const allMoveAccs: number[] = [];
    const allMoveCpls: number[] = [];

    for (let g = 0; g < sides.length; g += 1) {
      const botColor = sides[g];
      const botSideKey: 'white' | 'black' = botColor === 'w' ? 'white' : 'black';
      const chess = new Chess();
      let lockIn: LockInStateBySide = createInitialLockInState();
      let gameBr = 0;
      let gameTrap = 0;
      let gameEmptyBlunders = 0;
      let gameLocks = 0;
      let lastBotEvalCp = 0;

      for (let ply = 0; ply < 80; ply += 1) {
        if (chess.isGameOver()) break;
        const turn = chess.turn();

        if (turn === botColor) {
          const prevMode = lockIn[botSideKey];
          const t0 = performance.now();
          const decision = await chooseSacrificeBotMove(chess.fen(), {
            targetElo: 1000,
            lockInBySide: lockIn,
            autoRecovery: true,
            maxBrilliant: true,
            deterministic: false,
            engine,
          });
          const elapsed = performance.now() - t0;
          if (!decision) break;

          totalBotMoves += 1;
          totalBotMs += elapsed;
          if (prevMode === 'SHOWMAN' && decision.modeUsed === 'LOCK_IN') {
            gameLocks += 1;
            totalLockInTriggers += 1;
          }
          lockIn = decision.nextLockInBySide;

          if (decision.sacrificeKind === 'brilliant') {
            gameBr += 1;
            totalBrilliants += 1;
          } else if (decision.sacrificeKind === 'trap') {
            gameTrap += 1;
            totalTraps += 1;
            if (
              decision.trickyRefutationGapCp !== undefined &&
              decision.trickyRefutationGapCp > 0
            ) {
              trickyGaps.push(decision.trickyRefutationGapCp);
            }
          }

          const bestCp = scoreToBotPerspectiveCp(
            decision.objectiveBest.cpWhite,
            decision.objectiveBest.mateWhite,
            botColor,
          );
          const playedCp = decision.botPerspectiveCp ?? bestCp;
          lastBotEvalCp = playedCp;
          allMoveAccs.push(moveAccuracy(bestCp, playedCp));
          const rawDrop = bestCp - playedCp;
          const cpl = Math.min(500, Math.max(0, rawDrop));
          allMoveCpls.push(cpl);

          const isEmptyBlunder =
            decision.sacrificeKind !== 'brilliant' &&
            ((bestCp < 9000 && rawDrop >= 400) || (bestCp > -9000 && playedCp <= -9000));
          if (isEmptyBlunder) {
            gameEmptyBlunders += 1;
            totalEmptyBlunders += 1;
          }

          chess.move({
            from: decision.uci.slice(0, 2),
            to: decision.uci.slice(2, 4),
            promotion: (decision.uci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? 'q',
          });
        } else {
          const oppUci = await pickOpponentMove(engine, chess.fen());
          if (!oppUci) break;
          chess.move({
            from: oppUci.slice(0, 2),
            to: oppUci.slice(2, 4),
            promotion: (oppUci[4] as 'q' | 'r' | 'b' | 'n' | undefined) ?? 'q',
          });
        }
      }

      let outcome: 'WIN' | 'DRAW' | 'LOSS' = 'DRAW';
      if (chess.isCheckmate()) {
        // Side to move is checkmated
        outcome = chess.turn() === botColor ? 'LOSS' : 'WIN';
      } else if (chess.isDraw()) {
        outcome = 'DRAW';
      } else {
        const finalEv = await engine.evaluate(chess.fen(), 8);
        const finalBotCp = finalEv
          ? scoreToBotPerspectiveCp(finalEv.cp, finalEv.mate, botColor)
          : lastBotEvalCp;
        if (finalBotCp >= 180) outcome = 'WIN';
        else if (finalBotCp <= -180) outcome = 'LOSS';
        else outcome = 'DRAW';
      }

      if (outcome === 'WIN') wins += 1;
      else if (outcome === 'LOSS') losses += 1;
      else draws += 1;

      console.log(
        `  Game ${g + 1} (${botColor === 'w' ? 'White' : 'Black'}): ${outcome} in ${Math.ceil(chess.history().length / 2)}m | ${gameBr} !! / ${gameTrap} ?! | ${gameEmptyBlunders} empty-blunders | ${gameLocks} lock-ins`,
      );
    }

    const avgBr = totalBrilliants / sides.length;
    const avgTrap = totalTraps / sides.length;
    const avgTrickyGap =
      trickyGaps.length > 0
        ? Math.round(trickyGaps.reduce((a, b) => a + b, 0) / trickyGaps.length)
        : 0;
    const avgAcc =
      allMoveAccs.length > 0
        ? allMoveAccs.reduce((a, b) => a + b, 0) / allMoveAccs.length
        : 0;
    const avgAcpl =
      allMoveCpls.length > 0
        ? Math.round(allMoveCpls.reduce((a, b) => a + b, 0) / allMoveCpls.length)
        : 0;
    const estElo = estimateRatingFromAccuracy(avgAcc, avgAcpl);
    const msPerMove = totalBotMoves > 0 ? Math.round(totalBotMs / totalBotMoves) : 0;
    const totalSec = ((performance.now() - totalStart) / 1000).toFixed(1);

    console.log(`\n=== SUMMARY (${totalSec}s total) ===`);
    console.log(`SUITE_A_BRILLIANT: ${suiteAPass}/${SUITE_A.length}`);
    console.log(`GAMES_WDL: ${wins}-${draws}-${losses}`);
    console.log(`AVG_BRILLIANT_TRAP: ${avgBr.toFixed(1)} !! / ${avgTrap.toFixed(1)} ?! (avgGap: ${avgTrickyGap} cp)`);
    console.log(`AVG_TRICKY_GAP: ${avgTrickyGap} cp (${trickyGaps.length} tricky traps)`);
    console.log(`EMPTY_BLUNDERS: ${totalEmptyBlunders}`);
    console.log(`ACCURACY_ELO: ${avgAcc.toFixed(1)}% (~${estElo} Elo) | ACPL: ${avgAcpl}`);
    console.log(`LOCKIN_SPEED: ${totalLockInTriggers} triggers | ${msPerMove} ms/move`);
  } finally {
    engine.dispose();
  }
}

void main().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});
