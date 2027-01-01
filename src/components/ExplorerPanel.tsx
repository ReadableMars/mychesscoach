import React, { useEffect, useMemo, useState } from 'react';
import { Check, Compass, Database, KeyRound, Loader2, Plus, WifiOff } from 'lucide-react';
import type { AnalyzedGame } from '../db/database';
import {
  computeLocalExplorerData,
  ExplorerApiError,
  fetchExplorerData,
  type ExplorerBracket,
  type ExplorerMove,
  type ExplorerResponse,
} from '../lib/explorerApi';

interface ExplorerPanelProps {
  fen: string;
  bracket: ExplorerBracket;
  onBracketChange: (bracket: ExplorerBracket) => void;
  existingChildUcis: Set<string>;
  lichessToken: string;
  analyzedGames: AnalyzedGame[];
  onOpenSettings: () => void;
  onPreviewMove: (uci: string) => void;
  onAddMoveToRepertoire: (move: ExplorerMove) => void;
}

const BRACKETS: Array<{ id: ExplorerBracket; label: string }> = [
  { id: '1000-1400', label: '1000-1400' },
  { id: '1400-1800', label: '1400-1800' },
  { id: '1800-2200', label: '1800-2200' },
  { id: 'masters', label: 'Ustalar' },
];

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export const ExplorerPanel: React.FC<ExplorerPanelProps> = ({
  fen,
  bracket,
  onBracketChange,
  existingChildUcis,
  lichessToken,
  analyzedGames,
  onOpenSettings,
  onPreviewMove,
  onAddMoveToRepertoire,
}) => {
  const [remoteData, setRemoteData] = useState<ExplorerResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorInfo, setErrorInfo] = useState<{ message: string; isAuth: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setErrorInfo(null);

    const timer = window.setTimeout(() => {
      fetchExplorerData(fen, bracket, controller.signal, lichessToken)
        .then((res) => {
          setRemoteData(res);
          setLoading(false);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          const isAuth = err instanceof ExplorerApiError && err.status === 401;
          setRemoteData(null);
          setErrorInfo({
            message: err instanceof Error ? err.message : 'Lichess Explorer erişilemedi',
            isAuth,
          });
          setLoading(false);
        });
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fen, bracket, lichessToken]);

  const localFallback = useMemo(
    () => (errorInfo ? computeLocalExplorerData(fen, analyzedGames) : null),
    [errorInfo, fen, analyzedGames],
  );

  const displayData = remoteData ?? localFallback;

  return (
    <div className="glass-panel-soft p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-sky-300" />
          <h3 className="text-sm font-semibold text-white">Açılış Gezgini</h3>
          {displayData?.source === 'local' && (
            <span className="glass-pill text-[11px] text-emerald-200 border-emerald-400/30">
              <Database className="h-3 w-3" />
              Yerel Oyunların
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1">
          {BRACKETS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onBracketChange(b.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                bracket === b.id
                  ? 'bg-sky-400/25 text-sky-100 border border-sky-300/40'
                  : 'bg-white/[0.04] text-slate-400 hover:bg-white/[0.09] hover:text-slate-200 border border-transparent'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>

      {errorInfo && (
        <div className="rounded-xl bg-amber-500/12 border border-amber-400/30 p-3 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-amber-100 leading-relaxed">
              {errorInfo.isAuth ? (
                <KeyRound className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
              ) : (
                <WifiOff className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
              )}
              <span>
                {errorInfo.isAuth
                  ? 'Lichess Explorer artık ücretsiz kişisel API Token istiyor (HTTP 401). Token ekleyene kadar aşağıda kendi kayıtlı oyunlarınızdan yerel istatistik gösteriliyor.'
                  : `Lichess Explorer çevrimdışı (${errorInfo.message}). Yerel oyun istatistiklerinize geçildi.`}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              className="glass-btn shrink-0 px-3 py-1.5 text-xs text-amber-100 border-amber-300/40"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Token Ekle
            </button>
          </div>
        </div>
      )}

      {displayData?.openingName && displayData.totalGames > 0 && (
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="truncate">
            {displayData.eco ? <strong className="text-sky-300 mr-1.5">{displayData.eco}</strong> : null}
            {displayData.openingName}
          </span>
          <span className="shrink-0 font-medium text-slate-300">
            {formatCompactCount(displayData.totalGames)} oyun
          </span>
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-sky-300" />
          Gezgin verileri yükleniyor...
        </div>
      )}

      {!loading && displayData && displayData.moves.length === 0 && (
        <p className="py-4 text-center text-xs text-slate-400 leading-relaxed">
          {displayData.source === 'local'
            ? analyzedGames.length === 0
              ? 'Yerel veritabanında henüz analiz edilmiş oyun yok. Hesap Analizi sekmesinden oyunlarınızı çekebilir veya Ayarlar’dan Lichess Token ekleyebilirsiniz.'
              : 'Kayıtlı oyunlarınızda bu konumdan oynanmış hamle bulunamadı.'
            : 'Bu konum için seçili Elo bandında kayıtlı oyun bulunamadı.'}
        </p>
      )}

      {!loading && displayData && displayData.moves.length > 0 && (
        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
          {displayData.moves.map((m) => {
            const inRep = existingChildUcis.has(m.uci);
            return (
              <div
                key={m.uci}
                className="group flex items-center gap-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] px-3 py-2 transition"
              >
                <button
                  type="button"
                  onClick={() => onPreviewMove(m.uci)}
                  className="w-14 text-left font-mono text-sm font-semibold text-white hover:text-sky-300 cursor-pointer"
                  title="Tahtada oyna"
                >
                  {m.san}
                </button>

                <span className="w-12 text-right text-xs text-slate-300 tabular-nums">
                  %{m.frequencyPct.toFixed(0)}
                </span>

                <div className="flex-1 space-y-1">
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800/80">
                    <div
                      className="bg-slate-100"
                      style={{ width: `${m.whitePct}%` }}
                      title={`Beyaz: %${m.whitePct.toFixed(0)}`}
                    />
                    <div
                      className="bg-slate-500"
                      style={{ width: `${m.drawPct}%` }}
                      title={`Berabere: %${m.drawPct.toFixed(0)}`}
                    />
                    <div
                      className="bg-slate-900"
                      style={{ width: `${m.blackPct}%` }}
                      title={`Siyah: %${m.blackPct.toFixed(0)}`}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                    <span>B %{m.whitePct.toFixed(0)}</span>
                    <span>= %{m.drawPct.toFixed(0)}</span>
                    <span>S %{m.blackPct.toFixed(0)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onAddMoveToRepertoire(m)}
                  disabled={inRep}
                  className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                    inRep
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30 cursor-default'
                      : 'bg-sky-400/15 text-sky-200 hover:bg-sky-400/30 border border-sky-300/30'
                  }`}
                  title={inRep ? 'Zaten repertuvarda' : 'Repertuvara ekle'}
                >
                  {inRep ? (
                    <span className="flex items-center gap-1">
                      <Check className="h-3.5 w-3.5" /> Var
                    </span>
                  ) : (
                    <span className="flex items-center gap-1">
                      <Plus className="h-3.5 w-3.5" /> Ekle
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
