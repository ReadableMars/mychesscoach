import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Camera,
  Cpu,
  Download,
  ExternalLink,
  Flame,
  GraduationCap,
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Save,
  Settings,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { EngineStatus } from '../lib/stockfishWorker';

export type NavTab = 'trainer' | 'repertoire' | 'bot' | 'analyzer' | 'stats';

interface GlassLayoutProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  dueCount: number;
  soundEnabled: boolean;
  onToggleSound: () => void;
  stockfishEnabled: boolean;
  engineStatus: EngineStatus;
  engineReason: string | null;
  onToggleStockfish: () => void;
  lichessToken: string;
  onSaveLichessToken: (token: string) => Promise<void>;
  geminiApiKey: string;
  onSaveGeminiApiKey: (apiKey: string) => Promise<void>;
  onOpenOcr: () => void;
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  onResetStarters: () => Promise<void>;
  onExportBackup: () => Promise<void>;
  onImportBackup: (file: File) => Promise<void>;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'trainer', label: 'Antrenman', icon: GraduationCap },
  { id: 'repertoire', label: 'Repertuvar', icon: BookOpen },
  { id: 'bot', label: 'Feda Botu', icon: Flame },
  { id: 'analyzer', label: 'Hesap Analizi', icon: Activity },
  { id: 'stats', label: 'İstatistik', icon: BarChart3 },
];

