import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from 'ts-fsrs';
import { db, type FsrsCardRecord, type RepertoireNode } from '../db/database';
import { getTodayDateKey } from './chessTree';

const scheduler = fsrs({
  request_retention: 0.9,
  maximum_interval: 365,
});

export { Rating, State };

export function createInitialFsrsRecord(node: RepertoireNode, nowMs = Date.now()): FsrsCardRecord {
  const empty = createEmptyCard(new Date(nowMs));
  return {
    nodeId: node.id,
    repertoireId: node.repertoireId,
    chapter: node.chapter,
    due: empty.due.getTime(),
    stability: empty.stability,
    difficulty: empty.difficulty,
    elapsed_days: empty.elapsed_days,
    scheduled_days: empty.scheduled_days,
    learning_steps: empty.learning_steps ?? 0,
    reps: empty.reps,
    lapses: empty.lapses,
    state: empty.state,
    last_review: empty.last_review ? empty.last_review.getTime() : undefined,
    seen: false,
    correctStreak: 0,
  };
}

export function recordToCard(rec: FsrsCardRecord): Card {
  return {
    due: new Date(rec.due),
    stability: rec.stability,
    difficulty: rec.difficulty,
    elapsed_days: rec.elapsed_days,
    scheduled_days: rec.scheduled_days,
    learning_steps: rec.learning_steps ?? 0,
    reps: rec.reps,
    lapses: rec.lapses,
    state: rec.state as State,
    last_review: rec.last_review ? new Date(rec.last_review) : undefined,
  };
}

export function applyFsrsGrade(
  rec: FsrsCardRecord,
  grade: Grade,
  nowDate = new Date(),
): FsrsCardRecord {
  const card = recordToCard(rec);
  const outcome = scheduler.next(card, nowDate, grade);
  const next = outcome.card;
  const isPass = grade === Rating.Good || grade === Rating.Easy || grade === Rating.Hard;

  return {
    ...rec,
    due: next.due.getTime(),
    stability: next.stability,
    difficulty: next.difficulty,
    elapsed_days: next.elapsed_days,
    scheduled_days: next.scheduled_days,
    learning_steps: next.learning_steps ?? 0,
    reps: next.reps,
    lapses: next.lapses,
    state: next.state,
    last_review: next.last_review ? next.last_review.getTime() : nowDate.getTime(),
    seen: true,
    correctStreak: isPass ? rec.correctStreak + 1 : 0,
  };
}

export async function reviewCardInDb(
  rec: FsrsCardRecord,
  grade: Grade,
  nowDate = new Date(),
): Promise<FsrsCardRecord> {
  const updated = applyFsrsGrade(rec, grade, nowDate);
  await db.transaction('rw', [db.fsrsCards, db.reviewLogs], async () => {
    await db.fsrsCards.put(updated);
    await db.reviewLogs.add({
      dateKey: getTodayDateKey(nowDate),
      nodeId: rec.nodeId,
      repertoireId: rec.repertoireId,
      rating: grade,
      timestamp: nowDate.getTime(),
    });
  });
  return updated;
}

export function isCardMastered(rec: FsrsCardRecord): boolean {
  return rec.state === State.Review && rec.stability >= 7 && rec.reps >= 2;
}

export function isCardDue(rec: FsrsCardRecord, nowMs = Date.now()): boolean {
  return rec.due <= nowMs;
}

export function computeCardMasteryScore(rec: FsrsCardRecord): number {
  if (!rec.seen || rec.reps === 0) return 0;
  if (rec.state === State.Relearning) return 0.25;
  if (rec.state === State.Learning) return Math.min(0.55, 0.2 + rec.reps * 0.15);
  const stabilityFactor = Math.min(1, rec.stability / 21);
  return Math.max(0.6, Math.min(1, 0.55 + stabilityFactor * 0.45));
}

export function formatNextInterval(rec: FsrsCardRecord, grade: Grade, nowDate = new Date()): string {
  const card = recordToCard(rec);
  const result = scheduler.next(card, nowDate, grade).card;
  const diffMs = Math.max(0, result.due.getTime() - nowDate.getTime());
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)} dk`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} sa`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} gün`;
  const months = Math.round(days / 30);
  return `${months} ay`;
}
