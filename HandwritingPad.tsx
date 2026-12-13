import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eraser,
  Loader2,
  PenTool,
  Search,
  Undo2,
} from 'lucide-react';
import type { ExtractedWordCandidate } from '../types/vocab';

export type HandwritingLanguageHint = 'auto' | 'en' | 'ar';

export interface HandwritingDictionaryItem extends ExtractedWordCandidate {
  category?: string;
}

export interface HandwritingLookupResult {
  sourceText: string;
  translatedText: string;
  sourceLang: 'ar' | 'en';
  targetLang: 'ar' | 'en';
  matchedEntry?: HandwritingDictionaryItem;
  relatedMatches?: HandwritingDictionaryItem[];
  suggestedCard?: ExtractedWordCandidate;
  translationMode?: string;
  lookupSource?: 'local' | 'ai' | 'fallback';
  isNotFound?: boolean;
}

export interface HandwritingRecognizeResponse {
  recognizedText: string;
  detectedLanguage: 'en' | 'ar' | 'unknown';
  alternatives: string[];
  lookupResult?: HandwritingLookupResult;
}

interface StrokePoint {
  x: number;
  y: number;
  t?: number;
}

interface StrokeItem {
  points: StrokePoint[];
  width: number;
}

interface HandwritingPadProps {
  onRecognized: (result: HandwritingRecognizeResponse) => void;
  onError?: (message: string) => void;
  compact?: boolean;
  recognizeButtonLabel?: string;
  defaultLanguageHint?: HandwritingLanguageHint;
}

const PEN_SIZES: Array<{ id: 'thin' | 'medium' | 'thick'; label: string; width: number }> = [
  { id: 'thin', label: 'رفيع', width: 3 },
  { id: 'medium', label: 'متوسط', width: 5 },
  { id: 'thick', label: 'سميك', width: 8 },
];

