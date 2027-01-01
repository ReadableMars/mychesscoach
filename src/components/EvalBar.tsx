import React from 'react';
import { formatEvalScore, type EngineEval, type EngineStatus } from '../lib/stockfishWorker';
import { useI18n } from '../lib/i18n';
import type { Side } from '../db/database';

interface EvalBarProps {
  evaluation: EngineEval | null;
  orientation: Side;
  status: EngineStatus;
  reason?: string | null;
  enabled: boolean;
}

function computeWhiteFillPct(ev: EngineEval | null): number {
  if (!ev) return 50;
  if (ev.mate !== null) {
    return ev.mate > 0 ? 97 : 3;
  }
  if (ev.cp === null) return 50;
  const clamped = Math.max(-900, Math.min(900, ev.cp));
  const pct = 50 + 50 * (2 / (1 + Math.exp(-0.0042 * clamped)) - 1);
  return Math.max(4, Math.min(96, pct));
}

export const EvalBar: React.FC<EvalBarProps> = ({
  evaluation,
  orientation,
  status,
  reason,
  enabled,
}) => {
  const { t } = useI18n();
  if (!enabled) return null;

  const whitePct = computeWhiteFillPct(evaluation);
  const label =
    status === 'loading'
      ? '...'
      : status === 'unavailable'
        ? t('eval.error')
        : formatEvalScore(evaluation);

  const whiteAdvantage =
    evaluation?.mate !== null && evaluation?.mate !== undefined
      ? evaluation.mate > 0
      : (evaluation?.cp ?? 0) >= 0;

  const isFlipped = orientation === 'black';

  const tooltip =
    status === 'unavailable'
      ? t('eval.errorTip', { reason: reason ?? t('eval.notStarted') })
      : status === 'loading'
        ? t('eval.starting')
        : `${t('eval.depthTip', { depth: evaluation?.depth ?? 0, label })}${
            evaluation?.bestMove ? t('eval.bestMoveSuffix', { move: evaluation.bestMove }) : ''
          }`;

  return (
    <div
      className="relative flex w-9 shrink-0 flex-col overflow-hidden rounded-xl border border-white/18 bg-[#101520] shadow-inner select-none"
      title={tooltip}
    >
      {isFlipped ? (
        <>
          <div
            className="w-full bg-gradient-to-b from-slate-100 to-slate-200 transition-all duration-300 ease-out"
            style={{ height: `${whitePct}%` }}
          />
          <div className="flex-1 bg-gradient-to-b from-[#1e2636] to-[#0f1420]" />
        </>
      ) : (
        <>
          <div
            className="w-full bg-gradient-to-b from-[#1e2636] to-[#0f1420] transition-all duration-300 ease-out"
            style={{ height: `${100 - whitePct}%` }}
          />
          <div className="flex-1 bg-gradient-to-b from-slate-100 to-slate-200" />
        </>
      )}

      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[1px] bg-sky-400/50" />

      <span
        className={`pointer-events-none absolute inset-x-0 text-center font-mono text-[9.5px] font-bold tracking-tighter ${
          status === 'unavailable'
            ? 'top-1/2 -translate-y-1/2 text-rose-300'
            : whiteAdvantage
              ? isFlipped
                ? 'top-2 text-slate-900'
                : 'bottom-2 text-slate-900'
              : isFlipped
                ? 'bottom-2 text-slate-100'
                : 'top-2 text-slate-100'
        }`}
      >
        {label}
      </span>
    </div>
  );
};
