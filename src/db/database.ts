import Dexie, { type EntityTable } from 'dexie';

export type Side = 'white' | 'black';
export type BrushColor = 'green' | 'red' | 'blue' | 'yellow';

export interface ArrowAnnotation {
  orig: string;
  dest?: string;
  brush: BrushColor;
}

export interface Repertoire {
  id: string;
  name: string;
  side: Side;
  description: string;
  accent: string;
  isStarter: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface RepertoireNode {
  id: string;
  repertoireId: string;
  parentId: string | null;
  chapter: string;
  fen: string;
  normalizedFen: string;
  moveSan: string | null;
  moveUci: string | null;
  ply: number;
  sideToMove: 'w' | 'b';
  note: string;
  arrows: ArrowAnnotation[];
  isMainline?: boolean;
  createdAt: number;
}

export interface FsrsCardRecord {
  nodeId: string;
  repertoireId: string;
  chapter: string;
  due: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: number;
  seen: boolean;
  correctStreak: number;
}

export interface DeviationInfo {
  repertoireId: string;
  repertoireName: string;
  chapter: string;
  ply: number;
  fenBefore: string;
  playedSan: string;
  playedUci: string;
  expectedMovesSan: string[];
  expectedMovesUci: string[];
  parentNodeId: string;
  deviator: 'user' | 'opponent';
  note: string;
}

export interface AnalyzedGame {
  id: string;
  platform: 'lichess' | 'chesscom';
  username: string;
  url: string;
  playedAt: number;
  userColor: Side;
  opponent: string;
  opponentRating?: number;
  result: 'win' | 'draw' | 'loss';
  openingName: string;
  eco?: string;
  pgn: string;
  movesUci: string[];
  movesSan: string[];
  deviation: DeviationInfo | null;
}

export interface ReviewLogRecord {
  id?: number;
  dateKey: string; // YYYY-MM-DD local
  nodeId: string;
  repertoireId: string;
  rating: number;
  timestamp: number;
}

export interface AppSetting {
  key: string;
  value: unknown;
}

export interface BackupPayload {
  version: 1;
  exportedAt: number;
  repertoires: Repertoire[];
  nodes: RepertoireNode[];
  fsrsCards: FsrsCardRecord[];
  reviewLogs: ReviewLogRecord[];
}

export class MyChessCoachDB extends Dexie {
  repertoires!: EntityTable<Repertoire, 'id'>;
  nodes!: EntityTable<RepertoireNode, 'id'>;
  fsrsCards!: EntityTable<FsrsCardRecord, 'nodeId'>;
  analyzedGames!: EntityTable<AnalyzedGame, 'id'>;
  settings!: EntityTable<AppSetting, 'key'>;
  reviewLogs!: EntityTable<ReviewLogRecord, 'id'>;

  constructor() {
    super('MyChessCoachDB');
    this.version(1).stores({
      repertoires: 'id, side, isStarter, updatedAt',
      nodes: 'id, repertoireId, parentId, chapter, normalizedFen, [repertoireId+parentId], [repertoireId+chapter]',
      fsrsCards: 'nodeId, repertoireId, chapter, due, state, [repertoireId+due]',
      analyzedGames: 'id, platform, username, playedAt, userColor, openingName',
      settings: 'key',
      reviewLogs: '++id, dateKey, nodeId, repertoireId, timestamp',
    });
  }
}

export const db = new MyChessCoachDB();

export const SETTING_KEYS = {
  soundEnabled: 'soundEnabled',
  stockfishEnabled: 'stockfishEnabled',
  explorerBracket: 'explorerBracket',
  lichessApiToken: 'lichessApiToken',
  geminiApiKey: 'geminiApiKey',
  botElo: 'botElo',
  botAutoRecovery: 'botAutoRecovery',
} as const;

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.get(key);
  return row !== undefined ? (row.value as T) : fallback;
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  await db.settings.put({ key, value });
}

export async function exportFullBackup(): Promise<BackupPayload> {
  const [repertoires, nodes, fsrsCards, reviewLogs] = await Promise.all([
    db.repertoires.toArray(),
    db.nodes.toArray(),
    db.fsrsCards.toArray(),
    db.reviewLogs.toArray(),
  ]);
  return {
    version: 1,
    exportedAt: Date.now(),
    repertoires,
    nodes,
    fsrsCards,
    reviewLogs,
  };
}

export async function importFullBackup(payload: BackupPayload): Promise<void> {
  if (!payload || payload.version !== 1 || !Array.isArray(payload.repertoires) || !Array.isArray(payload.nodes)) {
    throw new Error('Geçersiz yedek dosyası biçimi.');
  }
  await db.transaction('rw', [db.repertoires, db.nodes, db.fsrsCards, db.reviewLogs], async () => {
    await db.repertoires.clear();
    await db.nodes.clear();
    await db.fsrsCards.clear();
    await db.reviewLogs.clear();
    if (payload.repertoires.length) await db.repertoires.bulkPut(payload.repertoires);
    if (payload.nodes.length) await db.nodes.bulkPut(payload.nodes);
    if (payload.fsrsCards?.length) await db.fsrsCards.bulkPut(payload.fsrsCards);
    if (payload.reviewLogs?.length) await db.reviewLogs.bulkPut(payload.reviewLogs);
  });
}
