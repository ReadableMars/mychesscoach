import React, { useMemo } from 'react';
import { Award, Flame, Layers, Play, Sparkles, Target } from 'lucide-react';
import type { FsrsCardRecord, Repertoire, ReviewLogRecord } from '../db/database';
import { getTodayDateKey } from '../lib/chessTree';
import { computeCardMasteryScore, isCardDue, isCardMastered } from '../lib/fsrsEngine';
import { useI18n } from '../lib/i18n';

interface StatsHeatmapProps {
  repertoires: Repertoire[];
  cards: FsrsCardRecord[];
  reviewLogs: ReviewLogRecord[];
  onTrainRepertoire: (repertoireId: string) => void;
}

export const StatsHeatmap: React.FC<StatsHeatmapProps> = ({
  repertoires,
  cards,
  reviewLogs,
  onTrainRepertoire,
}) => {
  const { lang, t } = useI18n();
  const { days, currentStreak, totalLast30, maxInDay } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const log of reviewLogs) {
      counts.set(log.dateKey, (counts.get(log.dateKey) ?? 0) + 1);
    }

    const list: Array<{ dateKey: string; label: string; count: number }> = [];
    const today = new Date();
    let total = 0;
    let maxVal = 0;

    for (let offset = 29; offset >= 0; offset--) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const key = getTodayDateKey(d);
      const count = counts.get(key) ?? 0;
      total += count;
      if (count > maxVal) maxVal = count;
      list.push({
        dateKey: key,
        label: d.toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { day: '2-digit', month: 'short' }),
        count,
      });
    }

    // Streak counting backward from today (or yesterday if today is 0)
    let streak = 0;
    let cursorOffset = (counts.get(getTodayDateKey(today)) ?? 0) > 0 ? 0 : 1;
    while (cursorOffset < 365) {
      const d = new Date(today);
      d.setDate(today.getDate() - cursorOffset);
      const key = getTodayDateKey(d);
      if ((counts.get(key) ?? 0) > 0) {
        streak += 1;
        cursorOffset += 1;
      } else {
        break;
      }
    }

    return { days: list, currentStreak: streak, totalLast30: total, maxInDay: maxVal };
  }, [reviewLogs, lang]);

  const nowMs = Date.now();
  const totalDue = cards.filter((c) => isCardDue(c, nowMs)).length;
  const totalMastered = cards.filter((c) => isCardMastered(c)).length;
  const avgMasteryPct = cards.length
    ? Math.round((cards.reduce((acc, c) => acc + computeCardMasteryScore(c), 0) / cards.length) * 100)
    : 0;

  const repStats = useMemo(() => {
    return repertoires.map((rep) => {
      const repCards = cards.filter((c) => c.repertoireId === rep.id);
      const due = repCards.filter((c) => isCardDue(c, nowMs)).length;
      const mastered = repCards.filter((c) => isCardMastered(c)).length;
      const seen = repCards.filter((c) => c.seen).length;
      const scorePct = repCards.length
        ? Math.round((repCards.reduce((acc, c) => acc + computeCardMasteryScore(c), 0) / repCards.length) * 100)
        : 0;
      return {
        rep,
        total: repCards.length,
        due,
        mastered,
        seen,
        scorePct,
      };
    });
  }, [repertoires, cards, nowMs]);

  const heatClass = (count: number) => {
    if (count === 0) return 'bg-white/[0.05] border-white/[0.08]';
    if (count < 5) return 'bg-sky-400/25 border-sky-300/35';
    if (count < 15) return 'bg-sky-400/50 border-sky-300/55 shadow-[0_0_12px_rgba(56,189,248,0.25)]';
    if (count < 30) return 'bg-emerald-400/60 border-emerald-300/60 shadow-[0_0_14px_rgba(52,211,153,0.3)]';
    return 'bg-emerald-300/85 border-emerald-200/80 shadow-[0_0_18px_rgba(52,211,153,0.45)]';
  };

  return (
    <div className="space-y-5">
      {/* KPI Overview */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="glass-panel p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Flame className="h-4 w-4 text-amber-300" />
            {t('stats.activeStreak')}
          </div>
          <div className="text-2xl font-bold text-white">{t('stats.days', { count: currentStreak })}</div>
          <div className="text-[11px] text-slate-400">{t('stats.last30', { count: totalLast30 })}</div>
        </div>

        <div className="glass-panel p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Target className="h-4 w-4 text-sky-300" />
            {t('stats.dueNow')}
          </div>
          <div className="text-2xl font-bold text-white">{totalDue}</div>
          <div className="text-[11px] text-slate-400">{t('stats.totalCards', { count: cards.length })}</div>
        </div>

        <div className="glass-panel p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Award className="h-4 w-4 text-emerald-300" />
            {t('stats.mastered')}
          </div>
          <div className="text-2xl font-bold text-white">{totalMastered}</div>
          <div className="text-[11px] text-slate-400">{t('stats.stabilityNote')}</div>
        </div>

        <div className="glass-panel p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Sparkles className="h-4 w-4 text-violet-300" />
            {t('stats.overallMastery')}
          </div>
          <div className="text-2xl font-bold text-white">{avgMasteryPct}%</div>
          <div className="text-[11px] text-slate-400">{t('stats.fsrsIndex')}</div>
        </div>
      </div>

      {/* 30-Day Review Streak Heatmap */}
      <div className="glass-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">{t('stats.heatmapTitle')}</h2>
            <p className="text-xs text-slate-400">
              {t('stats.heatmapDesc', { max: maxInDay })}
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <span>{t('stats.less')}</span>
            <span className="h-3 w-3 rounded bg-white/[0.06] border border-white/10" />
            <span className="h-3 w-3 rounded bg-sky-400/25 border border-sky-300/35" />
            <span className="h-3 w-3 rounded bg-sky-400/50 border border-sky-300/55" />
            <span className="h-3 w-3 rounded bg-emerald-400/65 border border-emerald-300/65" />
            <span>{t('stats.more')}</span>
          </div>
        </div>

        <div className="grid grid-cols-6 sm:grid-cols-10 md:grid-cols-15 gap-2">
          {days.map((d) => (
            <div
              key={d.dateKey}
              title={t('stats.reviewsTooltip', { label: d.label, count: d.count })}
              className={`group relative flex flex-col items-center justify-center rounded-xl border p-2 transition hover:scale-105 ${heatClass(d.count)}`}
            >
              <span className="text-[10px] font-medium text-slate-300/80">{d.label.split(' ')[0]}</span>
              <span className="text-xs font-bold text-white tabular-nums">{d.count}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Per-Opening Mastery Progress */}
      <div className="glass-panel p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-sky-300" />
          <h2 className="text-base font-semibold text-white">{t('stats.byOpening')}</h2>
        </div>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {repStats.map(({ rep, total, due, mastered, seen, scorePct }) => (
            <div key={rep.id} className="glass-panel-soft p-4 flex flex-col justify-between gap-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: rep.accent }}
                    />
                    {rep.name}
                  </span>
                  <span className="glass-pill text-[11px] text-slate-200">
                    {rep.side === 'white' ? t('common.white') : t('common.black')}
                  </span>
                </div>
                <p className="text-xs text-slate-400 line-clamp-2">{rep.description}</p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">{t('stats.mastery')}</span>
                  <span className="font-semibold text-white tabular-nums">{scorePct}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${scorePct}%`,
                      background: `linear-gradient(90deg, ${rep.accent}, #e2e8f0)`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>{t('stats.seen', { seen, total })}</span>
                  <span>{t('stats.masteredCount', { count: mastered })}</span>
                  <span className="text-sky-300 font-medium">{t('stats.dueCount', { count: due })}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onTrainRepertoire(rep.id)}
                className="glass-btn glass-btn-primary w-full py-2 text-xs"
              >
                <Play className="h-3.5 w-3.5" />
                {t('stats.trainOpening')}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