function drawSmoothStroke(
  ctx: CanvasRenderingContext2D,
  points: StrokePoint[],
  lineWidth: number,
  color = '#0f172a'
) {
  if (points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

export function HandwritingPad({
  onRecognized,
  onError,
  compact = false,
  recognizeButtonLabel = 'قراءة الكلمة والبحث',
  defaultLanguageHint = 'auto',
}: HandwritingPadProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const strokesRef = useRef<StrokeItem[]>([]);
  const activeStrokeRef = useRef<StrokeItem | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const drawingEpochRef = useRef<number>(0);

  const [strokeCount, setStrokeCount] = useState(0);
  const [penSize, setPenSize] = useState<'thin' | 'medium' | 'thick'>('medium');
  const [languageHint, setLanguageHint] = useState<HandwritingLanguageHint>(defaultLanguageHint);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const currentPenWidth = PEN_SIZES.find((p) => p.id === penSize)?.width ?? 5;

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    for (const stroke of strokesRef.current) {
      drawSmoothStroke(ctx, stroke.points, stroke.width);
    }
    if (activeStrokeRef.current) {
      drawSmoothStroke(ctx, activeStrokeRef.current.points, activeStrokeRef.current.width);
    }
  }, []);

  useEffect(() => {
    redrawCanvas();
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      redrawCanvas();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [redrawCanvas]);

  function getPointFromPointerEvent(e: React.PointerEvent<HTMLCanvasElement>): StrokePoint {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    if (!drawingEpochRef.current) {
      drawingEpochRef.current = Date.now();
    }
    return {
      x: Math.max(0, Math.min(rect.width, e.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, e.clientY - rect.top)),
      t: Math.max(0, Date.now() - drawingEpochRef.current),
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    setLocalError(null);
    onError?.('');

    const canvas = canvasRef.current;
    if (canvas) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore pointer capture failures on unsupported platforms
      }
    }

    if (strokesRef.current.length === 0 && !activeStrokeRef.current) {
      drawingEpochRef.current = Date.now();
    }
    activePointerIdRef.current = e.pointerId;
    const pt = getPointFromPointerEvent(e);
    activeStrokeRef.current = {
      points: [pt],
      width: currentPenWidth,
    };
    redrawCanvas();
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getPointFromPointerEvent(e);
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.5) {
      pts.push(pt);
      redrawCanvas();
    }
  }

  function finishStroke(e: React.PointerEvent<HTMLCanvasElement>) {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    e.preventDefault();
    const completed = activeStrokeRef.current;
    activeStrokeRef.current = null;
    activePointerIdRef.current = null;

    if (completed.points.length > 0) {
      strokesRef.current = [...strokesRef.current, completed];
      setStrokeCount(strokesRef.current.length);
      redrawCanvas();
    }
  }

  function handleUndo() {
    if (strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    if (strokesRef.current.length === 0) {
      drawingEpochRef.current = 0;
    }
    setStrokeCount(strokesRef.current.length);
    setLocalError(null);
    redrawCanvas();
  }

  function handleClear() {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    activePointerIdRef.current = null;
    drawingEpochRef.current = 0;
    setStrokeCount(0);
    setLocalError(null);
    redrawCanvas();
  }

  function exportCleanHandwritingPng(): string | null {
    const strokes = strokesRef.current;
    if (strokes.length === 0) return null;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxStrokeWidth = 4;

    for (const stroke of strokes) {
      maxStrokeWidth = Math.max(maxStrokeWidth, stroke.width);
      for (const p of stroke.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

    const rawW = Math.max(24, maxX - minX);
    const rawH = Math.max(24, maxY - minY);
    const pad = Math.max(36, maxStrokeWidth * 4);

    // Upscale small handwriting so vision OCR reads crisp characters
    const targetMinSide = 180;
    const scale = rawH < targetMinSide ? Math.min(2.2, targetMinSide / rawH) : 1;

    const outW = Math.min(1200, Math.max(420, Math.round((rawW + pad * 2) * scale)));
    const outH = Math.min(640, Math.max(220, Math.round((rawH + pad * 2) * scale)));

    const offscreen = document.createElement('canvas');
    offscreen.width = outW;
    offscreen.height = outH;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;

    // Pure white paper background for optimal OCR contrast
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    const contentW = rawW * scale;
    const contentH = rawH * scale;
    const offsetX = (outW - contentW) / 2 - minX * scale;
    const offsetY = (outH - contentH) / 2 - minY * scale;

    for (const stroke of strokes) {
      const transformed = stroke.points.map((p) => ({
        x: p.x * scale + offsetX,
        y: p.y * scale + offsetY,
      }));
      drawSmoothStroke(ctx, transformed, Math.max(3.5, stroke.width * scale), '#0f172a');
    }

    return offscreen.toDataURL('image/png');
  }

  function exportCompactStrokes(): {
    canvasWidth: number;
    canvasHeight: number;
    strokes: Array<{ points: Array<{ x: number; y: number; t: number }> }>;
  } | null {
    const strokes = strokesRef.current;
    if (strokes.length === 0) return null;
    const rect = canvasRef.current?.getBoundingClientRect();
    const canvasWidth = Math.max(200, Math.round(rect?.width || 480));
    const canvasHeight = Math.max(120, Math.round(rect?.height || 220));
    return {
      canvasWidth,
      canvasHeight,
      strokes: strokes.slice(0, 80).map((s) => ({
        points: s.points.slice(0, 600).map((p) => ({
          x: Math.round(p.x * 10) / 10,
          y: Math.round(p.y * 10) / 10,
          t: Math.round(p.t ?? 0),
        })),
      })),
    };
  }

  async function handleRecognize() {
    if (isRecognizing) return;

    // Flush any active unfinished stroke cleanly before exporting
    if (activeStrokeRef.current && activeStrokeRef.current.points.length > 0) {
      strokesRef.current = [...strokesRef.current, activeStrokeRef.current];
      activeStrokeRef.current = null;
      activePointerIdRef.current = null;
      setStrokeCount(strokesRef.current.length);
      redrawCanvas();
    }

    const imageDataUrl = exportCleanHandwritingPng();
    const strokePayload = exportCompactStrokes();
    if (!imageDataUrl && !strokePayload) {
      const msg = 'اكتب الكلمة بإصبعك أو القلم داخل المربع الأبيض أولاً.';
      setLocalError(msg);
      onError?.(msg);
      return;
    }

    setLocalError(null);
    onError?.('');
    setIsRecognizing(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 22000);

    try {
      const response = await fetch('/api/handwriting/recognize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          imageDataUrl,
          languageHint,
          ...(strokePayload || {}),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as HandwritingRecognizeResponse & {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || 'تعذر قراءة الكلمة المكتوبة بخط اليد. حاول كتابتها بوضوح أكثر.');
      }
      if (!data.recognizedText || !data.recognizedText.trim()) {
        throw new Error('لم تظهر أحرف واضحة. حاول كتابة الكلمة بخط أكبر وأوضح ثم أعد المحاولة.');
      }
      onRecognized(data);
    } catch (err) {
      let msg: string;
      if (err instanceof DOMException && err.name === 'AbortError') {
        msg = 'استغرقت قراءة الكتابة اليدوية وقتاً أطول من المعتاد. حاول مجدداً الآن.';
      } else if (err instanceof Error && err.message) {
        msg =
          err.message === 'Failed to fetch'
            ? 'تعذر الاتصال بالخادم لقراءة الكتابة اليدوية. تحقق من الشبكة وحاول مجدداً.'
            : err.message;
      } else {
        msg = 'تعذر التعرف على الكتابة اليدوية حالياً. تأكد من الاتصال بالإنترنت.';
      }
      setLocalError(msg);
      onError?.(msg);
    } finally {
      window.clearTimeout(timeoutId);
      setIsRecognizing(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* Top Toolbar: Pen Width + Language Hint + Undo/Clear */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Language Hint */}
          <div
            role="group"
            aria-label="لغة الكتابة اليدوية"
            className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 text-xs"
          >
            {(
              [
                { id: 'auto', label: 'تلقائي' },
                { id: 'en', label: 'إنجليزي' },
                { id: 'ar', label: 'عربي' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLanguageHint(opt.id)}
                className={`rounded-lg px-2.5 py-1.5 font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  languageHint === opt.id
                    ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Pen Size */}
          <div
            role="group"
            aria-label="سمك القلم"
            className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 text-xs"
          >
            {PEN_SIZES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPenSize(item.id)}
                className={`rounded-lg px-2.5 py-1.5 font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  penSize === item.id
                    ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Undo & Clear */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={strokeCount === 0 || isRecognizing}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 min-h-[36px] text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>تراجع</span>
          </button>
          <button
            type="button"
            onClick={handleClear}
            disabled={strokeCount === 0 || isRecognizing}
            className="inline-flex items-center gap-1 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/35 px-3 py-1.5 min-h-[36px] text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-45 cursor-pointer"
          >
            <Eraser className="h-3.5 w-3.5" />
            <span>مسح</span>
          </button>
        </div>
      </div>

      {/* Ruled Notebook Drawing Canvas (Pure white surface for crisp handwriting contrast) */}
      <div
        ref={containerRef}
        className={`relative w-full overflow-hidden rounded-2xl border-2 border-dashed ${
          strokeCount > 0
            ? 'border-amber-400 dark:border-amber-500'
            : 'border-slate-300 dark:border-slate-600'
        } bg-white shadow-inner ${compact ? 'h-44 sm:h-48' : 'h-56 sm:h-64'}`}
      >
        {/* Subtle ruled guide lines (display only, never included in OCR PNG) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex flex-col justify-evenly px-4"
        >
          <div className="border-b border-dashed border-sky-200/80" />
          <div className="border-b border-sky-300/85" />
          <div className="border-b border-dashed border-sky-200/80" />
        </div>

        {/* Empty Helper Hint */}
        {strokeCount === 0 && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-4 text-center">
            <PenTool className="h-6 w-6 text-amber-500/80" />
            <p className="text-xs sm:text-sm font-bold text-slate-500">
              اكتب الكلمة بخط اليد هنا (بالإصبع أو الفأرة أو القلم)
            </p>
            <p className="text-[11px] font-medium text-slate-400">
              يدعم الإنجليزية والعربية — مثال: resilient أو كلمة عربية للبحث عنها
            </p>
          </div>
        )}

        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="relative z-10 block h-full w-full touch-none select-none cursor-crosshair"
          aria-label="لوحة الكتابة بخط اليد للبحث عن كلمة"
        />
      </div>

      {localError && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-bold text-rose-800 dark:text-rose-300"
        >
          {localError}
        </p>
      )}

      {/* Action Button */}
      <button
        type="button"
        onClick={() => void handleRecognize()}
        disabled={isRecognizing || strokeCount === 0}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-3 min-h-[46px] text-sm font-extrabold text-white shadow-xs disabled:cursor-not-allowed disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 transition-colors cursor-pointer"
      >
        {isRecognizing ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>جارٍ قراءة الخط والبحث...</span>
          </>
        ) : (
          <>
            <Search className="h-4 w-4" />
            <span>{recognizeButtonLabel}</span>
          </>
        )}
      </button>
    </div>
  );
}
