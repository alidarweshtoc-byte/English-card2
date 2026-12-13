import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpenText,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FilePenLine,
  Gauge,
  Languages,
  ListChecks,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  DifficultyLevel,
  LEVEL_ARABIC_LABELS,
  ReadingPassage,
  ReadingPronunciationResult,
  VocabWord,
  VoiceName,
} from '../types/vocab';
import { speakEnglish, stopCurrentSpeech } from '../utils/audioPlayer';
import {
  type BrowserSpeechSession,
  startBrowserSpeechCapture,
} from '../utils/browserSpeechRecognition';
import {
  generateReadingPassageWithLocalAi,
  hasReadyLocalAi,
  shouldPreferLocalAiFirst,
} from '../utils/localAi';

interface ReadingPracticeViewProps {
  words: VocabWord[];
  selectedVoice: VoiceName;
}

type ReadingSourceMode = 'article' | 'sentences' | 'custom';
type ReadingScope = 'full' | 'sentence';

const TOPIC_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'الحياة اليومية', label: 'الحياة اليومية' },
  { id: 'العمل والدراسة', label: 'العمل والدراسة' },
  { id: 'السفر والمطارات', label: 'السفر والمطارات' },
  { id: 'التقنية والتطوير', label: 'التقنية والتطوير' },
  { id: 'من كلماتي المحفوظة', label: 'من كلماتي المحفوظة' },
];

const MAX_RECORDING_SECONDS = 60;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة التسجيل الصوتي.'));
    reader.readAsDataURL(blob);
  });
}