export const GlassLayout: React.FC<GlassLayoutProps> = ({
  activeTab,
  onTabChange,
  dueCount,
  soundEnabled,
  onToggleSound,
  stockfishEnabled,
  engineStatus,
  engineReason,
  onToggleStockfish,
  lichessToken,
  onSaveLichessToken,
  geminiApiKey,
  onSaveGeminiApiKey,
  onOpenOcr,
  settingsOpen,
  onSettingsOpenChange,
  onResetStarters,
  onExportBackup,
  onImportBackup,
  children,
}) => {
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [tokenDraft, setTokenDraft] = useState(lichessToken);
  const [geminiKeyDraft, setGeminiKeyDraft] = useState(geminiApiKey);
  const [isNarrowDesktop, setIsNarrowDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1200 : false,
  );
  const [manualCollapsed, setManualCollapsed] = useState<boolean | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onResize = () => {
      const narrow = window.innerWidth < 1200;
      setIsNarrowDesktop((prev) => {
        if (prev !== narrow) {
          setManualCollapsed(null);
        }
        return narrow;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const isSidebarCollapsed = manualCollapsed !== null ? manualCollapsed : isNarrowDesktop;
  const sidebarWidthPx = isSidebarCollapsed ? 60 : 228;

  useEffect(() => {
    setTokenDraft(lichessToken);
    setGeminiKeyDraft(geminiApiKey);
  }, [lichessToken, geminiApiKey, settingsOpen]);

  const handleSaveGeminiKey = async () => {
    await onSaveGeminiApiKey(geminiKeyDraft.trim());
    setBusyMsg(
      geminiKeyDraft.trim()
        ? 'Gemini Vision API Anahtarı kaydedildi. Fotoğraftan Tahta OCR artık Gemini 2.5 Flash kullanacak.'
        : 'Gemini API Anahtarı temizlendi. OCR varsayılan Çevrimdışı CV modunu kullanacak.',
    );
  };

  const handleReset = async () => {
    setBusyMsg('Varsayılan repertuvarlar sıfırlanıyor...');
    try {
      await onResetStarters();
      setBusyMsg('Trompowsky, Caro-Kann ve Slav başlangıç paketleri yenilendi.');
    } catch (e) {
      setBusyMsg(e instanceof Error ? e.message : 'Sıfırlama başarısız oldu.');
    }
  };

  const handleSaveToken = async () => {
    await onSaveLichessToken(tokenDraft.trim());
    setBusyMsg(
      tokenDraft.trim()
        ? 'Lichess API Token kaydedildi. Açılış Gezgini artık yetkili istek gönderecek.'
        : 'Lichess API Token temizlendi.',
    );
  };

  const handleImportChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyMsg('Yedek içe aktarılıyor...');
    try {
      await onImportBackup(file);
      setBusyMsg('Yedek başarıyla yüklendi.');
    } catch (err) {
      setBusyMsg(err instanceof Error ? err.message : 'Yedek okunamadı.');
    } finally {
      e.target.value = '';
    }
  };

  const engineDotClass = !stockfishEnabled
    ? 'bg-slate-500'
    : engineStatus === 'ready'
      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
      : engineStatus === 'loading'
        ? 'bg-amber-400 animate-pulse'
        : 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.8)]';

  const engineTooltip = !stockfishEnabled
    ? 'Yerel Stockfish motorunu aç'
    : engineStatus === 'unavailable'
      ? `Stockfish Hatası: ${engineReason ?? 'Bilinmeyen hata'}`
      : engineStatus === 'loading'
        ? 'Stockfish UCI başlatılıyor...'
        : 'Stockfish hazır (tıklayarak kapatabilirsiniz)';

  return (
    <div
      className="liquid-canvas text-slate-100 h-screen w-full overflow-hidden"
      style={{ '--sidebar-w': `${sidebarWidthPx}px` } as React.CSSProperties}
    >
      <div className="ambient-orb ambient-orb-1" />
      <div className="ambient-orb ambient-orb-2" />
      <div className="ambient-orb ambient-orb-3" />

      <div className="relative z-10 flex h-full w-full flex-col sm:flex-row sm:gap-3 sm:p-3">
        {/* Desktop & Half-Screen Floating Glass Sidebar (auto-collapses to 60px icon rail < 1200px) */}
        <aside
          className="hidden sm:flex shrink-0 flex-col h-full transition-[width] duration-200"
          style={{ width: `${sidebarWidthPx}px` }}
        >
          <div
            className={`glass-dock flex h-full flex-col justify-between rounded-[22px] ${
              isSidebarCollapsed ? 'px-1.5 py-3 items-center' : 'p-3.5'
            }`}
          >
            <div className={`space-y-4 ${isSidebarCollapsed ? 'w-full flex flex-col items-center' : ''}`}>
              <div
                className={`flex items-center ${
                  isSidebarCollapsed ? 'flex-col gap-2' : 'justify-between gap-2 px-1 pt-0.5'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400/35 to-indigo-500/35 border border-white/25 shadow-inner"
                    title="MyChessCoach — Açılış Antrenörü"
                  >
                    <Sparkles className="h-4 w-4 text-sky-200" />
                  </div>
                  {!isSidebarCollapsed && (
                    <div className="min-w-0">
                      <h1 className="text-sm font-semibold tracking-tight text-white truncate">
                        MyChessCoach
                      </h1>
                      <p className="text-[11px] text-slate-400 truncate">Açılış Antrenörü</p>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setManualCollapsed(!isSidebarCollapsed)}
                  title={isSidebarCollapsed ? 'Kenar çubuğunu genişlet' : 'Kenar çubuğunu daralt'}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white transition cursor-pointer"
                >
                  {isSidebarCollapsed ? (
                    <PanelLeftOpen className="h-4 w-4" />
                  ) : (
                    <PanelLeftClose className="h-4 w-4" />
                  )}
                </button>
              </div>

              <nav className={`space-y-1 ${isSidebarCollapsed ? 'w-full flex flex-col items-center' : ''}`} aria-label="Ana menü">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onTabChange(item.id)}
                      title={item.label}
                      className={`group relative flex items-center transition-all cursor-pointer ${
                        isSidebarCollapsed
                          ? 'h-10 w-10 justify-center rounded-xl'
                          : 'w-full justify-between rounded-2xl px-3 py-2.5 text-sm font-medium'
                      } ${
                        active
                          ? 'bg-white/[0.15] text-white border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                          : 'text-slate-300/85 hover:bg-white/[0.08] hover:text-white border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-sky-300' : 'text-slate-400 group-hover:text-slate-200'
                          }`}
                        />
                        {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {item.id === 'trainer' && dueCount > 0 &&
                        (isSidebarCollapsed ? (
                          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-sky-400 px-1 text-[9px] font-bold text-slate-950">
                            {dueCount}
                          </span>
                        ) : (
                          <span className="rounded-full bg-sky-400/20 px-2 py-0.5 text-xs font-semibold text-sky-200 border border-sky-300/30">
                            {dueCount}
                          </span>
                        ))}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div
              className={`border-t border-white/10 pt-3 ${
                isSidebarCollapsed ? 'flex flex-col items-center gap-2 w-full' : 'space-y-2'
              }`}
            >
              <button
                type="button"
                onClick={onOpenOcr}
                title="Fotoğraftan Tara (OCR — Ctrl+V)"
                className={
                  isSidebarCollapsed
                    ? 'flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-400/12 text-emerald-200 border border-emerald-300/25 hover:bg-emerald-400/20 transition cursor-pointer'
                    : 'flex w-full items-center justify-between rounded-xl bg-emerald-400/12 px-3 py-2 text-xs font-medium text-emerald-100 border border-emerald-300/25 hover:bg-emerald-400/20 transition cursor-pointer'
                }
              >
                <span className="flex items-center gap-2">
                  <Camera className="h-4 w-4 text-emerald-300 shrink-0" />
                  {!isSidebarCollapsed && 'Fotoğraftan Tara'}
                </span>
                {!isSidebarCollapsed && (
                  <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-emerald-200">
                    Ctrl+V
                  </kbd>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleStockfish}
                title={engineTooltip}
                className={
                  isSidebarCollapsed
                    ? 'relative flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.06] text-slate-200 border border-white/10 hover:bg-white/[0.12] transition cursor-pointer'
                    : 'flex w-full items-center justify-between rounded-xl bg-white/[0.06] px-3 py-2 text-xs font-medium text-slate-200 border border-white/10 hover:bg-white/[0.11] transition cursor-pointer'
                }
              >
                <span className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-sky-300 shrink-0" />
                  {!isSidebarCollapsed && 'Stockfish'}
                </span>
                {isSidebarCollapsed ? (
                  <span className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${engineDotClass}`} />
                ) : (
                  <span className="flex items-center gap-1.5">
                    <span className={`h-2.5 w-2.5 rounded-full ${engineDotClass}`} />
                    <span className="text-xs text-slate-300">
                      {!stockfishEnabled
                        ? 'Kapalı'
                        : engineStatus === 'ready'
                          ? 'Hazır'
                          : engineStatus === 'loading'
                            ? 'Yükleniyor'
                            : 'Hata'}
                    </span>
                  </span>
                )}
              </button>

              {!isSidebarCollapsed && stockfishEnabled && engineStatus === 'unavailable' && engineReason && (
                <div
                  className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-2.5 py-1.5 text-[11px] text-rose-200 leading-snug"
                  title={engineReason}
                >
                  {engineReason}
                </div>
              )}

              <div className={isSidebarCollapsed ? 'flex flex-col gap-2' : 'grid grid-cols-2 gap-2'}>
                <button
                  type="button"
                  onClick={onToggleSound}
                  className={isSidebarCollapsed ? 'glass-btn h-9 w-9 p-0' : 'glass-btn px-2.5 py-2 text-xs'}
                  title={soundEnabled ? 'Ses açık (kapat)' : 'Sessiz (aç)'}
                >
                  {soundEnabled ? (
                    <Volume2 className="h-4 w-4 text-emerald-300" />
                  ) : (
                    <VolumeX className="h-4 w-4 text-slate-400" />
                  )}
                  {!isSidebarCollapsed && (soundEnabled ? 'Ses' : 'Sessiz')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBusyMsg(null);
                    onSettingsOpenChange(true);
                  }}
                  className={isSidebarCollapsed ? 'glass-btn h-9 w-9 p-0' : 'glass-btn px-2.5 py-2 text-xs'}
                  title="Ayarlar & Yedekleme"
                >
                  <Settings className="h-4 w-4 text-slate-300" />
                  {!isSidebarCollapsed && 'Ayarlar'}
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Mobile Top Bar (< 640px) */}
        <header className="glass-dock shrink-0 mx-3 mt-2 flex items-center justify-between rounded-2xl px-3.5 py-2.5 sm:hidden">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400/35 to-indigo-500/35 border border-white/25">
              <Sparkles className="h-4 w-4 text-sky-200" />
            </div>
            <span className="text-sm font-semibold text-white">MyChessCoach</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenOcr}
              className="glass-btn px-2.5 py-1.5 text-xs text-emerald-200 border-emerald-300/30"
              title="Fotoğraftan Tara (OCR)"
            >
              <Camera className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleStockfish}
              className="glass-btn px-2.5 py-1.5 text-xs"
              title={engineTooltip}
            >
              <span className={`h-2 w-2 rounded-full ${engineDotClass}`} />
              <Cpu className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={onToggleSound} className="glass-btn p-1.5" title="Ses">
              {soundEnabled ? <Volume2 className="h-4 w-4 text-emerald-300" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setBusyMsg(null);
                onSettingsOpenChange(true);
              }}
              className="glass-btn p-1.5"
              title="Ayarlar"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Full-Viewport Scrollable Main Content */}
        <main className="flex-1 min-w-0 h-full overflow-y-auto overflow-x-hidden px-3 pb-24 pt-2 sm:px-0.5 sm:pb-2 sm:pt-0">
          {children}
        </main>

        {/* Mobile Floating Bottom Dock (< 640px) */}
        <nav
          aria-label="Mobil menü"
          className="glass-dock fixed bottom-3 left-3 right-3 z-30 flex items-center justify-around rounded-2xl px-2 py-1.5 sm:hidden"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`relative flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  active ? 'bg-white/[0.14] text-sky-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
                {item.id === 'trainer' && dueCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-sky-400 px-1 text-[10px] font-bold text-slate-950">
                    {dueCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Settings & Lichess Token Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
          onClick={() => onSettingsOpenChange(false)}
        >
          <div
            className="glass-panel w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-white">Ayarlar &amp; Yedekleme</h2>
                <p className="text-xs text-slate-400">Lichess Token, başlangıç paketleri ve yerel veritabanı</p>
              </div>
              <button
                type="button"
                onClick={() => onSettingsOpenChange(false)}
                className="glass-btn p-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              {/* Lichess Personal API Token */}
              <div className="glass-panel-soft p-4 space-y-3 border-sky-400/20">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-sky-300" />
                    Lichess API Token (Açılış Gezgini)
                  </h3>
                  <a
                    href="https://lichess.org/account/oauth/token/create?description=MyChessCoach"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-sky-300 hover:text-sky-200 underline"
                  >
                    Ücretsiz Token Al
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Lichess Explorer HTTP 401 uyarısını çözmek için ücretsiz kişisel erişim anahtarınızı (herhangi bir özel izin işaretlemeden) buraya yapıştırabilirsiniz. Yalnızca cihazınızda saklanır.
                </p>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={tokenDraft}
                    onChange={(e) => setTokenDraft(e.target.value)}
                    placeholder="lip_xxxxxxxxxxxxxxxxxxxx"
                    className="glass-input flex-1 px-3 py-2 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveToken()}
                    className="glass-btn glass-btn-primary px-4 py-2 text-xs shrink-0"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Kaydet
                  </button>
                </div>
              </div>

              {/* Gemini Vision API Key (Board OCR Mode A) */}
              <div className="glass-panel-soft p-4 space-y-3 border-emerald-400/20">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Camera className="h-4 w-4 text-emerald-300" />
                    Gemini Vision API Key (Tahta OCR — Opsiyonel)
                  </h3>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-emerald-300 hover:text-emerald-200 underline"
                  >
                    Ücretsiz Anahtar Al
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Kamera fotoğrafları, YouTube kareleri ve her türlü tahta temasında en yüksek doğruluk için ücretsiz Google AI Studio anahtarınızı ekleyin. Boş bırakılırsa %100 çevrimdışı yerel CV motoru çalışır.
                </p>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={geminiKeyDraft}
                    onChange={(e) => setGeminiKeyDraft(e.target.value)}
                    placeholder="AIzaSy..."
                    className="glass-input flex-1 px-3 py-2 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveGeminiKey()}
                    className="glass-btn glass-btn-emerald px-4 py-2 text-xs shrink-0"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Kaydet
                  </button>
                </div>
              </div>

              <div className="glass-panel-soft p-4 space-y-2.5">
                <h3 className="text-sm font-semibold text-white">Başlangıç Repertuvar Paketleri</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Trompowsky Saldırısı (Beyaz), Caro-Kann Savunması ve Slav Savunması (Siyah) paketlerini tüm Türkçe açıklamaları ve oklarıyla ilk haline döndürür. Özel repertuvarlarınız korunur.
                </p>
                <button
                  type="button"
                  onClick={handleReset}
                  className="glass-btn px-3.5 py-2 text-xs text-amber-200 border-amber-300/30"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Varsayılan Repertuvarları Sıfırla
                </button>
              </div>

              <div className="glass-panel-soft p-4 space-y-2.5">
                <h3 className="text-sm font-semibold text-white">Tam JSON Yedekleme</h3>
                <p className="text-xs text-slate-400">
                  Tüm repertuvarlarınızı, FSRS kartlarınızı ve çalışma geçmişinizi tek bir JSON dosyası olarak dışa veya içe aktarın.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void onExportBackup()}
                    className="glass-btn glass-btn-primary px-3.5 py-2 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    JSON Yedek İndir
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="glass-btn px-3.5 py-2 text-xs"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    JSON Yedek Yükle
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={handleImportChange}
                  />
                </div>
              </div>

              <div className="glass-panel-soft p-4 space-y-1.5">
                <h3 className="text-sm font-semibold text-white">Klavye Kısayolları</h3>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-300 pt-1">
                  <div><kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[11px]">Ctrl+V</kbd> Fotoğraftan tahta tara (OCR)</div>
                  <div><kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[11px]">←</kbd> / <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[11px]">→</kbd> Hamlede gezin</div>
                  <div><kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[11px]">F</kbd> Tahtayı çevir</div>
                  <div><kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[11px]">H</kbd> İpucu göster</div>
                  <div><kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[11px]">Sağ Tık</kbd> Ok / kare çiz</div>
                </div>
              </div>
            </div>

            {busyMsg && (
              <div className="rounded-xl bg-sky-400/15 border border-sky-300/30 px-3.5 py-2.5 text-xs text-sky-100">
                {busyMsg}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
