import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  exportFullBackup,
  getSetting,
  importFullBackup,
  setSetting,
  SETTING_KEYS,
  type BackupPayload,
} from './db/database';
import {
  ensureStarterRepertoiresSeeded,
  resetStarterRepertoires,
} from './data/seedRepertoires';
import { fileToDataUrl } from './lib/boardOcr';
import { clearExplorerCache, type ExplorerBracket } from './lib/explorerApi';
import { isCardDue } from './lib/fsrsEngine';
import { useI18n } from './lib/i18n';
import { soundEngine } from './lib/sound';
import { stockfishEngine, type EngineStatus } from './lib/stockfishWorker';
import { AccountAnalyzerView } from './components/AccountAnalyzerView';
import { BoardOcrModal } from './components/BoardOcrModal';
import { BotView } from './components/BotView';
import { GlassLayout, type NavTab } from './components/GlassLayout';
import { RepertoireView } from './components/RepertoireView';
import { StatsHeatmap } from './components/StatsHeatmap';
import { TrainerView } from './components/TrainerView';

function isEditableElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(el.isContentEditable);
}

export const App: React.FC = () => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<NavTab>('trainer');
  const [bootReady, setBootReady] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [stockfishEnabled, setStockfishEnabled] = useState(false);
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('idle');
  const [engineReason, setEngineReason] = useState<string | null>(null);
  const [explorerBracket, setExplorerBracket] = useState<ExplorerBracket>('1400-1800');
  const [lichessToken, setLichessToken] = useState('');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trainerJumpRepId, setTrainerJumpRepId] = useState<string | null>(null);

  // Chessboard OCR Modal + Cross-View FEN Handoff
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrInitialImage, setOcrInitialImage] = useState<string | null>(null);
  const [botExternalFen, setBotExternalFen] = useState<string | null>(null);
  const [repertoireExternalFen, setRepertoireExternalFen] = useState<string | null>(null);

  const lastPasteHandledRef = useRef<number>(0);

  useEffect(() => {
    let mounted = true;
    (async () => {
      await ensureStarterRepertoiresSeeded();
      const [snd, sf, bracket, token, geminiKey] = await Promise.all([
        getSetting<boolean>(SETTING_KEYS.soundEnabled, true),
        getSetting<boolean>(SETTING_KEYS.stockfishEnabled, false),
        getSetting<ExplorerBracket>(SETTING_KEYS.explorerBracket, '1400-1800'),
        getSetting<string>(SETTING_KEYS.lichessApiToken, ''),
        getSetting<string>(SETTING_KEYS.geminiApiKey, ''),
      ]);
      if (!mounted) return;
      setSoundEnabled(snd);
      soundEngine.setEnabled(snd);
      setStockfishEnabled(sf);
      setExplorerBracket(bracket);
      setLichessToken(token);
      setGeminiApiKey(geminiKey);
      setBootReady(true);
      if (sf) {
        void stockfishEngine.init();
      }
    })();

    const unsub = stockfishEngine.subscribeStatus((st, reason) => {
      setEngineStatus(st);
      setEngineReason(reason);
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const openOcrWithImage = useCallback((dataUrl: string | null) => {
    setOcrInitialImage(dataUrl);
    setOcrOpen(true);
  }, []);

  // Global Ctrl+V listener (window paste + Electron native clipboard.readImage fallback)
  useEffect(() => {
    const tryElectronClipboardImage = async (): Promise<boolean> => {
      const desktopClip = window.myChessCoachDesktop?.clipboard;
      if (!desktopClip) return false;
      try {
        const dataUrl = await desktopClip.readImageDataUrl();
        if (dataUrl) {
          lastPasteHandledRef.current = Date.now();
          openOcrWithImage(dataUrl);
          return true;
        }
      } catch {
        // ignore IPC error
      }
      return false;
    };

    const onPaste = (e: ClipboardEvent) => {
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;

      const items = e.clipboardData?.items ? Array.from(e.clipboardData.items) : [];
      const imgItem = items.find((it) => it.type.startsWith('image/'));
      if (imgItem) {
        const file = imgItem.getAsFile();
        if (file) {
          e.preventDefault();
          lastPasteHandledRef.current = Date.now();
          void fileToDataUrl(file).then((url) => openOcrWithImage(url));
          return;
        }
      }

      // Fallback to Electron native clipboard if DOM clipboard lacks image bytes
      if (window.myChessCoachDesktop?.clipboard) {
        void tryElectronClipboardImage();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'v') return;
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;
      if (!window.myChessCoachDesktop?.clipboard) return;

      // Let DOM paste event fire first; if it did not capture an image within 70ms, read Electron native clipboard
      const triggeredAt = Date.now();
      window.setTimeout(() => {
        if (lastPasteHandledRef.current >= triggeredAt - 20) return;
        void tryElectronClipboardImage();
      }, 70);
    };

    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openOcrWithImage]);

  const repertoires = useLiveQuery(() => db.repertoires.toArray(), [], []);
  const nodes = useLiveQuery(() => db.nodes.toArray(), [], []);
  const cards = useLiveQuery(() => db.fsrsCards.toArray(), [], []);
  const analyzedGames = useLiveQuery(
    () => db.analyzedGames.orderBy('playedAt').reverse().toArray(),
    [],
    [],
  );
  const reviewLogs = useLiveQuery(() => db.reviewLogs.toArray(), [], []);

  const nowMs = Date.now();
  const dueCount = cards.filter((c) => isCardDue(c, nowMs)).length;

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    soundEngine.setEnabled(next);
    void setSetting(SETTING_KEYS.soundEnabled, next);
    if (next) soundEngine.play('move');
  };

  const handleToggleStockfish = () => {
    const next = !stockfishEnabled;
    setStockfishEnabled(next);
    void setSetting(SETTING_KEYS.stockfishEnabled, next);
    if (next) {
      void stockfishEngine.init();
    } else {
      stockfishEngine.stopSearch();
    }
  };

  const handleBracketChange = (b: ExplorerBracket) => {
    setExplorerBracket(b);
    void setSetting(SETTING_KEYS.explorerBracket, b);
  };

  const handleSaveLichessToken = async (token: string) => {
    setLichessToken(token);
    clearExplorerCache();
    await setSetting(SETTING_KEYS.lichessApiToken, token);
  };

  const handleSaveGeminiApiKey = async (apiKey: string) => {
    setGeminiApiKey(apiKey);
    await setSetting(SETTING_KEYS.geminiApiKey, apiKey);
  };

  const handleExportBackup = async () => {
    const payload = await exportFullBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${t('app.backupFilenamePrefix')}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (file: File) => {
    const text = await file.text();
    const parsed = JSON.parse(text) as BackupPayload;
    await importFullBackup(parsed);
  };

  const handleJumpToTrainer = (repertoireId: string) => {
    setTrainerJumpRepId(repertoireId);
    setActiveTab('trainer');
  };

  const handleOcrPlayInBot = (fen: string) => {
    setBotExternalFen(fen);
    setOcrOpen(false);
    setActiveTab('bot');
  };

  const handleOcrOpenInRepertoire = (fen: string) => {
    setRepertoireExternalFen(fen);
    setOcrOpen(false);
    if (!stockfishEnabled) {
      setStockfishEnabled(true);
      void setSetting(SETTING_KEYS.stockfishEnabled, true);
      void stockfishEngine.init();
    }
    setActiveTab('repertoire');
  };

  return (
    <GlassLayout
      activeTab={activeTab}
      onTabChange={setActiveTab}
      dueCount={dueCount}
      soundEnabled={soundEnabled}
      onToggleSound={handleToggleSound}
      stockfishEnabled={stockfishEnabled}
      engineStatus={engineStatus}
      engineReason={engineReason}
      onToggleStockfish={handleToggleStockfish}
      lichessToken={lichessToken}
      onSaveLichessToken={handleSaveLichessToken}
      geminiApiKey={geminiApiKey}
      onSaveGeminiApiKey={handleSaveGeminiApiKey}
      onOpenOcr={() => openOcrWithImage(null)}
      settingsOpen={settingsOpen}
      onSettingsOpenChange={setSettingsOpen}
      onResetStarters={() => resetStarterRepertoires(true)}
      onExportBackup={handleExportBackup}
      onImportBackup={handleImportBackup}
    >
      {!bootReady ? (
        <div className="glass-panel flex min-h-[60vh] items-center justify-center p-10 text-base text-slate-300">
          {t('app.loadingDb')}
        </div>
      ) : (
        <>
          {activeTab === 'trainer' && (
            <TrainerView
              repertoires={repertoires}
              nodes={nodes}
              cards={cards}
              initialRepertoireId={trainerJumpRepId}
              stockfishEnabled={stockfishEnabled}
              engineStatus={engineStatus}
              engineReason={engineReason}
              onClearInitialScope={() => setTrainerJumpRepId(null)}
            />
          )}

          {activeTab === 'repertoire' && (
            <RepertoireView
              repertoires={repertoires}
              nodes={nodes}
              analyzedGames={analyzedGames}
              lichessToken={lichessToken}
              onOpenSettings={() => setSettingsOpen(true)}
              stockfishEnabled={stockfishEnabled}
              engineStatus={engineStatus}
              engineReason={engineReason}
              explorerBracket={explorerBracket}
              onExplorerBracketChange={handleBracketChange}
              externalAnalysisFen={repertoireExternalFen}
              onClearExternalAnalysisFen={() => setRepertoireExternalFen(null)}
              onOpenOcr={() => openOcrWithImage(null)}
            />
          )}

          {activeTab === 'bot' && (
            <BotView
              stockfishEnabled={stockfishEnabled}
              engineStatus={engineStatus}
              engineReason={engineReason}
              externalStartFen={botExternalFen}
              onClearExternalStartFen={() => setBotExternalFen(null)}
              onOpenOcr={() => openOcrWithImage(null)}
              onSendToRepertoire={handleOcrOpenInRepertoire}
            />
          )}

          {activeTab === 'analyzer' && (
            <AccountAnalyzerView
              repertoires={repertoires}
              nodes={nodes}
              analyzedGames={analyzedGames}
              stockfishEnabled={stockfishEnabled}
              engineStatus={engineStatus}
              onJumpToTrainer={handleJumpToTrainer}
            />
          )}

          {activeTab === 'stats' && (
            <StatsHeatmap
              repertoires={repertoires}
              cards={cards}
              reviewLogs={reviewLogs}
              onTrainRepertoire={handleJumpToTrainer}
            />
          )}
        </>
      )}

      <BoardOcrModal
        open={ocrOpen}
        initialImageDataUrl={ocrInitialImage}
        geminiApiKey={geminiApiKey}
        onClose={() => setOcrOpen(false)}
        onOpenSettings={() => setSettingsOpen(true)}
        onPlayInBot={handleOcrPlayInBot}
        onOpenInRepertoire={handleOcrOpenInRepertoire}
      />
    </GlassLayout>
  );
};

export default App;
