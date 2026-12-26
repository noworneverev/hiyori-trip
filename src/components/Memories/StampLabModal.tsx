import React, { useEffect, useRef, useState } from 'react';
import { StampBlendMode } from '../../types/itinerary';
import { Language } from '../../utils/i18n';
import {
  DEFAULT_INK_STAMP_OPTIONS,
  DEFAULT_ORIGINAL_STAMP_OPTIONS,
  loadImageElement,
  ProcessedStampResult,
  processStampImage,
  renderStampToCanvas,
  StampCropShape,
  StampProcessOptions,
} from '../../utils/stampProcessor';
import { IosModalSheet, IosNavBar } from '../UI/IosPrimitives';
import { Loader2, Move, RotateCcw, RotateCw } from 'lucide-react';

interface StampLabModalProps {
  sourceUrl: string;
  initialMode?: StampBlendMode;
  lang: Language;
  titleHint?: string;
  onCancel: () => void;
  onApply: (result: ProcessedStampResult, appliedMode: StampBlendMode) => void;
}

export const StampLabModal: React.FC<StampLabModalProps> = ({
  sourceUrl,
  initialMode = 'ink',
  lang,
  titleHint,
  onCancel,
  onApply,
}) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const [options, setOptions] = useState<StampProcessOptions>(() =>
    initialMode === 'original'
      ? { ...DEFAULT_ORIGINAL_STAMP_OPTIONS }
      : { ...DEFAULT_INK_STAMP_OPTIONS }
  );
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origPanX: number; origPanY: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(false);
    loadImageElement(sourceUrl)
      .then((img) => {
        if (!cancelled) setLoadedImg(img);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [sourceUrl]);

  // Live preview render on canvas whenever options update
  useEffect(() => {
    if (!loadedImg || !canvasRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      if (canvasRef.current && loadedImg) {
        renderStampToCanvas(loadedImg, canvasRef.current, options, 460);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [loadedImg, options]);

  const handleModeSwitch = (nextMode: StampBlendMode) => {
    setOptions((prev) => ({
      ...prev,
      mode: nextMode,
      paperClean: nextMode === 'ink' ? (prev.paperClean < 20 ? 62 : prev.paperClean) : 0,
      inkBoost: nextMode === 'ink' ? (prev.inkBoost < 20 ? 45 : prev.inkBoost) : 15,
      cropShape:
        nextMode === 'original' && prev.cropShape === 'circle' ? 'rect' : prev.cropShape,
    }));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loadedImg) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origPanX: options.panX,
      origPanY: options.panY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - drag.startX) / Math.max(160, rect.width);
    const dy = (e.clientY - drag.startY) / Math.max(160, rect.height);
    setOptions((prev) => ({
      ...prev,
      panX: Math.max(-0.55, Math.min(0.55, drag.origPanX + dx)),
      panY: Math.max(-0.55, Math.min(0.55, drag.origPanY + dy)),
    }));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleRotate90 = (delta: number) => {
    setOptions((prev) => {
      let next = prev.rotationDeg + delta;
      if (next > 180) next -= 360;
      if (next < -180) next += 360;
      return { ...prev, rotationDeg: next };
    });
  };

  const handleReset = () => {
    setOptions(
      options.mode === 'original'
        ? { ...DEFAULT_ORIGINAL_STAMP_OPTIONS }
        : { ...DEFAULT_INK_STAMP_OPTIONS }
    );
  };

  const handleConfirm = async () => {
    if (!loadedImg || isApplying) return;
    setIsApplying(true);
    try {
      const result = await processStampImage(sourceUrl, options, titleHint || 'stamp');
      onApply(result, options.mode);
    } finally {
      setIsApplying(false);
    }
  };

  const fineAngle = ((options.rotationDeg + 45) % 90 + 90) % 90 - 45;
  const baseRightAngle = Math.round((options.rotationDeg - fineAngle) / 90) * 90;

  return (
    <IosModalSheet
      variant="grouped"
      fullHeightOnMobile
      maxWidthClass="sm:max-w-md"
      zIndexClass="z-[95]"
      disableBackdropClose={isApplying}
      onClose={() => !isApplying && onCancel()}
      ariaLabel={isZh ? '修整紀念章' : 'Refine Commemorative Stamp'}
    >
      <IosNavBar
        title={isZh ? '修整紀念章' : 'Refine Stamp'}
        leftLabel={isZh ? '取消' : 'Cancel'}
        leftDisabled={isApplying}
        onLeftClick={() => !isApplying && onCancel()}
        rightLabel={isApplying ? (isZh ? '處理中...' : 'Saving...') : isZh ? '套用' : 'Apply'}
        rightLoading={isApplying}
        rightDisabled={!loadedImg || isApplying}
        onRightClick={handleConfirm}
      />

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
        {/* Live Archival Passport Paper Preview Stage */}
        <div className="passport-paper relative rounded-2xl border border-stone-300/80 p-4 flex flex-col items-center justify-center overflow-hidden shadow-inner">
          <div className="w-full flex items-center justify-between text-[9px] font-mono tracking-[0.16em] text-stone-400 pb-2">
            <span>{isZh ? '護照紙面預覽' : 'ARCHIVAL PAPER PREVIEW'}</span>
            <span className="inline-flex items-center gap-1">
              <Move className="w-3 h-3" />
              {isZh ? '拖曳微調位置' : 'Drag to center'}
            </span>
          </div>

          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`relative select-none touch-none cursor-grab active:cursor-grabbing flex items-center justify-center overflow-hidden ${
              options.cropShape === 'rect'
                ? 'w-[205px] h-[262px] rounded-lg'
                : options.cropShape === 'circle'
                  ? 'w-[236px] h-[236px] rounded-full'
                  : 'w-[236px] h-[236px] rounded-lg'
            } border border-dashed border-stone-400/50`}
          >
            {loadError ? (
              <div className="text-xs text-stone-500 text-center px-4">
                {isZh ? '無法載入原圖進行裁切' : 'Unable to load image for editing'}
              </div>
            ) : !loadedImg ? (
              <Loader2 className="w-5 h-5 animate-spin text-stone-500" />
            ) : (
              <canvas
                ref={canvasRef}
                className={`w-full h-full object-contain pointer-events-none ${
                  options.mode === 'ink' ? 'mix-blend-multiply' : ''
                }`}
              />
            )}
          </div>

          {titleHint && (
            <div className="mt-2.5 text-[11px] font-mono text-stone-500 truncate max-w-full">
              {titleHint}
            </div>
          )}
        </div>

        {/* Mode Selector: Ink Paper-Clean vs Original Goshuin */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-200/75 dark:bg-zinc-900">
          <button
            type="button"
            onClick={() => handleModeSwitch('ink')}
            className={`min-h-[36px] rounded-lg text-xs font-semibold transition cursor-pointer ${
              options.mode === 'ink'
                ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-2xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {isZh ? '橡皮章（去紙底）' : 'Rubber Stamp'}
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('original')}
            className={`min-h-[36px] rounded-lg text-xs font-semibold transition cursor-pointer ${
              options.mode === 'original'
                ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-2xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {isZh ? '原色保留（御朱印）' : 'Original / Goshuin'}
          </button>
        </div>

        {/* Crop Shape + Quick 90deg Rotate */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1">
            {(
              [
                { key: 'square', label: isZh ? '方形' : '1:1' },
                { key: 'circle', label: isZh ? '圓形' : 'Circle' },
                { key: 'rect', label: isZh ? '直式' : '3:4' },
              ] as Array<{ key: StampCropShape; label: string }>
            ).map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => setOptions((prev) => ({ ...prev, cropShape: s.key }))}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium border transition cursor-pointer ${
                  options.cropShape === s.key
                    ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                    : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleRotate90(-90)}
              className="w-9 h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 flex items-center justify-center hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
              title={isZh ? '逆時針轉 90°' : 'Rotate 90° left'}
              aria-label={isZh ? '逆時針轉 90°' : 'Rotate 90° left'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleRotate90(90)}
              className="w-9 h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 flex items-center justify-center hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
              title={isZh ? '順時針轉 90°' : 'Rotate 90° right'}
              aria-label={isZh ? '順時針轉 90°' : 'Rotate 90° right'}
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Precision Sliders */}
        <div className="rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 divide-y divide-zinc-200/70 dark:divide-zinc-800 text-xs">
          <label className="px-3.5 py-2.5 flex items-center gap-3">
            <span className="w-16 text-zinc-600 dark:text-zinc-400 font-medium shrink-0">
              {isZh ? '縮放框選' : 'Zoom'}
            </span>
            <input
              type="range"
              min={1}
              max={2.8}
              step={0.02}
              value={options.zoom}
              onChange={(e) => setOptions((prev) => ({ ...prev, zoom: Number(e.target.value) }))}
              className="flex-1 accent-zinc-900 dark:accent-zinc-100"
            />
            <span className="w-10 text-right font-mono tabular-nums text-zinc-500">
              {options.zoom.toFixed(1)}x
            </span>
          </label>

          <label className="px-3.5 py-2.5 flex items-center gap-3">
            <span className="w-16 text-zinc-600 dark:text-zinc-400 font-medium shrink-0">
              {isZh ? '角度擺正' : 'Level'}
            </span>
            <input
              type="range"
              min={-25}
              max={25}
              step={0.5}
              value={Math.max(-25, Math.min(25, fineAngle))}
              onChange={(e) =>
                setOptions((prev) => ({
                  ...prev,
                  rotationDeg: baseRightAngle + Number(e.target.value),
                }))
              }
              className="flex-1 accent-zinc-900 dark:accent-zinc-100"
            />
            <span className="w-10 text-right font-mono tabular-nums text-zinc-500">
              {fineAngle > 0 ? `+${fineAngle.toFixed(0)}°` : `${fineAngle.toFixed(0)}°`}
            </span>
          </label>

          {options.mode === 'ink' && (
            <>
              <label className="px-3.5 py-2.5 flex items-center gap-3">
                <span className="w-16 text-zinc-600 dark:text-zinc-400 font-medium shrink-0">
                  {isZh ? '去紙底' : 'Clean Paper'}
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={options.paperClean}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, paperClean: Number(e.target.value) }))
                  }
                  className="flex-1 accent-zinc-900 dark:accent-zinc-100"
                />
                <span className="w-10 text-right font-mono tabular-nums text-zinc-500">
                  {options.paperClean}%
                </span>
              </label>

              <label className="px-3.5 py-2.5 flex items-center gap-3">
                <span className="w-16 text-zinc-600 dark:text-zinc-400 font-medium shrink-0">
                  {isZh ? '墨色加深' : 'Ink Depth'}
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={options.inkBoost}
                  onChange={(e) =>
                    setOptions((prev) => ({ ...prev, inkBoost: Number(e.target.value) }))
                  }
                  className="flex-1 accent-zinc-900 dark:accent-zinc-100"
                />
                <span className="w-10 text-right font-mono tabular-nums text-zinc-500">
                  {options.inkBoost}%
                </span>
              </label>
            </>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleReset}
            className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 underline-offset-2 hover:underline cursor-pointer"
          >
            {isZh ? '重設為預設值' : 'Reset adjustments'}
          </button>
        </div>
      </div>
    </IosModalSheet>
  );
};