export function ReadingPracticeView({
  words,
  selectedVoice,
}: ReadingPracticeViewProps) {
  const [sourceMode, setSourceMode] = useState<ReadingSourceMode>('article');
  const [level, setLevel] = useState<DifficultyLevel>('intermediate');
  const [topic, setTopic] = useState<string>('الحياة اليومية');
  const [scope, setScope] = useState<ReadingScope>('full');
  const [sentenceIndex, setSentenceIndex] = useState(0);
  const [showArabic, setShowArabic] = useState(true);

  const [passage, setPassage] = useState<ReadingPassage | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);

  const [customText, setCustomText] = useState(
    'Learning English takes steady practice every day. Reading short articles out loud helps you build confidence and speak more clearly.'
  );

  // Audio recording & evaluation state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [evaluation, setEvaluation] = useState<ReadingPronunciationResult | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const [speakingTag, setSpeakingTag] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const secondsCountRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recordedUrlRef = useRef<string | null>(null);
  const speechSessionRef = useRef<BrowserSpeechSession | null>(null);
  const browserTranscriptRef = useRef<string>('');

  useEffect(() => {
    recordedUrlRef.current = recordedUrl;
  }, [recordedUrl]);

  const clearRecording = useCallback(() => {
    if (recordedUrlRef.current) {
      URL.revokeObjectURL(recordedUrlRef.current);
      recordedUrlRef.current = null;
    }
    setRecordedBlob(null);
    setRecordedUrl(null);
    setEvaluation(null);
    setRecordError(null);
    setRecordingSeconds(0);
    browserTranscriptRef.current = '';
    speechSessionRef.current?.abort();
    speechSessionRef.current = null;
  }, []);

  const stopRecording = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (speechSessionRef.current) {
      const captured = speechSessionRef.current.stopAndRead();
      if (captured) browserTranscriptRef.current = captured;
      speechSessionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }, []);

  // Cleanup mic, timer, URLs and TTS only on unmount
  useEffect(() => {
    return () => {
      stopCurrentSpeech();
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current);
      }
      speechSessionRef.current?.abort();
    };
  }, []);

  const generatePassage = useCallback(
    async (overrideMode?: ReadingSourceMode, overrideLevel?: DifficultyLevel, overrideTopic?: string) => {
      const targetMode = overrideMode ?? sourceMode;
      if (targetMode === 'custom') return;

      const targetLevel = overrideLevel ?? level;
      const targetTopic = overrideTopic ?? topic;

      setIsGenerating(true);
      setGenerateError(null);
      stopCurrentSpeech();
      clearRecording();
      setSentenceIndex(0);

      const sampleWords =
        targetTopic === 'من كلماتي المحفوظة' && words.length > 0
          ? words.slice(0, 10).map((w) => w.word)
          : words.slice(0, 5).map((w) => w.word);

      const runLocalReadingFallback = async (): Promise<ReadingPassage | null> => {
        if (!hasReadyLocalAi()) return null;
        return generateReadingPassageWithLocalAi({
          mode: targetMode === 'sentences' ? 'sentences' : 'article',
          level: targetLevel,
          topic: targetTopic,
          words: sampleWords,
        });
      };

      try {
        if (shouldPreferLocalAiFirst()) {
          const localPassage = await runLocalReadingFallback();
          if (localPassage) {
            setPassage(localPassage);
            return;
          }
        }

        const response = await fetch('/api/reading/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: targetMode,
            level: targetLevel,
            topic: targetTopic,
            words: sampleWords,
          }),
        });

        const data = (await response.json().catch(() => ({}))) as {
          passage?: ReadingPassage;
          error?: string;
        };

        if (!response.ok || !data.passage) {
          throw new Error(data.error || 'تعذر توليد نص القراءة حالياً.');
        }

        setPassage(data.passage);
      } catch (err) {
        try {
          const localPassage = await runLocalReadingFallback();
          if (localPassage) {
            setPassage(localPassage);
            return;
          }
        } catch {
          // Fall through to error message
        }
        setGenerateError(
          err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل نص القراءة.'
        );
      } finally {
        setIsGenerating(false);
      }
    },
    [clearRecording, level, sourceMode, topic, words]
  );

  // Load an initial reading article automatically when opening the tab
  useEffect(() => {
    void generatePassage('article', 'intermediate', 'الحياة اليومية');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeTargetText = useMemo(() => {
    if (sourceMode === 'custom') {
      return customText.trim();
    }
    if (!passage || passage.sentences.length === 0) return '';
    if (scope === 'sentence') {
      const safeIndex = Math.min(sentenceIndex, passage.sentences.length - 1);
      return passage.sentences[safeIndex]?.en || '';
    }
    return passage.sentences.map((s) => s.en).join(' ');
  }, [customText, passage, scope, sentenceIndex, sourceMode]);

  const activeArabicText = useMemo(() => {
    if (sourceMode === 'custom' || !passage || passage.sentences.length === 0) return '';
    if (scope === 'sentence') {
      const safeIndex = Math.min(sentenceIndex, passage.sentences.length - 1);
      return passage.sentences[safeIndex]?.ar || '';
    }
    return passage.sentences.map((s) => s.ar).join(' ');
  }, [passage, scope, sentenceIndex, sourceMode]);

  function handleSpeak(text: string, tag: string, slow = false) {
    if (!text.trim()) return;
    void speakEnglish({
      text,
      voice: selectedVoice,
      slow,
      onStart: () => setSpeakingTag(tag),
      onEnd: () => setSpeakingTag((prev) => (prev === tag ? null : prev)),
      onError: () => setSpeakingTag((prev) => (prev === tag ? null : prev)),
    });
  }

  async function startRecording() {
    if (!activeTargetText) return;
    setRecordError(null);
    setEvaluation(null);
    stopCurrentSpeech();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setRecordError('متصفحك الحالي لا يدعم تسجيل الميكروفون.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        if (speechSessionRef.current) {
          const captured = speechSessionRef.current.stopAndRead();
          if (captured) browserTranscriptRef.current = captured;
          speechSessionRef.current = null;
        }
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        if (recordedUrlRef.current) {
          URL.revokeObjectURL(recordedUrlRef.current);
        }
        const nextUrl = URL.createObjectURL(blob);
        recordedUrlRef.current = nextUrl;
        setRecordedBlob(blob);
        setRecordedUrl(nextUrl);
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      };

      browserTranscriptRef.current = '';
      speechSessionRef.current = startBrowserSpeechCapture('en-US');
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      secondsCountRef.current = 0;
      setRecordingSeconds(0);

      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = window.setInterval(() => {
        secondsCountRef.current += 1;
        const elapsed = secondsCountRef.current;
        setRecordingSeconds(elapsed);
        if (elapsed >= MAX_RECORDING_SECONDS) {
          stopRecording();
        }
      }, 1000);
    } catch {
      setRecordError(
        'تعذر الوصول إلى الميكروفون. يرجى السماح بصلاحية الميكروفون في المتصفح ثم المحاولة.'
      );
    }
  }

  async function analyzeReading() {
    if (!recordedBlob || !activeTargetText) return;
    setRecordError(null);
    setIsAnalyzing(true);
    try {
      const audioBase64 = await blobToBase64(recordedBlob);
      const response = await fetch('/api/reading/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetText: activeTargetText,
          audioBase64,
          mimeType: recordedBlob.type || 'audio/webm',
          browserTranscript: browserTranscriptRef.current || undefined,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as ReadingPronunciationResult & {
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || 'تعذر تحليل القراءة والنطق.');
      }

      setEvaluation(data);
    } catch (err) {
      setRecordError(
        err instanceof Error ? err.message : 'تعذر تحليل تسجيل القراءة.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  }

  function handleSelectSourceMode(nextMode: ReadingSourceMode) {
    setSourceMode(nextMode);
    clearRecording();
    setSentenceIndex(0);
    if (nextMode !== 'custom') {
      void generatePassage(nextMode, level, topic);
    }
  }

  const totalSentences = passage?.sentences.length || 0;
  const safeSentenceIdx = totalSentences > 0 ? Math.min(sentenceIndex, totalSentences - 1) : 0;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white flex items-center gap-2">
            <BookOpenText className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <span>تدريب القراءة وتصحيح الأخطاء اللفظية</span>
          </h2>
          <p className="mt-1 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300">
            اقرأ مقالاً أو جملاً بصوتك، وسيتم تحليل قراءتك كلمةً بكلمة وإبراز الأخطاء اللفظية{' '}
            <strong className="text-red-600 dark:text-rose-400">باللون الأحمر</strong> لتصحيح نطقها فوراً.
          </p>
        </div>

        {sourceMode !== 'custom' && (
          <button
            type="button"
            onClick={() => void generatePassage()}
            disabled={isGenerating || isRecording}
            className="min-h-[44px] flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer self-start sm:self-center shadow-xs"
          >
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            <span>توليد نص جديد</span>
          </button>
        )}
      </div>

      {/* Mode Switcher + Options */}
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1.5">
          <button
            type="button"
            disabled={isRecording}
            onClick={() => handleSelectSourceMode('article')}
            className={`min-h-[44px] flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs sm:text-sm transition-all cursor-pointer ${
              sourceMode === 'article'
                ? 'bg-blue-600 text-white font-extrabold shadow-xs'
                : 'text-slate-700 dark:text-slate-300 font-bold hover:text-black dark:hover:text-white'
            }`}
          >
            <BookOpenText className="h-4 w-4 shrink-0" />
            <span>مقال للقراءة</span>
          </button>

          <button
            type="button"
            disabled={isRecording}
            onClick={() => handleSelectSourceMode('sentences')}
            className={`min-h-[44px] flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs sm:text-sm transition-all cursor-pointer ${
              sourceMode === 'sentences'
                ? 'bg-violet-600 text-white font-extrabold shadow-xs'
                : 'text-slate-700 dark:text-slate-300 font-bold hover:text-black dark:hover:text-white'
            }`}
          >
            <ListChecks className="h-4 w-4 shrink-0" />
            <span>جمل تدريبية</span>
          </button>

          <button
            type="button"
            disabled={isRecording}
            onClick={() => handleSelectSourceMode('custom')}
            className={`min-h-[44px] flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs sm:text-sm transition-all cursor-pointer ${
              sourceMode === 'custom'
                ? 'bg-emerald-600 text-white font-extrabold shadow-xs'
                : 'text-slate-700 dark:text-slate-300 font-bold hover:text-black dark:hover:text-white'
            }`}
          >
            <FilePenLine className="h-4 w-4 shrink-0" />
            <span>نص مخصص</span>
          </button>
        </div>

        {sourceMode !== 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Level */}
            <div>
              <label className="block text-xs font-extrabold text-black dark:text-white mb-1.5">
                مستوى الصعوبة:
              </label>
              <select
                value={level}
                disabled={isGenerating || isRecording}
                onChange={(e) => {
                  const nextLevel = e.target.value as DifficultyLevel;
                  setLevel(nextLevel);
                  void generatePassage(sourceMode, nextLevel, topic);
                }}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs sm:text-sm font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none"
              >
                {(['beginner', 'intermediate', 'advanced'] as DifficultyLevel[]).map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {LEVEL_ARABIC_LABELS[lvl]}
                  </option>
                ))}
              </select>
            </div>

            {/* Topic */}
            <div>
              <label className="block text-xs font-extrabold text-black dark:text-white mb-1.5">
                الموضوع:
              </label>
              <select
                value={topic}
                disabled={isGenerating || isRecording}
                onChange={(e) => {
                  const nextTopic = e.target.value;
                  setTopic(nextTopic);
                  void generatePassage(sourceMode, level, nextTopic);
                }}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs sm:text-sm font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none"
              >
                {TOPIC_OPTIONS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Scope */}
            <div>
              <label className="block text-xs font-extrabold text-black dark:text-white mb-1.5">
                طريقة القراءة:
              </label>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => {
                    setScope('full');
                    clearRecording();
                  }}
                  className={`min-h-[40px] rounded-lg py-1.5 text-xs transition-colors cursor-pointer ${
                    scope === 'full'
                      ? 'bg-white dark:bg-slate-900 text-black dark:text-white font-extrabold shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 font-bold hover:text-black dark:hover:text-white'
                  }`}
                >
                  النص كاملاً
                </button>
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => {
                    setScope('sentence');
                    clearRecording();
                  }}
                  className={`min-h-[40px] rounded-lg py-1.5 text-xs transition-colors cursor-pointer ${
                    scope === 'sentence'
                      ? 'bg-white dark:bg-slate-900 text-black dark:text-white font-extrabold shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 font-bold hover:text-black dark:hover:text-white'
                  }`}
                >
                  جملة بجملة
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Custom Text Editor */}
      {sourceMode === 'custom' && (
        <div className="space-y-2">
          <label className="block text-xs font-extrabold text-black dark:text-white">
            اكتب أو الصق أي مقال أو جمل إنجليزية ترغب في التدرب على قراءتها ونطقها:
          </label>
          <textarea
            dir="ltr"
            rows={4}
            value={customText}
            disabled={isRecording}
            onChange={(e) => {
              setCustomText(e.target.value);
              clearRecording();
            }}
            placeholder="Type or paste an English article or sentences to practice reading aloud..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950 px-4 py-3 font-en text-sm sm:text-base font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none leading-relaxed"
          />
        </div>
      )}

      {generateError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs sm:text-sm font-bold text-red-800 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>{generateError}</span>
        </div>
      )}

      {/* Reading Passage Stage */}
      {isGenerating ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 py-14 text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-blue-600 dark:text-blue-400 mb-3" />
          <p className="text-sm font-extrabold text-slate-700 dark:text-slate-300">
            جارٍ تجهيز {sourceMode === 'article' ? 'المقال التدريبي' : 'الجمل التدريبية'}...
          </p>
        </div>
      ) : (
        activeTargetText && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-5 sm:p-6 space-y-5">
            {/* Title & Sentence Stepper */}
            {sourceMode !== 'custom' && passage && (
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-700/80">
                <div>
                  <h3 dir="ltr" className="font-en text-base sm:text-lg font-extrabold text-black dark:text-white">
                    {passage.titleEn}
                  </h3>
                  <p className="text-xs sm:text-sm font-extrabold text-blue-800 dark:text-sky-300 mt-0.5">
                    {passage.titleAr}
                  </p>
                </div>

                {scope === 'sentence' && totalSentences > 1 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isRecording || safeSentenceIdx === 0}
                      onClick={() => {
                        setSentenceIndex((idx) => Math.max(0, idx - 1));
                        clearRecording();
                      }}
                      className="min-h-[40px] flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-extrabold text-black dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" />
                      <span>السابقة</span>
                    </button>

                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 tabular-nums px-1">
                      {safeSentenceIdx + 1} / {totalSentences}
                    </span>

                    <button
                      type="button"
                      disabled={isRecording || safeSentenceIdx >= totalSentences - 1}
                      onClick={() => {
                        setSentenceIndex((idx) => Math.min(totalSentences - 1, idx + 1));
                        clearRecording();
                      }}
                      className="min-h-[40px] flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-extrabold text-black dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      <span>التالية</span>
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Text Display: Either Plain Reading Text OR Red-Highlighted Evaluation Tokens */}
            {!evaluation ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-5 sm:p-6">
                {sourceMode === 'sentences' && scope === 'full' && passage ? (
                  <ol dir="ltr" className="space-y-3 list-decimal list-inside font-en text-lg sm:text-xl font-bold text-black dark:text-white leading-relaxed">
                    {passage.sentences.map((item, idx) => (
                      <li key={idx} className="leading-relaxed">
                        <span>{item.en}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p dir="ltr" className="font-en text-lg sm:text-xl font-bold text-black dark:text-white leading-loose">
                    {activeTargetText}
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border-2 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-5 sm:p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    نتيجة القراءة التفاعلية (اضغط على أي كلمة حمراء لسماع نطقها الصحيح):
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 inline-block" />
                      صحيح
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-red-600 dark:text-rose-400">
                      <span className="h-2.5 w-2.5 rounded-full bg-red-600 inline-block" />
                      خطأ لفظي / كلمة ناقصة
                    </span>
                  </div>
                </div>

                <div
                  dir="ltr"
                  className="font-en text-lg sm:text-xl leading-[2.3] flex flex-wrap items-baseline gap-x-2 gap-y-2 pt-1"
                >
                  {evaluation.alignedTokens.map((tok, idx) => {
                    const isError = tok.kind === 'wrong' || tok.kind === 'missing';
                    const isSpeakingThis = speakingTag === `tok-${idx}`;
                    return (
                      <span key={`${tok.expectedWord}-${idx}`} className="inline-flex items-baseline">
                        <button
                          type="button"
                          onClick={() => handleSpeak(tok.expectedWord, `tok-${idx}`, false)}
                          title={
                            tok.kind === 'wrong'
                              ? `نطقتها: "${tok.spokenWord}" — اضغط لسماع النطق الصحيح`
                              : tok.kind === 'missing'
                                ? 'كلمة لم تُنطق — اضغط لسماع نطقها'
                                : 'اضغط لسماع الكلمة'
                          }
                          className={`rounded-md transition-all cursor-pointer ${
                            isError
                              ? 'bg-red-100 text-red-700 border-b-2 border-red-600 font-extrabold px-1.5 py-0.5 hover:bg-red-200 dark:bg-rose-950/80 dark:text-rose-300 dark:border-rose-500 dark:hover:bg-rose-900/80'
                              : 'text-emerald-800 dark:text-emerald-300 font-semibold px-0.5 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                          } ${isSpeakingThis ? 'ring-2 ring-blue-500' : ''}`}
                        >
                          {tok.expectedWord}
                          {tok.kind === 'wrong' && tok.spokenWord && (
                            <span
                              dir="rtl"
                              className="ms-1.5 inline-block rounded bg-red-600 px-1.5 py-0.5 font-sans text-[10px] font-bold text-white align-middle"
                            >
                              نطقت: {tok.spokenWord}
                            </span>
                          )}
                          {tok.kind === 'missing' && (
                            <span
                              dir="rtl"
                              className="ms-1.5 inline-block rounded bg-red-600 px-1.5 py-0.5 font-sans text-[10px] font-bold text-white align-middle"
                            >
                              ناقصة
                            </span>
                          )}
                        </button>
                        {tok.punctuationAfter && (
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">
                            {tok.punctuationAfter}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Optional Arabic Meaning (Blue Semantic Container) */}
            {activeArabicText && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowArabic((prev) => !prev)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:underline cursor-pointer"
                >
                  {showArabic ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <Languages className="h-3.5 w-3.5" />
                  <span>{showArabic ? 'إخفاء الترجمة العربية' : 'إظهار الترجمة العربية'}</span>
                </button>

                {showArabic && (
                  <div className="rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-4 py-3 text-xs sm:text-sm font-bold text-blue-900 dark:text-sky-200 leading-relaxed">
                    <span className="font-extrabold text-blue-800 dark:text-sky-300 me-1.5">المعنى بالعربية:</span>
                    {activeArabicText}
                  </div>
                )}
              </div>
            )}

            {/* Listen + Record Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => handleSpeak(activeTargetText, 'full-normal', false)}
                  className="min-h-[44px] flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-extrabold text-black dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  <Volume2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span>{speakingTag === 'full-normal' ? 'جارٍ التشغيل...' : 'استمع للنطق الصحيح'}</span>
                </button>

                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => handleSpeak(activeTargetText, 'full-slow', true)}
                  className="min-h-[44px] flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-extrabold text-black dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  <Gauge className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                  <span>{speakingTag === 'full-slow' ? 'جارٍ التبطيء...' : 'نطق بطيء'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isRecording ? (
                  <button
                    type="button"
                    disabled={!activeTargetText || isAnalyzing}
                    onClick={() => void startRecording()}
                    className="min-h-[44px] flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer shadow-xs"
                  >
                    <Mic className="h-4 w-4" />
                    <span>{recordedUrl ? 'إعادة قراءة وتسجيل صوتي' : 'ابدأ القراءة وسجّل صوتك'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="min-h-[44px] flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-red-700 cursor-pointer tabular-nums shadow-xs animate-pulse"
                  >
                    <Square className="h-4 w-4 fill-current" />
                    <span>إيقاف التسجيل ({recordingSeconds} / {MAX_RECORDING_SECONDS} ث)</span>
                  </button>
                )}

                {recordedUrl && !isRecording && (
                  <button
                    type="button"
                    onClick={clearRecording}
                    disabled={isAnalyzing}
                    className="min-h-[44px] flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-extrabold text-black dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>مسح التسجيل</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      )}

      {recordError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs sm:text-sm text-red-800 dark:text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>{recordError}</span>
        </div>
      )}

      {/* Recorded Audio Playback + Check Trigger */}
      {recordedUrl && !isRecording && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <Play className="h-4 w-4 text-slate-600 dark:text-slate-400 shrink-0" />
              <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">
                تسجيل قراءتك:
              </span>
              <audio controls src={recordedUrl} className="h-9 max-w-[260px]" />
            </div>

            <button
              type="button"
              onClick={() => void analyzeReading()}
              disabled={isAnalyzing}
              className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-blue-700 disabled:bg-slate-400 cursor-pointer shrink-0"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>جارٍ فحص وتصحيح النطق...</span>
                </>
              ) : (
                <span>فحص وتصحيح الأخطاء اللفظية</span>
              )}
            </button>
          </div>

          {/* Evaluation Summary & Red Error Correction Breakdown */}
          {evaluation && (
            <div className="border-t border-slate-100 dark:border-slate-800 pt-5 space-y-5">
              {/* Score Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-4 py-3.5">
                <div className="flex items-center gap-2.5">
                  {evaluation.corrections.length === 0 ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="h-5 w-5 text-red-600 dark:text-rose-400 shrink-0" />
                  )}
                  <div>
                    <p className="text-sm font-extrabold text-black dark:text-white">
                      {evaluation.corrections.length === 0
                        ? 'قراءة ممتازة بدون أخطاء لفظية!'
                        : `تم رصد ${evaluation.corrections.length} ${
                            evaluation.corrections.length === 1 ? 'خطأ لفظي' : 'أخطاء لفظية'
                          } باللون الأحمر`}
                    </p>
                    <p className="text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 mt-0.5">
                      {evaluation.summaryAr}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-left">
                    <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      دقة القراءة
                    </span>
                    <span
                      className={`text-lg font-extrabold tabular-nums ${
                        evaluation.score >= 85
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : evaluation.score >= 60
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-red-600 dark:text-rose-400'
                      }`}
                    >
                      {evaluation.score}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Transcript Heard */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/60 px-4 py-3">
                <span className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                  النص المسموع من قراءتك:
                </span>
                <p dir="ltr" className="font-en text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {evaluation.transcript ? `“${evaluation.transcript}”` : '(لم يتم التقاط كلام واضح في التسجيل)'}
                </p>
              </div>

              {/* Red Corrections Cards */}
              {evaluation.corrections.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-sm font-extrabold text-red-700 dark:text-rose-400 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>تصحيح الأخطاء اللفظية (باللون الأحمر):</span>
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {evaluation.corrections.map((item, idx) => (
                      <div
                        key={`${item.expectedWord}-${idx}`}
                        className="rounded-xl border border-red-200 dark:border-rose-900/70 bg-red-50/70 dark:bg-rose-950/35 p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                dir="ltr"
                                className="font-en text-base font-extrabold text-red-700 dark:text-rose-300"
                              >
                                {item.expectedWord}
                              </span>
                              <span className="rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">
                                {item.kind === 'wrong' ? 'نطق خاطئ' : 'كلمة ناقصة'}
                              </span>
                            </div>

                            {item.kind === 'wrong' && item.spokenAs && (
                              <p className="mt-1 text-xs text-red-800 dark:text-rose-300/90">
                                سُمعت كـ:{' '}
                                <strong dir="ltr" className="font-en line-through">
                                  {item.spokenAs}
                                </strong>
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleSpeak(item.expectedWord, `corr-${idx}`, false)}
                              title="استمع للنطق الصحيح"
                              className="min-h-[38px] flex items-center gap-1 rounded-xl border border-red-300 dark:border-rose-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-extrabold text-red-700 dark:text-rose-300 hover:bg-red-100 dark:hover:bg-rose-900/50 cursor-pointer"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              <span>نطق</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSpeak(item.expectedWord, `corr-slow-${idx}`, true)}
                              title="استمع ببطء"
                              className="min-h-[38px] flex items-center gap-1 rounded-xl border border-red-300 dark:border-rose-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-extrabold text-red-700 dark:text-rose-300 hover:bg-red-100 dark:hover:bg-rose-900/50 cursor-pointer"
                            >
                              <Gauge className="h-3.5 w-3.5" />
                              <span>بطيء</span>
                            </button>
                          </div>
                        </div>

                        <p className="rounded-lg bg-white/80 dark:bg-slate-900/70 px-3 py-2 text-xs font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                          {item.correctionTipAr}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {evaluation.extraSpokenWords.length > 0 && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-300">
                  <span className="font-bold">كلمات إضافية ذُكرت خارج النص: </span>
                  <span dir="ltr" className="font-en font-semibold">
                    {evaluation.extraSpokenWords.join(', ')}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
