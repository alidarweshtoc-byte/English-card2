import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Gauge,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  PronunciationEvaluation,
  SentenceExerciseItem,
  VocabWord,
  VoiceName,
} from '../types/vocab';
import {
  speakEnglish,
  speakEnglishGraduated,
  stopCurrentSpeech,
} from '../utils/audioPlayer';
import {
  type BrowserSpeechSession,
  startBrowserSpeechCapture,
} from '../utils/browserSpeechRecognition';
import { SpeechSpeedControls } from './SpeechSpeedControls';
import {
  generateSentenceExercisesWithLocalAi,
  hasReadyLocalAi,
  shouldPreferLocalAiFirst,
} from '../utils/localAi';

/* ============================================================================
   1. WORD MATCHING EXERCISE (مطابقة الكلمات الإنجليزية مع معانيها العربية)
============================================================================ */
interface MatchingExerciseProps {
  words: VocabWord[];
  selectedVoice: VoiceName;
  onGoToExtract: () => void;
}

export function MatchingExercise({
  words,
  selectedVoice,
  onGoToExtract,
}: MatchingExerciseProps) {
  const [roundSeed, setRoundSeed] = useState(0);
  const [selectedEnId, setSelectedEnId] = useState<string | null>(null);
  const [selectedArId, setSelectedArId] = useState<string | null>(null);
  const [matchedIds, setMatchedIds] = useState<Set<string>>(new Set());
  const [wrongPair, setWrongPair] = useState<{ en: string; ar: string } | null>(null);
  const [attempts, setAttempts] = useState(0);

  const roundWords = useMemo(() => {
    const shuffled = [...words].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, Math.min(5, shuffled.length));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, roundSeed]);

  const arabicShuffled = useMemo(() => {
    return [...roundWords].sort(() => Math.random() - 0.5);
  }, [roundWords]);

  function startNewRound() {
    setRoundSeed((s) => s + 1);
    setSelectedEnId(null);
    setSelectedArId(null);
    setMatchedIds(new Set());
    setWrongPair(null);
    setAttempts(0);
  }

  function evaluatePair(enId: string, arId: string) {
    setAttempts((a) => a + 1);
    if (enId === arId) {
      setMatchedIds((prev) => new Set(prev).add(enId));
      setSelectedEnId(null);
      setSelectedArId(null);
      setWrongPair(null);
    } else {
      setWrongPair({ en: enId, ar: arId });
      window.setTimeout(() => {
        setSelectedEnId(null);
        setSelectedArId(null);
        setWrongPair(null);
      }, 650);
    }
  }

  function pickEnglish(id: string, wordText: string) {
    if (matchedIds.has(id) || wrongPair) return;
    void speakEnglish({ text: wordText, voice: selectedVoice });
    if (selectedArId) {
      evaluatePair(id, selectedArId);
    } else {
      setSelectedEnId(id === selectedEnId ? null : id);
    }
  }

  function pickArabic(id: string) {
    if (matchedIds.has(id) || wrongPair) return;
    if (selectedEnId) {
      evaluatePair(selectedEnId, id);
    } else {
      setSelectedArId(id === selectedArId ? null : id);
    }
  }

  if (words.length < 2) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-10 text-center space-y-3">
        <h3 className="text-lg font-extrabold text-black dark:text-white">تمرين مطابقة الكلمات</h3>
        <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
          أضف كلمتين على الأقل إلى قائمتك للبدء في تمرين المطابقة.
        </p>
        <button
          type="button"
          onClick={onGoToExtract}
          className="min-h-[44px] mt-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 cursor-pointer"
        >
          إضافة كلمات
        </button>
      </div>
    );
  }

  const isRoundComplete = roundWords.length > 0 && matchedIds.size === roundWords.length;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
        <div className="space-y-1.5">
          <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white">مطابقة الكلمات مع معانيها</h2>
          <p className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3 py-1.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200">
            اختر الكلمة الإنجليزية باللون الأسود ثم اختر المعنى العربي المطابق لها بالأزرق.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm tabular-nums shrink-0">
          <span className="font-bold text-slate-700 dark:text-slate-300">
            المطابقات: <strong className="text-emerald-700 dark:text-emerald-400">{matchedIds.size}</strong> /{' '}
            {roundWords.length}
          </span>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <span className="font-bold text-slate-700 dark:text-slate-300">المحاولات: {attempts}</span>
          <button
            type="button"
            onClick={startNewRound}
            className="min-h-[42px] flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
            <span>جولة جديدة</span>
          </button>
        </div>
      </div>

      {isRoundComplete ? (
        <div className="py-10 text-center space-y-3">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-xl font-extrabold text-black dark:text-white">ممتاز! طابقت جميع الكلمات</h3>
          <p className="text-sm font-bold text-slate-600 dark:text-slate-300 tabular-nums">
            أنهيت الجولة في {attempts} محاولات.
          </p>
          <button
            type="button"
            onClick={startNewRound}
            className="min-h-[46px] mt-2 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" />
            <span>العب جولة أخرى</span>
          </button>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* English Column (Black words) */}
          <div className="space-y-2.5">
            <p className="text-xs font-extrabold text-black dark:text-white mb-2">الكلمات الإنجليزية</p>
            {roundWords.map((w) => {
              const isMatched = matchedIds.has(w.id);
              const isSelected = selectedEnId === w.id;
              const isWrong = wrongPair?.en === w.id;

              return (
                <button
                  key={w.id}
                  type="button"
                  disabled={isMatched}
                  onClick={() => pickEnglish(w.id, w.word)}
                  className={`min-h-[50px] flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors cursor-pointer disabled:cursor-default ${
                    isMatched
                      ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 opacity-75'
                      : isWrong
                        ? 'border-red-400 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-300'
                        : isSelected
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-black dark:text-white ring-2 ring-blue-500/20'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-black dark:text-white hover:border-slate-400 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <Volume2 className="h-4 w-4 shrink-0 text-blue-600 dark:text-sky-400" />
                  <span dir="ltr" className="font-en text-base font-extrabold">
                    {w.word}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Arabic Meanings Column (Semantic Blue) */}
          <div className="space-y-2.5">
            <p className="text-xs font-extrabold text-blue-800 dark:text-sky-300 mb-2">المعاني بالعربية</p>
            {arabicShuffled.map((w) => {
              const isMatched = matchedIds.has(w.id);
              const isSelected = selectedArId === w.id;
              const isWrong = wrongPair?.ar === w.id;

              return (
                <button
                  key={w.id}
                  type="button"
                  disabled={isMatched}
                  onClick={() => pickArabic(w.id)}
                  className={`min-h-[50px] flex w-full items-center justify-between rounded-xl border px-4 py-3 text-start transition-colors cursor-pointer disabled:cursor-default ${
                    isMatched
                      ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 opacity-75'
                      : isWrong
                        ? 'border-red-400 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-300'
                        : isSelected
                          ? 'border-blue-600 bg-blue-100/80 dark:bg-sky-950/60 text-blue-950 dark:text-sky-100 ring-2 ring-blue-500/20'
                          : 'border-blue-200/80 dark:border-sky-800/70 bg-blue-50/50 dark:bg-sky-950/25 text-blue-800 dark:text-sky-300 hover:border-blue-400 dark:hover:border-sky-600 hover:bg-blue-50 dark:hover:bg-sky-950/45'
                  }`}
                >
                  <span className="text-sm sm:text-base font-extrabold">{w.arabicMeaning}</span>
                  {isMatched && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   2. SENTENCE REORDERING EXERCISE (إعادة ترتيب الكلمات لتكوين جمل صحيحة)
============================================================================ */
interface SentenceBuilderExerciseProps {
  words: VocabWord[];
  selectedVoice: VoiceName;
}

interface IndexedToken {
  idx: number;
  text: string;
}

export function SentenceBuilderExercise({
  words,
  selectedVoice,
}: SentenceBuilderExerciseProps) {
  const [exercises, setExercises] = useState<SentenceExerciseItem[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [poolTokens, setPoolTokens] = useState<IndexedToken[]>([]);
  const [builtTokens, setBuiltTokens] = useState<IndexedToken[]>([]);
  const [checkStatus, setCheckStatus] = useState<'idle' | 'correct' | 'wrong'>('idle');

  function setupSentenceTokens(item: SentenceExerciseItem) {
    const indexed = item.tokens.map((text, idx) => ({ idx, text }));
    // Shuffle tokens until different from original order (if length > 1)
    let shuffled = [...indexed].sort(() => Math.random() - 0.5);
    if (
      indexed.length > 1 &&
      shuffled.map((t) => t.text).join(' ') === indexed.map((t) => t.text).join(' ')
    ) {
      shuffled = [...shuffled.slice(1), shuffled[0]];
    }
    setPoolTokens(shuffled);
    setBuiltTokens([]);
    setCheckStatus('idle');
  }

  async function loadExercises() {
    setErrorMsg(null);
    setIsLoading(true);

    const runLocalExercisesFallback = async (): Promise<SentenceExerciseItem[] | null> => {
      if (!hasReadyLocalAi()) return null;
      const localRes = await generateSentenceExercisesWithLocalAi(
        words.slice(0, 6).map((w) => ({
          word: w.word,
          arabicMeaning: w.arabicMeaning,
          exampleEn: w.exampleEn,
          exampleAr: w.exampleAr,
        }))
      );
      return localRes.exercises;
    };

    try {
      if (shouldPreferLocalAiFirst()) {
        const localExercises = await runLocalExercisesFallback();
        if (localExercises && localExercises.length > 0) {
          setExercises(localExercises);
          setCurrentIdx(0);
          setupSentenceTokens(localExercises[0]);
          return;
        }
      }

      const response = await fetch('/api/exercises/sentences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          words: words.slice(0, 8).map((w) => ({
            word: w.word,
            arabicMeaning: w.arabicMeaning,
          })),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        exercises?: SentenceExerciseItem[];
        error?: string;
      };
      if (!response.ok || !data.exercises?.length) {
        throw new Error(data.error || 'تعذر تجهيز الجمل.');
      }
      setExercises(data.exercises);
      setCurrentIdx(0);
      setupSentenceTokens(data.exercises[0]);
    } catch (err) {
      try {
        const localExercises = await runLocalExercisesFallback();
        if (localExercises && localExercises.length > 0) {
          setExercises(localExercises);
          setCurrentIdx(0);
          setupSentenceTokens(localExercises[0]);
          return;
        }
      } catch {
        // Fall through to original error message
      }
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحميل التمارين.');
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void loadExercises();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentItem = exercises[currentIdx];

  function addToken(token: IndexedToken) {
    if (checkStatus === 'correct') return;
    setCheckStatus('idle');
    setPoolTokens((prev) => prev.filter((t) => t.idx !== token.idx));
    setBuiltTokens((prev) => [...prev, token]);
  }

  function removeToken(token: IndexedToken) {
    if (checkStatus === 'correct') return;
    setCheckStatus('idle');
    setBuiltTokens((prev) => prev.filter((t) => t.idx !== token.idx));
    setPoolTokens((prev) => [...prev, token]);
  }

  function handleCheckSentence() {
    if (!currentItem) return;
    const builtStr = builtTokens
      .map((t) => t.text)
      .join(' ')
      .trim();
    if (builtStr.toLowerCase() === currentItem.sentenceEn.trim().toLowerCase()) {
      setCheckStatus('correct');
      void speakEnglish({ text: currentItem.sentenceEn, voice: selectedVoice });
    } else {
      setCheckStatus('wrong');
    }
  }

  function handleNextSentence() {
    const nextIdx = currentIdx + 1;
    if (nextIdx < exercises.length) {
      setCurrentIdx(nextIdx);
      setupSentenceTokens(exercises[nextIdx]);
    } else {
      void loadExercises();
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
        <div className="space-y-1.5">
          <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white">إعادة ترتيب الكلمات لتكوين جملة</h2>
          <p className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3 py-1.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200">
            رتب الكلمات الإنجليزية بالترتيب الصحيح لتطابق المعنى العربي المعروض بالأزرق.
          </p>
        </div>

        <button
          type="button"
          onClick={loadExercises}
          disabled={isLoading}
          className="min-h-[44px] flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer self-start sm:self-center shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-blue-600 dark:text-sky-400 ${isLoading ? 'animate-spin' : ''}`} />
          <span>توليد جمل جديدة</span>
        </button>
      </div>

      {isLoading ? (
        <div className="py-14 text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-blue-600 dark:text-blue-400 mb-3" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
            جارٍ تجهيز جمل تفاعلية من مفرداتك...
          </p>
        </div>
      ) : errorMsg ? (
        <div className="mt-5 flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm font-bold text-red-800 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>{errorMsg}</span>
        </div>
      ) : (
        currentItem && (
          <div className="mt-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              <span className="font-extrabold text-black dark:text-white">
                الجملة {currentIdx + 1} من {exercises.length}
              </span>
              {currentItem.focusWord && (
                <span>
                  الكلمة المستهدفة:{' '}
                  <strong dir="ltr" className="font-en font-extrabold text-black dark:text-white">
                    {currentItem.focusWord}
                  </strong>
                </span>
              )}
            </div>

            {/* Target Arabic Sentence (Semantic Blue) */}
            <div className="rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 p-4 sm:p-5">
              <p className="text-xs font-extrabold text-blue-800 dark:text-sky-300 mb-1">كوّن الجملة الإنجليزية التي تعني:</p>
              <p className="text-base sm:text-lg font-extrabold text-blue-950 dark:text-sky-100 leading-relaxed">
                {currentItem.sentenceAr}
              </p>
            </div>

            {/* Sentence Drop / Build Zone */}
            <div
              dir="ltr"
              className={`min-h-[88px] rounded-xl border-2 border-dashed p-4 flex flex-wrap items-center gap-2 transition-colors ${
                checkStatus === 'correct'
                  ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/30'
                  : checkStatus === 'wrong'
                    ? 'border-red-300 dark:border-red-700 bg-red-50/40 dark:bg-red-950/30'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950'
              }`}
            >
              {builtTokens.length === 0 ? (
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 mx-auto" dir="rtl">
                  اضغط على الكلمات بالأسفل لترتيبها هنا...
                </span>
              ) : (
                builtTokens.map((token) => (
                  <button
                    key={token.idx}
                    type="button"
                    onClick={() => removeToken(token)}
                    className="min-h-[42px] rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 px-3.5 py-2 font-en text-sm font-extrabold text-black dark:text-white hover:bg-blue-100 dark:hover:bg-blue-900/60 cursor-pointer"
                  >
                    {token.text}
                  </button>
                ))
              )}
            </div>

            {/* Shuffled Word Pool (Black EN tokens) */}
            <div dir="ltr" className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {poolTokens.map((token) => (
                <button
                  key={token.idx}
                  type="button"
                  onClick={() => addToken(token)}
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 font-en text-sm font-extrabold text-black dark:text-white hover:border-blue-400 dark:hover:border-blue-500 hover:bg-white dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  {token.text}
                </button>
              ))}
            </div>

            {/* Feedback Banner */}
            {checkStatus === 'correct' && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 px-4 py-3.5 text-emerald-900 dark:text-emerald-200">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>المثال المكتمل صحيح! أحسنت.</span>
                  </div>
                  <p dir="ltr" className="font-en text-sm font-bold text-black dark:text-white text-left">
                    {currentItem.sentenceEn}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    speakEnglish({ text: currentItem.sentenceEn, voice: selectedVoice })
                  }
                  className="min-h-[42px] flex items-center gap-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-extrabold text-emerald-900 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 cursor-pointer self-start sm:self-center shrink-0"
                >
                  <Volume2 className="h-4 w-4" />
                  <span>إعادة سماع الجملة</span>
                </button>
              </div>
            )}

            {checkStatus === 'wrong' && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs sm:text-sm text-red-900 dark:text-red-300">
                <XCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                <div>
                  <p className="font-extrabold">الترتيب غير دقيق، حاول تعديل الكلمات.</p>
                  <p className="mt-0.5 text-xs font-semibold text-red-800 dark:text-red-300/80">
                    اضغط على أي كلمة في الأعلى لإرجاعها وإعادة المحاولة.
                  </p>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setupSentenceTokens(currentItem)}
                className="min-h-[44px] flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>إعادة الترتيب</span>
              </button>

              <div className="flex items-center gap-2.5">
                {checkStatus !== 'correct' ? (
                  <button
                    type="button"
                    disabled={poolTokens.length > 0}
                    onClick={handleCheckSentence}
                    className="min-h-[44px] rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-600 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    تحقق من الجملة
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleNextSentence}
                    className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors cursor-pointer"
                  >
                    {currentIdx + 1 >= exercises.length ? 'مجموعة جمل جديدة' : 'الجملة التالية'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
}

/* ============================================================================
   3. PRONUNCIATION RECORD & COMPARE EXERCISE (تمارين النطق وتسجيل الصوت)
============================================================================ */
interface PronunciationExerciseProps {
  words: VocabWord[];
  selectedVoice: VoiceName;
  onRateWord?: (id: string, outcome: 'repeat' | 'review' | 'mastered') => void;
}

const CUSTOM_PRACTICE_PHRASES = [
  'Practice makes progress every single day.',
  'Could you please speak a little more slowly?',
  'I am working hard to improve my English pronunciation.',
  'Learning new vocabulary opens doors around the world.',
  'Let us schedule a quick meeting tomorrow morning.',
];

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

export function PronunciationExercise({
  words,
  selectedVoice,
  onRateWord,
}: PronunciationExerciseProps) {
  const [selectedWordId, setSelectedWordId] = useState<string>(words[0]?.id ?? 'custom');
  const [practiceSentenceMode, setPracticeSentenceMode] = useState<'word' | 'sentence'>('word');
  const [customPhrase, setCustomPhrase] = useState(CUSTOM_PRACTICE_PHRASES[0]);
  const [customIndex, setCustomIndex] = useState(0);

  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [isGraduatedPlaying, setIsGraduatedPlaying] = useState(false);
  const [graduatedStepRate, setGraduatedStepRate] = useState<number | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isPlayingModel, setIsPlayingModel] = useState(false);
  const [playingSpeedTag, setPlayingSpeedTag] = useState<'slow' | 'normal' | 'fast' | null>(null);
  const [evaluation, setEvaluation] = useState<PronunciationEvaluation | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const hasManuallyPickedCustomRef = useRef(false);
  const hasAwardedForRecordingRef = useRef(false);
  const speechSessionRef = useRef<BrowserSpeechSession | null>(null);
  const browserTranscriptRef = useRef<string>('');

  // Sync selectedWordId if words arrive or change
  useEffect(() => {
    if (words.length === 0) return;
    if (selectedWordId === 'custom' && !hasManuallyPickedCustomRef.current) {
      setSelectedWordId(words[0].id);
      return;
    }
    if (selectedWordId !== 'custom' && !words.some((w) => w.id === selectedWordId)) {
      setSelectedWordId(words[0].id);
    }
  }, [words, selectedWordId]);

  const navigableWords = useMemo(() => {
    if (practiceSentenceMode === 'sentence') {
      const withSentences = words.filter((w) => Boolean(w.exampleEn?.trim()));
      return withSentences.length > 0 ? withSentences : words;
    }
    return words;
  }, [words, practiceSentenceMode]);

  const activeWord =
    navigableWords.find((w) => w.id === selectedWordId) ||
    words.find((w) => w.id === selectedWordId) ||
    navigableWords[0] ||
    words[0];

  const currentNavIndex = activeWord
    ? navigableWords.findIndex((w) => w.id === activeWord.id)
    : -1;

  const targetText =
    selectedWordId === 'custom' || !activeWord
      ? customPhrase.trim()
      : practiceSentenceMode === 'sentence' && activeWord.exampleEn
        ? activeWord.exampleEn
        : activeWord.word;

  useEffect(() => {
    return () => {
      stopCurrentSpeech();
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  function resetRecording() {
    stopCurrentSpeech();
    setIsPlayingModel(false);
    setPlayingSpeedTag(null);
    setIsGraduatedPlaying(false);
    setGraduatedStepRate(null);
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedBlob(null);
    setRecordedUrl(null);
    setEvaluation(null);
    setErrorMsg(null);
    hasAwardedForRecordingRef.current = false;
    browserTranscriptRef.current = '';
    speechSessionRef.current?.abort();
    speechSessionRef.current = null;
  }

  function handleNextItem() {
    resetRecording();
    if (selectedWordId === 'custom' || navigableWords.length === 0) {
      const nextCustomIdx = (customIndex + 1) % CUSTOM_PRACTICE_PHRASES.length;
      setCustomIndex(nextCustomIdx);
      setCustomPhrase(CUSTOM_PRACTICE_PHRASES[nextCustomIdx]);
      return;
    }
    const nextIdx = currentNavIndex >= 0 ? (currentNavIndex + 1) % navigableWords.length : 0;
    setSelectedWordId(navigableWords[nextIdx].id);
  }

  function handlePrevItem() {
    resetRecording();
    if (selectedWordId === 'custom' || navigableWords.length === 0) {
      const prevCustomIdx =
        (customIndex - 1 + CUSTOM_PRACTICE_PHRASES.length) % CUSTOM_PRACTICE_PHRASES.length;
      setCustomIndex(prevCustomIdx);
      setCustomPhrase(CUSTOM_PRACTICE_PHRASES[prevCustomIdx]);
      return;
    }
    const prevIdx =
      currentNavIndex > 0 ? currentNavIndex - 1 : Math.max(0, navigableWords.length - 1);
    setSelectedWordId(navigableWords[prevIdx].id);
  }

  function handleSpeakAtSpeed(speedTag: 'slow' | 'normal' | 'fast', rateOverride?: number) {
    if (!targetText) return;
    const rateToUse = rateOverride ?? speechRate;
    setIsGraduatedPlaying(false);
    setGraduatedStepRate(null);
    void speakEnglish({
      text: targetText,
      voice: selectedVoice,
      rate: rateToUse,
      slow: rateToUse < 0.8,
      onStart: () => {
        setIsPlayingModel(true);
        setPlayingSpeedTag(speedTag);
      },
      onEnd: () => {
        setIsPlayingModel(false);
        setPlayingSpeedTag(null);
      },
      onError: () => {
        setIsPlayingModel(false);
        setPlayingSpeedTag(null);
      },
    });
  }

  function handlePlayGraduated() {
    if (!targetText) return;
    setPlayingSpeedTag(null);
    void speakEnglishGraduated({
      text: targetText,
      voice: selectedVoice,
      rates: [0.65, 0.95, 1.3],
      onStart: () => {
        setIsPlayingModel(true);
        setIsGraduatedPlaying(true);
      },
      onStepChange: (stepRate) => {
        setGraduatedStepRate(stepRate);
      },
      onEnd: () => {
        setIsPlayingModel(false);
        setIsGraduatedPlaying(false);
        setGraduatedStepRate(null);
      },
      onError: () => {
        setIsPlayingModel(false);
        setIsGraduatedPlaying(false);
        setGraduatedStepRate(null);
      },
    });
  }

  async function startRecording() {
    setErrorMsg(null);
    setEvaluation(null);
    hasAwardedForRecordingRef.current = false;
    stopCurrentSpeech();
    setIsPlayingModel(false);
    setPlayingSpeedTag(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('متصفحك الحالي لا يدعم تسجيل الميكروفون.');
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
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        setRecordedBlob(blob);
        setRecordedUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      };

      browserTranscriptRef.current = '';
      speechSessionRef.current = startBrowserSpeechCapture('en-US');
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);

      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => {
          if (s >= 14) {
            stopRecording();
            return 15;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setErrorMsg(
        'تعذر الوصول إلى الميكروفون. يرجى السماح بصلاحية الميكروفون في المتصفح ثم المحاولة.'
      );
    }
  }

  function stopRecording() {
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
  }

  async function analyzeRecording() {
    if (!recordedBlob || !targetText) return;
    setErrorMsg(null);
    setIsAnalyzing(true);
    try {
      const audioBase64 = await blobToBase64(recordedBlob);
      const response = await fetch('/api/pronunciation-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetText,
          audioBase64,
          mimeType: recordedBlob.type || 'audio/webm',
          browserTranscript: browserTranscriptRef.current || undefined,
        }),
      });
      const data = (await response.json()) as PronunciationEvaluation & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'تعذر تحليل النطق.');
      }
      setEvaluation(data);
      if (
        data.matched &&
        selectedWordId !== 'custom' &&
        activeWord &&
        onRateWord &&
        !hasAwardedForRecordingRef.current
      ) {
        hasAwardedForRecordingRef.current = true;
        onRateWord(activeWord.id, 'review');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر مقارنة التسجيل الصوتي.');
    } finally {
      setIsAnalyzing(false);
    }
  }

  const nextLabel =
    selectedWordId === 'custom'
      ? 'العبارة التالية'
      : practiceSentenceMode === 'sentence'
        ? 'الجملة التالية'
        : 'الكلمة التالية';

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-slate-100 dark:border-slate-800">
        <div className="space-y-1.5">
          <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white">مختبر النطق وتسجيل الصوت</h2>
          <p className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3 py-1.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200">
            استمع للنطق البطيء أو السريع للكلمة أو الجملة، سجّل صوتك بالميكروفون، ثم انتقل للتالي.
          </p>
        </div>

        {selectedWordId !== 'custom' && navigableWords.length > 0 && (
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums self-start sm:self-center shrink-0">
            <button
              type="button"
              onClick={handlePrevItem}
              className="min-h-[42px] inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span>السابق</span>
            </button>
            <span className="px-1.5 font-extrabold text-black dark:text-white">
              {currentNavIndex >= 0 ? currentNavIndex + 1 : 1} / {navigableWords.length}
            </span>
            <button
              type="button"
              onClick={handleNextItem}
              className="min-h-[42px] inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3.5 py-1.5 font-extrabold text-white hover:bg-blue-700 cursor-pointer"
            >
              <span>{nextLabel}</span>
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Word / Phrase Selector */}
      <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-300 mb-1.5">
            اختر كلمة من قائمتك أو عبارة مخصصة:
          </label>
          <select
            value={selectedWordId}
            onChange={(e) => {
              const nextVal = e.target.value;
              hasManuallyPickedCustomRef.current = nextVal === 'custom';
              setSelectedWordId(nextVal);
              resetRecording();
            }}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none"
          >
            {words.map((w) => (
              <option key={w.id} value={w.id}>
                {w.word} — {w.arabicMeaning}
              </option>
            ))}
            <option value="custom">كتابة عبارة إنجليزية مخصصة...</option>
          </select>
        </div>

        {selectedWordId !== 'custom' && activeWord?.exampleEn && (
          <div>
            <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-300 mb-1.5">
              نطاق التدريب (حسب اختيارك):
            </label>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
              <button
                type="button"
                onClick={() => {
                  setPracticeSentenceMode('word');
                  resetRecording();
                }}
                className={`min-h-[40px] rounded-lg py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                  practiceSentenceMode === 'word'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-200 hover:text-black dark:hover:text-white'
                }`}
              >
                الكلمة فقط
              </button>
              <button
                type="button"
                onClick={() => {
                  setPracticeSentenceMode('sentence');
                  resetRecording();
                }}
                className={`min-h-[40px] rounded-lg py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                  practiceSentenceMode === 'sentence'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-200 hover:text-black dark:hover:text-white'
                }`}
              >
                الجملة كاملة
              </button>
            </div>
          </div>
        )}
      </div>

      {selectedWordId === 'custom' && (
        <div className="mt-4 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            dir="ltr"
            value={customPhrase}
            onChange={(e) => {
              setCustomPhrase(e.target.value);
              resetRecording();
            }}
            placeholder="Type any English word or phrase to practice..."
            className="min-h-[44px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 font-en text-sm font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleNextItem}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
          >
            <span>عبارة مقترحة أخرى</span>
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Target Phrase Stage */}
      <div className="mt-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-4 sm:p-6 text-center space-y-3">
        <p dir="ltr" className="font-en text-2xl sm:text-3xl font-extrabold text-black dark:text-white leading-snug">
          {targetText}
        </p>

        {selectedWordId !== 'custom' && activeWord && (
          practiceSentenceMode === 'sentence' && activeWord.exampleAr ? (
            <div className="mx-auto max-w-xl rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 px-4 py-2.5 text-center">
              <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 me-1.5">المثال:</span>
              <span className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                {activeWord.exampleAr}
              </span>
            </div>
          ) : (
            <div className="mx-auto max-w-xl rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-4 py-2.5 text-center">
              <span className="text-sm sm:text-base font-extrabold text-blue-800 dark:text-sky-300">
                {activeWord.arabicMeaning}
              </span>
              {practiceSentenceMode === 'word' && activeWord.phonetic && (
                <span dir="ltr" className="ms-2 font-mono text-xs font-bold text-slate-600 dark:text-slate-300">
                  {activeWord.phonetic}
                </span>
              )}
            </div>
          )
        )}

        {/* Step 1: Slow / Normal / Fast Speech Playback + Record Voice */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            disabled={!targetText}
            onClick={() => handleSpeakAtSpeed('slow', 0.7)}
            className={`min-h-[44px] flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
              isPlayingModel && playingSpeedTag === 'slow'
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Gauge className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <span>{isPlayingModel && playingSpeedTag === 'slow' ? 'جارٍ التشغيل البطيء...' : 'نطق بطيء'}</span>
          </button>

          <button
            type="button"
            disabled={!targetText}
            onClick={() => handleSpeakAtSpeed('normal', speechRate)}
            className={`min-h-[44px] flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
              isPlayingModel && playingSpeedTag === 'normal'
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Volume2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <span>
              {isPlayingModel && playingSpeedTag === 'normal'
                ? 'جارٍ التشغيل...'
                : `استمع (${speechRate.toFixed(speechRate % 1 === 0 ? 1 : 2).replace(/0$/, '')}x)`}
            </span>
          </button>

          <button
            type="button"
            disabled={!targetText}
            onClick={() => handleSpeakAtSpeed('fast', 1.3)}
            className={`min-h-[44px] flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
              isPlayingModel && playingSpeedTag === 'fast'
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Gauge className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>{isPlayingModel && playingSpeedTag === 'fast' ? 'جارٍ التشغيل السريع...' : 'نطق سريع'}</span>
          </button>

          {!isRecording ? (
            <button
              type="button"
              disabled={!targetText || isAnalyzing}
              onClick={startRecording}
              className="min-h-[44px] flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 cursor-pointer"
            >
              <Mic className="h-4 w-4" />
              <span>{recordedUrl ? 'إعادة تسجيل صوتي' : 'سجّل صوتك الآن'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="min-h-[44px] flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-red-700 cursor-pointer tabular-nums"
            >
              <Square className="h-4 w-4 fill-current" />
              <span>إيقاف التسجيل ({recordingSeconds} ث)</span>
            </button>
          )}
        </div>

        {/* Fine-grained Speech Speed & Graduated Controls */}
        <div className="mt-4 flex justify-center">
          <SpeechSpeedControls
            compact
            rate={speechRate}
            onChangeRate={(nextRate) => {
              setSpeechRate(nextRate);
              if (targetText) {
                handleSpeakAtSpeed('normal', nextRate);
              }
            }}
            onPlayGraduated={handlePlayGraduated}
            isGraduatedPlaying={isGraduatedPlaying}
            graduatedStepRate={graduatedStepRate}
          />
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs sm:text-sm text-red-800 dark:text-red-300"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Playback Comparison, AI Evaluation & Next Item Button */}
      {recordedUrl && !isRecording && (
        <div className="mt-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Play className="h-4 w-4 text-slate-600 dark:text-slate-400 shrink-0" />
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">تسجيلك الصوتي:</span>
              <audio controls src={recordedUrl} className="h-9 max-w-[260px]" />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={analyzeRecording}
                disabled={isAnalyzing}
                className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-blue-600 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-700 disabled:bg-slate-400 cursor-pointer"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>جارٍ مقارنة نطقك...</span>
                  </>
                ) : (
                  <span>مقارنة وتقييم النطق</span>
                )}
              </button>

              <button
                type="button"
                onClick={handleNextItem}
                className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <span>التالي ({nextLabel})</span>
                <ArrowLeft className="h-4 w-4" />
              </button>
            </div>
          </div>

          {evaluation && (
            <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {evaluation.matched ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertCircle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                  )}
                  <span className="text-sm font-extrabold text-black dark:text-white">
                    {evaluation.matched ? 'نطق واضح ومطابق!' : 'قريب جداً — واصل التدريب'}
                  </span>
                </div>
                <span className="text-sm font-extrabold text-blue-700 dark:text-sky-400 tabular-nums">
                  الدقة: {evaluation.score}%
                </span>
              </div>

              {evaluation.transcript && (
                <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                  <span>ما سمعه الذكاء الاصطناعي من تسجيلك: </span>
                  <strong dir="ltr" className="font-en font-extrabold text-black dark:text-white">
                    “{evaluation.transcript}”
                  </strong>
                </p>
              )}

              <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 p-3.5 space-y-1">
                <span className="text-xs font-extrabold text-violet-800 dark:text-violet-300">
                  التوضيح والتوجيه:
                </span>
                <p className="text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                  {evaluation.feedbackAr}
                </p>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={resetRecording}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>إعادة التدريب على هذه {practiceSentenceMode === 'sentence' && selectedWordId !== 'custom' ? 'الجملة' : 'الكلمة'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleNextItem}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-blue-700 cursor-pointer"
                >
                  <span>التالي — {nextLabel}</span>
                  <ArrowLeft className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
