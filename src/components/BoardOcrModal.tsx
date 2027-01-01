import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Eraser,
  Flame,
  Loader2,
  RefreshCw,
  RotateCw,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  EMPTY_MATRIX,
  PIECE_SVG_STRINGS,
  START_MATRIX,
  buildFenFromMatrix,
  coordsToSquare,
  fileToDataUrl,
  getMatrixSquare,
  inferDefaultCastling,
  matrixToPlacement,
  parseFullFen,
  rotateMatrix180,
  rotateSquare180,
  scanChessboardImage,
  setMatrixSquare,
  validatePositionFen,
  type CastlingRights,
  type CellChar,
  type CropBox,
  type PieceCode,
} from '../lib/boardOcr';

interface BoardOcrModalProps {
  open: boolean;
  initialImageDataUrl: string | null;
  geminiApiKey: string;
  onClose: () => void;
  onOpenSettings: () => void;
  onPlayInBot: (fen: string) => void;
  onOpenInRepertoire: (fen: string) => void;
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const PIECE_LABEL_TR: Record<PieceCode, string> = {
  K: 'Beyaz Şah',
  Q: 'Beyaz Vezir',
  R: 'Beyaz Kale',
  B: 'Beyaz Fil',
  N: 'Beyaz At',
  P: 'Beyaz Piyon',
  k: 'Siyah Şah',
  q: 'Siyah Vezir',
  r: 'Siyah Kale',
  b: 'Siyah Fil',
  n: 'Siyah At',
  p: 'Siyah Piyon',
};

const WHITE_PALETTE: PieceCode[] = ['K', 'Q', 'R', 'B', 'N', 'P'];
const BLACK_PALETTE: PieceCode[] = ['k', 'q', 'r', 'b', 'n', 'p'];

function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const BoardOcrModal: React.FC<BoardOcrModalProps> = ({
  open,
  initialImageDataUrl,
  geminiApiKey,
  onClose,
  onOpenSettings,
  onPlayInBot,
  onOpenInRepertoire,
}) => {
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(initialImageDataUrl);
  const [scanning, setScanning] = useState(false);
  const [scanMode, setScanMode] = useState<'gemini' | 'offline'>(
    geminiApiKey.trim() ? 'gemini' : 'offline',
  );
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // Interactive crop box (normalized 0..1 relative to image)
  const [cropBox, setCropBox] = useState<CropBox>({ x: 0.05, y: 0.05, width: 0.9, height: 0.9 });

  // Editable board state (canonical White-bottom 8x8 matrix)
  const [rows, setRows] = useState<string[]>(START_MATRIX);
  const [bottomColor, setBottomColor] = useState<'white' | 'black'>('white');
  const [turn, setTurn] = useState<'w' | 'b'>('w');
  const [castling, setCastling] = useState<CastlingRights>({ K: true, Q: true, k: true, q: true });
  const [uncertain, setUncertain] = useState<string[]>([]);
  const [activeBrush, setActiveBrush] = useState<CellChar>('P');
  const [fenDraft, setFenDraft] = useState<string>('');
  const [copiedToast, setCopiedToast] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageWrapRef = useRef<HTMLDivElement>(null);
  const cgContainerRef = useRef<HTMLDivElement>(null);
  const cgApiRef = useRef<Api | null>(null);
  const dragStateRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    startBox: CropBox;
  } | null>(null);

  const computedFen = useMemo(
    () => buildFenFromMatrix(rows, turn, castling),
    [rows, turn, castling],
  );

  const validation = useMemo(() => validatePositionFen(computedFen), [computedFen]);

  useEffect(() => {
    setFenDraft(computedFen);
  }, [computedFen]);

  const runScan = useCallback(
    async (dataUrl: string, manualCrop?: CropBox) => {
      setScanning(true);
      setScanWarning(null);
      try {
        const result = await scanChessboardImage(dataUrl, {
          geminiApiKey,
          manualCropBox: manualCrop,
        });
        setScanMode(result.mode);
        setRows(result.rows);
        setBottomColor(result.bottomColor);
        setTurn(result.turn);
        setCastling(result.castling);
        setUncertain(result.uncertain);
        setCropBox(result.cropBox);
        setScanWarning(result.warning ?? null);
      } catch (err) {
        setScanWarning(
          err instanceof Error ? err.message : 'Tahta taranırken bir hata oluştu.',
        );
      } finally {
        setScanning(false);
      }
    },
    [geminiApiKey],
  );

  // Sync incoming initial image whenever modal opens with a pasted image
  useEffect(() => {
    if (!open) return;
    if (initialImageDataUrl) {
      setImageDataUrl(initialImageDataUrl);
      void runScan(initialImageDataUrl);
    } else {
      setImageDataUrl(null);
      setScanWarning(null);
      setUncertain([]);
    }
  }, [open, initialImageDataUrl, runScan]);

  // Mount & update live preview Chessground board (supports arbitrary / sparse / temporarily illegal positions)
  useEffect(() => {
    if (!open || !imageDataUrl) return;
    const el = cgContainerRef.current;
    if (!el) return;

    const api = Chessground(el, {
      fen: matrixToPlacement(rows),
      orientation: bottomColor,
      coordinates: true,
      viewOnly: true,
      animation: { enabled: false },
      drawable: {
        enabled: false,
        visible: true,
      },
    });
    cgApiRef.current = api;

    let rafId: number | null = null;
    const scheduleRedraw = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        api.redrawAll();
      });
    };
    scheduleRedraw();

    const ro = new ResizeObserver(scheduleRedraw);
    ro.observe(el);
    window.addEventListener('resize', scheduleRedraw);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleRedraw);
      ro.disconnect();
      api.destroy();
      cgApiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, Boolean(imageDataUrl)]);

  useEffect(() => {
    const api = cgApiRef.current;
    if (!api) return;
    const shapes: DrawShape[] = uncertain.map((sq) => ({
      orig: sq as Key,
      brush: 'yellow',
    }));
    api.set({
      fen: matrixToPlacement(rows),
      orientation: bottomColor,
      drawable: {
        autoShapes: shapes,
      },
    });
  }, [rows, bottomColor, uncertain]);

  const handleLoadImageBlob = useCallback(
    async (blob: Blob) => {
      const dataUrl = await fileToDataUrl(blob);
      setImageDataUrl(dataUrl);
      void runScan(dataUrl);
    },
    [runScan],
  );

  const handlePasteFromClipboardButton = async () => {
    try {
      // 1. Electron native clipboard fallback (most reliable for Snipping Tool / screenshots)
      const desktopClip = window.myChessCoachDesktop?.clipboard;
      if (desktopClip) {
        const dataUrl = await desktopClip.readImageDataUrl();
        if (dataUrl) {
          setImageDataUrl(dataUrl);
          void runScan(dataUrl);
          return;
        }
      }
      // 2. Standard Async Clipboard API
      if (navigator.clipboard && 'read' in navigator.clipboard) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            await handleLoadImageBlob(blob);
            return;
          }
        }
      }
      setScanWarning('Panoda satranç tahtası görseli bulunamadı. Önce ekran görüntüsü kopyalayın.');
    } catch {
      setScanWarning('Pano okunamadı — doğrudan Ctrl+V yapabilir veya görsel sürükleyebilirsiniz.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await handleLoadImageBlob(file);
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
    if (file) {
      await handleLoadImageBlob(file);
    }
  };

  // Interactive 4-corner + drag-move crop overlay handlers
  const beginCropDrag = (handle: DragHandle, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startBox: { ...cropBox },
    };
  };

  const moveCropDrag = (e: React.PointerEvent) => {
    const st = dragStateRef.current;
    const wrap = imageWrapRef.current;
    if (!st || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - st.startX) / rect.width;
    const dy = (e.clientY - st.startY) / rect.height;
    const b = st.startBox;
    const minSize = 0.12;

    if (st.handle === 'move') {
      const nx = Math.max(0, Math.min(1 - b.width, b.x + dx));
      const ny = Math.max(0, Math.min(1 - b.height, b.y + dy));
      setCropBox({ ...b, x: nx, y: ny });
      return;
    }

    let left = b.x;
    let top = b.y;
    let right = b.x + b.width;
    let bottom = b.y + b.height;

    if (st.handle === 'nw' || st.handle === 'sw') {
      left = Math.max(0, Math.min(right - minSize, b.x + dx));
    }
    if (st.handle === 'ne' || st.handle === 'se') {
      right = Math.min(1, Math.max(left + minSize, b.x + b.width + dx));
    }
    if (st.handle === 'nw' || st.handle === 'ne') {
      top = Math.max(0, Math.min(bottom - minSize, b.y + dy));
    }
    if (st.handle === 'sw' || st.handle === 'se') {
      bottom = Math.min(1, Math.max(top + minSize, b.y + b.height + dy));
    }

    setCropBox({
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    });
  };

  const endCropDrag = () => {
    dragStateRef.current = null;
  };

  // Click-to-edit any square directly on the Chessground preview board
  const handleBoardSquareClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    if (relX < 0 || relX >= 1 || relY < 0 || relY >= 1) return;

    const visCol = Math.min(7, Math.max(0, Math.floor(relX * 8)));
    const visRow = Math.min(7, Math.max(0, Math.floor(relY * 8)));

    const row = bottomColor === 'white' ? visRow : 7 - visRow;
    const col = bottomColor === 'white' ? visCol : 7 - visCol;
    const sq = coordsToSquare(row, col);

    const existing = getMatrixSquare(rows, sq);
    const nextChar: CellChar = activeBrush === '1' || existing === activeBrush ? '1' : activeBrush;

    const updatedRows = setMatrixSquare(rows, sq, nextChar);
    setRows(updatedRows);
    setUncertain((prev) => prev.filter((u) => u !== sq));
  };

  // Rotate 180° when toggling Alttaki Renk (Beyaz / Siyah)
  const handleSwitchBottomColor = (target: 'white' | 'black') => {
    if (target === bottomColor) return;
    const rotated = rotateMatrix180(rows);
    setRows(rotated);
    setBottomColor(target);
    setUncertain((prev) => prev.map(rotateSquare180));
    setCastling(inferDefaultCastling(rotated));
  };

  const handleFenInputChange = (val: string) => {
    setFenDraft(val);
    const parsed = parseFullFen(val);
    if (parsed) {
      setRows(parsed.rows);
      setTurn(parsed.turn);
      setCastling(parsed.castling);
      setUncertain([]);
    }
  };

  const handleCopyFen = async () => {
    try {
      await navigator.clipboard.writeText(computedFen);
      setCopiedToast(true);
      window.setTimeout(() => setCopiedToast(false), 1800);
    } catch {
      // ignore clipboard write error
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => void handleDrop(e)}
    >
      {/* Non-ancestor sibling backdrop so ZERO ancestors of .cg-wrap ever apply backdrop-filter */}
      <div
        className="absolute inset-0 bg-black/75 backdrop-blur-md"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`glass-panel relative z-10 w-full max-w-[1160px] max-h-[94vh] overflow-y-auto p-5 sm:p-6 space-y-5 transition ${
          dragOver ? 'ring-2 ring-emerald-400/70' : ''
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400/30 to-sky-500/30 border border-emerald-300/30">
              <Camera className="h-5 w-5 text-emerald-200" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-semibold text-white">
                  Satranç Tahtası OCR — Fotoğraftan FEN Tarayıcı
                </h2>
                <span
                  className={`glass-pill text-[11px] ${
                    scanMode === 'gemini'
                      ? 'bg-violet-500/20 text-violet-200 border-violet-300/35'
                      : 'bg-sky-500/15 text-sky-200 border-sky-300/30'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  {scanMode === 'gemini' ? 'Gemini 2.5 Flash Vision' : 'Çevrimdışı Yerel CV'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Her yerden <kbd className="rounded bg-white/10 px-1 py-0.5 text-[10px]">Ctrl+V</kbd> yapıştırın, sürükleyip bırakın veya dosya yükleyin
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {imageDataUrl && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="glass-btn px-3 py-1.5 text-xs"
              >
                <Upload className="h-3.5 w-3.5" />
                Başka Görsel
              </button>
            )}
            <button type="button" onClick={onClose} className="glass-btn p-2" title="Kapat">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handleFileChange(e)}
        />

        {/* Empty Upload / Paste Landing State */}
        {!imageDataUrl ? (
          <div className="glass-panel-soft border-dashed border-2 border-white/20 p-10 flex flex-col items-center justify-center text-center space-y-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-400/15 border border-emerald-300/30">
              <Camera className="h-8 w-8 text-emerald-200" />
            </div>
            <div className="space-y-1 max-w-md">
              <h3 className="text-base font-semibold text-white">
                Satranç Tahtası Ekran Görüntüsü veya Fotoğrafı Yükleyin
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Lichess, Chess.com, YouTube veya kamera fotoğrafını panoya kopyalayıp{' '}
                <strong className="text-slate-200">Ctrl+V</strong> ile yapıştırabilir veya buraya sürükleyip bırakabilirsiniz.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handlePasteFromClipboardButton()}
                className="glass-btn glass-btn-emerald px-4 py-2.5 text-xs"
              >
                <ClipboardPaste className="h-4 w-4" />
                Panodan Yapıştır (Ctrl+V)
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="glass-btn glass-btn-primary px-4 py-2.5 text-xs"
              >
                <Upload className="h-4 w-4" />
                Görsel Dosyası Seç
              </button>
            </div>
            {scanWarning && (
              <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 px-3.5 py-2 text-xs text-amber-100">
                {scanWarning}
              </div>
            )}
          </div>
        ) : (
          /* Two-Column Interactive Verification & Quick-Fix Workspace */
          <div className="grid gap-5 lg:grid-cols-2 items-start">
            {/* LEFT PANEL: Pasted Image + Interactive Green 8x8 Crop Grid Overlay */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  1. Kaynak Görsel &amp; 8×8 Yeşil Hizalama Izgarası
                </span>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => void runScan(imageDataUrl, cropBox)}
                  className="glass-btn glass-btn-emerald px-3 py-1.5 text-xs"
                >
                  {scanning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Izgarayı Yeniden Tara
                </button>
              </div>

              <div className="glass-panel-soft p-3 flex items-center justify-center min-h-[340px] bg-black/40 overflow-hidden">
                <div
                  ref={imageWrapRef}
                  className="relative inline-block max-w-full select-none touch-none"
                  onPointerMove={moveCropDrag}
                  onPointerUp={endCropDrag}
                  onPointerCancel={endCropDrag}
                >
                  <img
                    src={imageDataUrl}
                    alt="Taranan satranç tahtası"
                    draggable={false}
                    className="block max-h-[390px] max-w-full w-auto h-auto rounded-lg pointer-events-none select-none"
                  />

                  {/* Draggable & Resizable Emerald 8x8 Grid Overlay */}
                  <div
                    onPointerDown={(e) => beginCropDrag('move', e)}
                    style={{
                      left: `${cropBox.x * 100}%`,
                      top: `${cropBox.y * 100}%`,
                      width: `${cropBox.width * 100}%`,
                      height: `${cropBox.height * 100}%`,
                    }}
                    className="absolute border-2 border-emerald-400 bg-emerald-400/[0.06] shadow-[0_0_0_9999px_rgba(0,0,0,0.42)] cursor-move"
                  >
                    {/* Internal 8x8 grid lines */}
                    {[1, 2, 3, 4, 5, 6, 7].map((k) => (
                      <React.Fragment key={k}>
                        <div
                          className="absolute top-0 bottom-0 w-px bg-emerald-400/65 pointer-events-none"
                          style={{ left: `${(k / 8) * 100}%` }}
                        />
                        <div
                          className="absolute left-0 right-0 h-px bg-emerald-400/65 pointer-events-none"
                          style={{ top: `${(k / 8) * 100}%` }}
                        />
                      </React.Fragment>
                    ))}

                    {/* 4 Corner Handles */}
                    {(
                      [
                        ['nw', '-left-2 -top-2 cursor-nwse-resize'],
                        ['ne', '-right-2 -top-2 cursor-nesw-resize'],
                        ['sw', '-left-2 -bottom-2 cursor-nesw-resize'],
                        ['se', '-right-2 -bottom-2 cursor-nwse-resize'],
                      ] as const
                    ).map(([handle, posClass]) => (
                      <div
                        key={handle}
                        onPointerDown={(e) => beginCropDrag(handle, e)}
                        className={`absolute h-4 w-4 rounded-full bg-emerald-400 border-2 border-slate-950 shadow-md ${posClass}`}
                      />
                    ))}
                  </div>

                  {scanning && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg bg-slate-950/70 backdrop-blur-xs">
                      <Loader2 className="h-7 w-7 animate-spin text-emerald-300" />
                      <span className="text-xs font-medium text-emerald-100">
                        {geminiApiKey.trim()
                          ? 'Gemini Vision tahtayı okuyor...'
                          : 'Çevrimdışı CV kareleri analiz ediyor...'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <p className="text-[11px] text-slate-400">
                Kenar kesildiyse yeşil köşeleri tahtanın 4 köşesine hizalayıp{' '}
                <strong className="text-slate-200">Izgarayı Yeniden Tara</strong>&apos;ya tıklayın.
              </p>

              {/* Notice if using Offline CV with 1-click Settings shortcut */}
              {!geminiApiKey.trim() && (
                <div className="rounded-xl bg-sky-500/10 border border-sky-400/25 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="text-xs text-sky-100/90 leading-snug">
                    <strong>Çevrimdışı CV aktif:</strong> Temiz ekran görüntüleri için hızlıdır. Kamera fotoğrafı veya özel temalar için ücretsiz Gemini Vision anahtarı ekleyebilirsiniz.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSettings();
                    }}
                    className="glass-btn px-2.5 py-1.5 text-[11px] shrink-0 text-sky-200 border-sky-300/35"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    Ayarlar
                  </button>
                </div>
              )}

              {scanWarning && (
                <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 px-3.5 py-2 text-xs text-amber-100 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
                  <span>{scanWarning}</span>
                </div>
              )}
            </div>

            {/* RIGHT PANEL: Live Chessground Preview + 1-Click Quick-Fix Controls */}
            <div className="space-y-3.5">
              {/* Status Pill Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  2. Doğrulama &amp; Tek Tıkla Düzeltme
                </span>
                {validation.valid ? (
                  <span className="glass-pill bg-emerald-500/20 text-emerald-200 border-emerald-400/40">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Geçerli Pozisyon
                  </span>
                ) : (
                  <span className="glass-pill bg-rose-500/20 text-rose-200 border-rose-400/40">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {validation.error}
                  </span>
                )}
              </div>

              {/* Preview Board + Click Overlay + Amber Uncertain Highlights */}
              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-3">
                <div
                  className="cg-shell shrink-0"
                  style={{ '--board-size': '288px' } as React.CSSProperties}
                >
                  <div className="cg-shell-backdrop" aria-hidden="true" />
                  <div
                    className="cg-board-wrap relative cursor-crosshair"
                    onClick={handleBoardSquareClick}
                    title="Seçili taşı yerleştirmek/silmek için herhangi bir kareye tıklayın"
                  >
                    <div ref={cgContainerRef} className="h-full w-full pointer-events-none" />
                    {/* Subtle Amber Square Tint on Low-Confidence Squares */}
                    {uncertain.map((sq) => {
                      const fileIdx = 'abcdefgh'.indexOf(sq[0]);
                      const rankNum = Number(sq[1]);
                      if (fileIdx < 0 || !Number.isInteger(rankNum)) return null;
                      const canonicalRow = 8 - rankNum;
                      const canonicalCol = fileIdx;
                      const visRow = bottomColor === 'white' ? canonicalRow : 7 - canonicalRow;
                      const visCol = bottomColor === 'white' ? canonicalCol : 7 - canonicalCol;
                      return (
                        <div
                          key={sq}
                          className="absolute pointer-events-none bg-amber-400/35 ring-2 ring-inset ring-amber-300/90"
                          style={{
                            left: `${visCol * 12.5}%`,
                            top: `${visRow * 12.5}%`,
                            width: '12.5%',
                            height: '12.5%',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>

                {/* Mini 1-Click Piece Palette */}
                <div className="flex-1 w-full space-y-2.5">
                  <div className="text-[11px] text-slate-400">
                    Bir taş seçip tahtadaki kareye tıklayın (aynı taşa tekrar tıklamak siler):
                  </div>

                  {/* White Pieces */}
                  <div className="grid grid-cols-6 gap-1">
                    {WHITE_PALETTE.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setActiveBrush(code)}
                        className={`flex h-10 items-center justify-center rounded-xl border transition cursor-pointer ${
                          activeBrush === code
                            ? 'bg-sky-400/30 border-sky-300 shadow-[0_0_10px_rgba(56,189,248,0.4)]'
                            : 'bg-white/[0.06] border-white/10 hover:bg-white/[0.14]'
                        }`}
                        title={PIECE_LABEL_TR[code]}
                      >
                        <img
                          src={svgToDataUri(PIECE_SVG_STRINGS[code])}
                          alt={PIECE_LABEL_TR[code]}
                          className="h-8 w-8 pointer-events-none"
                        />
                      </button>
                    ))}
                  </div>

                  {/* Black Pieces */}
                  <div className="grid grid-cols-6 gap-1">
                    {BLACK_PALETTE.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setActiveBrush(code)}
                        className={`flex h-10 items-center justify-center rounded-xl border transition cursor-pointer ${
                          activeBrush === code
                            ? 'bg-sky-400/30 border-sky-300 shadow-[0_0_10px_rgba(56,189,248,0.4)]'
                            : 'bg-white/[0.06] border-white/10 hover:bg-white/[0.14]'
                        }`}
                        title={PIECE_LABEL_TR[code]}
                      >
                        <img
                          src={svgToDataUri(PIECE_SVG_STRINGS[code])}
                          alt={PIECE_LABEL_TR[code]}
                          className="h-8 w-8 pointer-events-none"
                        />
                      </button>
                    ))}
                  </div>

                  {/* Eraser + Clear / Start */}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setActiveBrush('1')}
                      className={`glass-btn px-2.5 py-1.5 text-xs ${
                        activeBrush === '1'
                          ? 'bg-rose-500/30 border-rose-300/60 text-rose-100'
                          : ''
                      }`}
                    >
                      <Eraser className="h-3.5 w-3.5" />
                      Silgi
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRows(EMPTY_MATRIX);
                        setCastling({ K: false, Q: false, k: false, q: false });
                        setUncertain([]);
                      }}
                      className="glass-btn px-2.5 py-1.5 text-xs"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Temizle
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRows(START_MATRIX);
                        setCastling({ K: true, Q: true, k: true, q: true });
                        setUncertain([]);
                      }}
                      className="glass-btn px-2.5 py-1.5 text-xs"
                    >
                      Başlangıç
                    </button>
                  </div>

                  {uncertain.length > 0 && (
                    <div className="rounded-lg bg-amber-400/15 border border-amber-300/35 px-2.5 py-1.5 text-[11px] text-amber-100">
                      Sarı kareler düşük güvenli ({uncertain.slice(0, 8).join(', ')}
                      {uncertain.length > 8 ? ` +${uncertain.length - 8}` : ''}). Kontrol edin.
                    </div>
                  )}
                </div>
              </div>

              {/* Position Metadata Controls: Bottom Color (180° Rotate), Turn, Castling */}
              <div className="glass-panel-soft p-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Alttaki Renk (rotates 180°) */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
                    <RotateCw className="h-3 w-3" />
                    Alttaki Renk (180°)
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => handleSwitchBottomColor('white')}
                      className={`glass-btn py-1.5 text-xs ${
                        bottomColor === 'white' ? 'glass-btn-primary' : ''
                      }`}
                    >
                      Beyaz
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchBottomColor('black')}
                      className={`glass-btn py-1.5 text-xs ${
                        bottomColor === 'black' ? 'glass-btn-primary' : ''
                      }`}
                    >
                      Siyah
                    </button>
                  </div>
                </div>

                {/* Sıra Kimde */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-slate-400">Sıra Kimde</span>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setTurn('w')}
                      className={`glass-btn py-1.5 text-xs ${
                        turn === 'w' ? 'glass-btn-primary' : ''
                      }`}
                    >
                      Beyaz
                    </button>
                    <button
                      type="button"
                      onClick={() => setTurn('b')}
                      className={`glass-btn py-1.5 text-xs ${
                        turn === 'b' ? 'glass-btn-primary' : ''
                      }`}
                    >
                      Siyah
                    </button>
                  </div>
                </div>

                {/* Rok Hakları */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-slate-400">Rok Hakları</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(['K', 'Q', 'k', 'q'] as const).map((flag) => (
                      <button
                        key={flag}
                        type="button"
                        onClick={() =>
                          setCastling((prev) => ({ ...prev, [flag]: !prev[flag] }))
                        }
                        className={`rounded-lg py-1.5 font-mono text-xs font-semibold border transition cursor-pointer ${
                          castling[flag]
                            ? 'bg-sky-400/25 text-white border-sky-300/60'
                            : 'bg-white/[0.04] text-slate-400 border-white/10 hover:bg-white/[0.1]'
                        }`}
                      >
                        {flag}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Editable FEN Input */}
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-400">
                  FEN (Doğrudan düzenlenebilir)
                </label>
                <input
                  type="text"
                  value={fenDraft}
                  onChange={(e) => handleFenInputChange(e.target.value)}
                  className="glass-input w-full px-3 py-2 font-mono text-xs text-sky-100"
                />
              </div>

              {/* Apply Actions */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={!validation.valid}
                  onClick={() => onPlayInBot(computedFen)}
                  className="glass-btn glass-btn-primary flex-1 px-3.5 py-2.5 text-xs font-semibold"
                >
                  <Flame className="h-4 w-4 text-amber-300" />
                  Feda Botu&apos;nda Oyna
                </button>
                <button
                  type="button"
                  disabled={!validation.valid}
                  onClick={() => onOpenInRepertoire(computedFen)}
                  className="glass-btn glass-btn-emerald flex-1 px-3.5 py-2.5 text-xs font-semibold"
                >
                  <BookOpen className="h-4 w-4" />
                  Repertuvar / Analizde Aç
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyFen()}
                  className="glass-btn px-3.5 py-2.5 text-xs"
                >
                  {copiedToast ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-300" />
                      Kopyalandı
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      FEN Kopyala
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
