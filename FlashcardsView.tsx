import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Eye,
  Flame,
  Gauge,
  Headphones,
  Keyboard,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Square,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import {
  LEVEL_ARABIC_LABELS,
  POS_ARABIC_LABELS,
  VOICE_OPTIONS,
  VocabWord,
  VoiceName,
} from '../types/vocab';
import {
  speakEnglish,
  speakEnglishGraduated,
  stopCurrentSpeech,
} from '../utils/audioPlayer';
import { getAutoWordColorClasses } from '../utils/studyLevel';
import { DictationCheckerBox } from './DictationCheckerBox';
import { SemanticColorLegend } from './SemanticColorLegend';
import { SpeechSpeedControls } from './SpeechSpeedControls';

interface FlashcardsViewProps {
  words: VocabWord[];
  decks: string[];
  initialDeckFilter?: string;
  customWordIds?: string[] | null;
  onClearCustomWordIds?: () => void;
  overrideWords?: VocabWord[] | null;
  overrideLabel?: string | null;
  onExitOverride?: () => void;
  selectedVoice: VoiceName;
  autoColorCards?: boolean;
  onChangeVoice: (voice: VoiceName) => void;
  onRateWord: (id: string, outcome: 'repeat' | 'review' | 'mastered') => void;
  onUpdateWord: (id: string, patch: Partial<VocabWord>) => void;
  onGoToExtract: () => void;
  onGoToQuiz: () => void;
}

export function FlashcardsView({
  words,
  decks,
  initialDeckFilter = 'all',
  customWordIds = null,
  onClearCustomWordIds,
  overrideWords = null,
  overrideLabel = null,
  onExitOverride,
  selectedVoice,
  autoColorCards = true,
  onChangeVoice,
  onRateWord,
  onUpdateWord,
  onGoToExtract,
  onGoToQuiz,
}: FlashcardsViewProps) {
  const [deckFilter, setDeckFilter] = useState(initialDeckFilter);
  const [onlyLearning, setOnlyLearning] = useState(false);
  const [autoPlay, setAutoPlay] = useState(true);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [graduatedStepRate, setGraduatedStepRate] = useState<number | null>(null);
  const [showDictationPanel, setShowDictationPanel] = useState(false);

  // Active study queue of word IDs
  const [queue, setQueue] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);

  // Audio & Hands-free states
  const [isSpeakingWord, setIsSpeakingWord] = useState(false);
  const [isSpeakingExample, setIsSpeakingExample] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [handsFreeMode, setHandsFreeMode] = useState(false);
  const [handsFreePaused, setHandsFreePaused] = useState(false);
  const [handsFreeStage, setHandsFreeStage] = useState<'word' | 'waiting' | 'example' | null>(null);
  const [handsFreeCountdown, setHandsFreeCountdown] = useState(3);

  // Session counters
  const [sessionCompleted, setSessionCompleted] = useState(0);
  const [sessionMastered, setSessionMastered] = useState(0);
  const [sessionStreak, setSessionStreak] = useState(0);

  const activeWordsSource = useMemo(
    () => (overrideWords && overrideWords.length > 0 ? overrideWords : words),
    [overrideWords, words]
  );

  const wordMap = useMemo(() => {
    const map = new Map<string, VocabWord>();
    for (const w of activeWordsSource) {
      map.set(w.id, w);
    }
    return map;
  }, [activeWordsSource]);

  const customIdSet = useMemo(
    () =>
      !overrideWords && customWordIds && customWordIds.length > 0 ? new Set(customWordIds) : null,
    [customWordIds, overrideWords]
  );

  const filteredPool = useMemo(() => {
    if (overrideWords && overrideWords.length > 0) {
      return overrideWords;
    }
    return words.filter((w) => {
      if (customIdSet && !customIdSet.has(w.id)) return false;
      if (!customIdSet && deckFilter !== 'all' && w.deck !== deckFilter) return false;
      if (onlyLearning && w.status === 'mastered') return false;
      return true;
    });
  }, [words, deckFilter, onlyLearning, customIdSet, overrideWords]);

  const buildFreshQueue = useCallback(() => {
    const flagged = filteredPool.filter((w) => w.needsRepetition);
    const learning = filteredPool.filter((w) => !w.needsRepetition && w.status === 'learning');
    const mastered = filteredPool.filter((w) => !w.needsRepetition && w.status === 'mastered');
    const ordered = [...flagged, ...learning, ...mastered].map((w) => w.id);
    setQueue(ordered);
    setCurrentIndex(0);
    setIsFlipped(false);
    setShowHint(false);
    setSessionCompleted(0);
    setSessionMastered(0);
    setSessionStreak(0);
  }, [filteredPool]);

  useEffect(() => {
    setDeckFilter(initialDeckFilter);
  }, [initialDeckFilter]);

  // Only rebuild the study queue when filter criteria change (not when rating updates word status)
  useEffect(() => {
    if (overrideWords && overrideWords.length > 0) {
      setQueue(overrideWords.map((w) => w.id));
      setCurrentIndex(0);
      setIsFlipped(false);
      setShowHint(false);
      setSessionCompleted(0);
      setSessionMastered(0);
      setSessionStreak(0);
      return;
    }
    const flagged = words.filter((w) => {
      if (customIdSet && !customIdSet.has(w.id)) return false;
      if (!customIdSet && deckFilter !== 'all' && w.deck !== deckFilter) return false;
      if (onlyLearning && w.status === 'mastered' && !w.needsRepetition) return false;
      return Boolean(w.needsRepetition);
    });
    const learning = words.filter((w) => {
      if (w.needsRepetition) return false;
      if (customIdSet && !customIdSet.has(w.id)) return false;
      if (!customIdSet && deckFilter !== 'all' && w.deck !== deckFilter) return false;
      if (onlyLearning && w.status === 'mastered') return false;
      return w.status === 'learning';
    });
    const mastered = onlyLearning
      ? []
      : words.filter((w) => {
          if (w.needsRepetition) return false;
          if (customIdSet && !customIdSet.has(w.id)) return false;
          if (!customIdSet && deckFilter !== 'all' && w.deck !== deckFilter) return false;
          return w.status === 'mastered';
        });
    setQueue([...flagged, ...learning, ...mastered].map((w) => w.id));
    setCurrentIndex(0);
    setIsFlipped(false);
    setShowHint(false);
    setSessionCompleted(0);
    setSessionMastered(0);
    setSessionStreak(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckFilter, onlyLearning, customWordIds, overrideWords]);

  useEffect(() => {
    return () => {
      stopCurrentSpeech();
    };
  }, []);

  const currentWordId = queue[currentIndex];
  const currentCard = currentWordId ? wordMap.get(currentWordId) : undefined;
  const isSessionFinished = queue.length > 0 && currentIndex >= queue.length;

  const playCardWord = useCallback(
    (card: VocabWord, overrideRate?: number) => {
      setAudioError(null);
      void speakEnglish({
        text: card.word,
        voice: selectedVoice,
        rate: overrideRate ?? speechRate,
        onStart: () => setIsSpeakingWord(true),
        onEnd: () => setIsSpeakingWord(false),
        onError: (msg) => {
          setIsSpeakingWord(false);
          setAudioError(msg);
        },
      });
    },
    [selectedVoice, speechRate]
  );

  const playCardWordGraduated = useCallback(
    (card: VocabWord) => {
      setAudioError(null);
      void speakEnglishGraduated({
        text: card.word,
        voice: selectedVoice,
        onStepChange: (r) => setGraduatedStepRate(r),
        onStart: () => setIsSpeakingWord(true),
        onEnd: () => {
          setIsSpeakingWord(false);
          setGraduatedStepRate(null);
        },
        onError: (msg) => {
          setIsSpeakingWord(false);
          setGraduatedStepRate(null);
          setAudioError(msg);
        },
      });
    },
    [selectedVoice]
  );

  const playExampleSentence = useCallback(
    (card: VocabWord, overrideRate?: number) => {
      if (!card.exampleEn) return;
      setAudioError(null);
      void speakEnglish({
        text: card.exampleEn,
        voice: selectedVoice,
        rate: overrideRate ?? speechRate,
        onStart: () => setIsSpeakingExample(true),
        onEnd: () => setIsSpeakingExample(false),
        onError: (msg) => {
          setIsSpeakingExample(false);
          setAudioError(msg);
        },
      });
    },
    [selectedVoice, speechRate]
  );

  const currentCardRef = useRef<VocabWord | undefined>(undefined);
  currentCardRef.current = currentCard;

  // Auto-play English pronunciation when advancing to a new card (disabled during hands-free sequence)
  useEffect(() => {
    if (autoPlay && !handsFreeMode && currentCard && !isSessionFinished) {
      const timer = window.setTimeout(() => {
        playCardWord(currentCard);
      }, 220);
      return () => window.clearTimeout(timer);
    }
  }, [currentIndex, currentCard?.id, autoPlay, handsFreeMode, isSessionFinished, playCardWord]);

  // Sequential Hands-Free Continuous Listening Mode:
  // English word -> 3s wait -> flip card + English example + Arabic translation -> next card
  useEffect(() => {
    if (!handsFreeMode || handsFreePaused || isSessionFinished || !currentWordId) {
      return;
    }
    const card = currentCardRef.current;
    if (!card) return;

    let cancelled = false;
    let activeTimer: number | null = null;

    const waitMs = (ms: number) =>
      new Promise<void>((resolve) => {
        activeTimer = window.setTimeout(() => {
          activeTimer = null;
          resolve();
        }, ms);
      });

    const runSequence = async () => {
      setAudioError(null);
      setIsFlipped(false);
      setShowHint(false);
      setHandsFreeStage('word');
      setHandsFreeCountdown(3);

      await speakEnglish({
        text: card.word,
        voice: selectedVoice,
        rate: speechRate,
        onStart: () => {
          if (!cancelled) setIsSpeakingWord(true);
        },
        onEnd: () => {
          if (!cancelled) setIsSpeakingWord(false);
        },
        onError: (msg) => {
          if (!cancelled) {
            setIsSpeakingWord(false);
            setAudioError(msg);
          }
        },
      });
      if (cancelled) return;

      // Wait 3 full seconds with live countdown
      setHandsFreeStage('waiting');
      for (let sec = 3; sec >= 1; sec -= 1) {
        if (cancelled) return;
        setHandsFreeCountdown(sec);
        await waitMs(1000);
      }
      if (cancelled) return;

      // Reveal card back and speak English example + Arabic meaning/translation
      setIsFlipped(true);
      setHandsFreeStage('example');
      await waitMs(250);
      if (cancelled) return;

      if (card.exampleEn.trim()) {
        await speakEnglish({
          text: card.exampleEn,
          voice: selectedVoice,
          rate: speechRate,
          onStart: () => {
            if (!cancelled) setIsSpeakingExample(true);
          },
          onEnd: () => {
            if (!cancelled) setIsSpeakingExample(false);
          },
          onError: (msg) => {
            if (!cancelled) {
              setIsSpeakingExample(false);
              setAudioError(msg);
            }
          },
        });
        if (cancelled) return;
        await waitMs(250);
        if (cancelled) return;
      }

      const arabicParts = [card.arabicMeaning, card.exampleAr]
        .map((part) => (part || '').trim())
        .filter(Boolean);
      if (arabicParts.length > 0) {
        await speakEnglish({
          text: arabicParts.join('. '),
          voice: selectedVoice,
          language: 'ar',
          rate: speechRate,
          onError: (msg) => {
            if (!cancelled) setAudioError(msg);
          },
        });
        if (cancelled) return;
      }

      await waitMs(700);
      if (cancelled) return;

      const isLastCard = currentIndex + 1 >= queue.length;
      if (isLastCard) {
        setHandsFreeMode(false);
        setHandsFreePaused(false);
        setHandsFreeStage(null);
      }
      setIsFlipped(false);
      setShowHint(false);
      setCurrentIndex((idx) => idx + 1);
    };

    void runSequence();

    return () => {
      cancelled = true;
      if (activeTimer !== null) {
        window.clearTimeout(activeTimer);
        activeTimer = null;
      }
      stopCurrentSpeech();
      setIsSpeakingWord(false);
      setIsSpeakingExample(false);
    };
  }, [
    handsFreeMode,
    handsFreePaused,
    isSessionFinished,
    currentWordId,
    currentIndex,
    queue.length,
    selectedVoice,
    speechRate,
  ]);

  const toggleHandsFreeMode = useCallback(() => {
    if (handsFreeMode) {
      stopCurrentSpeech();
      setHandsFreeMode(false);
      setHandsFreePaused(false);
      setHandsFreeStage(null);
      return;
    }
    stopCurrentSpeech();
    setHandsFreePaused(false);
    setHandsFreeMode(true);
  }, [handsFreeMode]);

  const toggleHandsFreePause = useCallback(() => {
    setHandsFreePaused((prev) => {
      const next = !prev;
      if (next) {
        stopCurrentSpeech();
      }
      return next;
    });
  }, []);

  const handleRate = useCallback(
    (outcome: 'repeat' | 'review' | 'mastered') => {
      if (!currentCard) return;
      stopCurrentSpeech();
      onRateWord(currentCard.id, outcome);

      setSessionCompleted((c) => c + 1);

      if (outcome === 'repeat') {
        // Re-insert the card 2 positions later in the session so the learner practices it again
        setQueue((prev) => {
          const next = [...prev];
          const insertAt = Math.min(currentIndex + 3, next.length);
          next.splice(insertAt, 0, currentCard.id);
          return next;
        });
        setSessionStreak(0);
      } else if (outcome === 'mastered') {
        setSessionMastered((m) => m + 1);
        setSessionStreak((s) => s + 1);
      } else {
        setSessionStreak((s) => s + 1);
      }

      setIsFlipped(false);
      setShowHint(false);
      setCurrentIndex((idx) => idx + 1);
    },
    [currentCard, currentIndex, onRateWord]
  );

  // Keyboard shortcuts for desktop study flow
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (!currentCard || isSessionFinished) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped((f) => !f);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        playCardWord(currentCard);
      } else if (e.key === '1') {
        e.preventDefault();
        handleRate('repeat');
      } else if (e.key === '2') {
        e.preventDefault();
        handleRate('review');
      } else if (e.key === '3') {
        e.preventDefault();
        handleRate('mastered');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentCard, isSessionFinished, playCardWord, handleRate]);

  if (activeWordsSource.length === 0) {
    return (
      <section className="mx-auto max-w-[900px] px-4 py-14 text-center">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">لا توجد بطاقات بعد</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            أضف بعض الكلمات الإنجليزية عبر النص أو الصورة أو الملف لتتحول تلقائياً إلى بطاقات
            صوتية تفاعلية.
          </p>
          <button
            type="button"
            onClick={onGoToExtract}
            className="mt-5 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 cursor-pointer"
          >
            إضافة كلمات الآن
          </button>
        </div>
      </section>
    );
  }

  const progressPercent =
    queue.length > 0 ? Math.min(100, Math.round((currentIndex / queue.length) * 100)) : 0;

  const cardColors = currentCard
    ? getAutoWordColorClasses(autoColorCards, currentCard.level, currentCard.status)
    : null;

  return (
    <section className="mx-auto max-w-[1100px] px-4 py-6 sm:py-8 sm:px-6 space-y-5">
      <SemanticColorLegend compact />
      {/* Studio Control Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Deck & Mode Selectors */}
          <div className="flex flex-wrap items-center gap-3">
            {overrideWords && overrideWords.length > 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/40 px-3 py-2 text-xs sm:text-sm font-semibold text-blue-900 dark:text-sky-200">
                <span>
                  {overrideLabel || 'المكتبة'} ({overrideWords.length})
                </span>
                {onExitOverride && (
                  <button
                    type="button"
                    onClick={onExitOverride}
                    className="text-xs font-medium text-blue-700 dark:text-sky-400 underline hover:text-blue-900 dark:hover:text-sky-200 cursor-pointer"
                  >
                    العودة لبطاقاتي
                  </button>
                )}
              </div>
            ) : customIdSet ? (
              <div className="flex items-center gap-2 rounded-lg border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/40 px-3 py-2 text-xs sm:text-sm font-semibold text-blue-900 dark:text-sky-200">
                <span>كلمات مختارة من قائمتك ({customIdSet.size})</span>
                {onClearCustomWordIds && (
                  <button
                    type="button"
                    onClick={onClearCustomWordIds}
                    className="text-xs font-medium text-blue-700 dark:text-sky-400 underline hover:text-blue-900 dark:hover:text-sky-200 cursor-pointer"
                  >
                    عرض كل المجموعات
                  </button>
                )}
              </div>
            ) : (
              <select
                aria-label="اختيار المجموعة"
                value={deckFilter}
                onChange={(e) => setDeckFilter(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">كل المجموعات ({words.length})</option>
                {decks.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            )}

            {!overrideWords && (
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyLearning}
                  onChange={(e) => setOnlyLearning(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                />
                <span>الكلمات التي تحتاج تكراراً فقط</span>
              </label>
            )}
          </div>

          {/* Voice & Audio Studio Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="صوت النطق"
              value={selectedVoice}
              onChange={(e) => onChangeVoice(e.target.value as VoiceName)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 min-h-[44px] text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowDictationPanel((d) => !d)}
              aria-pressed={showDictationPanel}
              className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-2 min-h-[44px] text-xs sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                showDictationPanel
                  ? 'border-violet-700 bg-violet-600 text-white shadow-xs'
                  : 'border-violet-200 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/35 text-violet-900 dark:text-violet-200 hover:bg-violet-100'
              }`}
            >
              <Keyboard className="h-4 w-4" />
              <span>{showDictationPanel ? 'الإملاء السمعي: مفعل' : 'الإملاء السمعي'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoPlay((a) => !a)}
              aria-pressed={autoPlay}
              className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-2 min-h-[44px] text-xs sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                autoPlay
                  ? 'border-blue-700 bg-blue-600 text-white shadow-xs'
                  : 'border-blue-200 dark:border-sky-800 bg-blue-50/75 dark:bg-sky-950/35 text-blue-900 dark:text-sky-200 hover:bg-blue-100'
              }`}
            >
              <Volume2 className="h-4 w-4" />
              <span>نطق تلقائي</span>
            </button>

            <button
              type="button"
              onClick={toggleHandsFreeMode}
              aria-pressed={handsFreeMode}
              className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-2 min-h-[44px] text-xs sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                handsFreeMode
                  ? 'border-emerald-700 bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs'
                  : 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
              }`}
            >
              <Headphones className="h-4 w-4 shrink-0" />
              <span>وضع الاستماع المتواصل (بدون لمس)</span>
            </button>
          </div>
        </div>

        {/* Stepped & Graduated Speech Speed Bar */}
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            سرعة الاستماع (بطيء / عادي / سريع / تدرج):
          </span>
          <SpeechSpeedControls
            compact
            rate={speechRate}
            onChangeRate={(nextRate) => {
              setSpeechRate(nextRate);
              if (currentCard) playCardWord(currentCard, nextRate);
            }}
            onPlayGraduated={currentCard ? () => playCardWordGraduated(currentCard) : undefined}
            isGraduatedPlaying={isSpeakingWord && graduatedStepRate !== null}
            graduatedStepRate={graduatedStepRate}
          />
        </div>
      </div>

      {/* Empty filtered pool */}
      {filteredPool.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            لا توجد كلمات في هذا التصفية
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            ربما أتقنت جميع كلمات هذه المجموعة! يمكنك عرض كل الكلمات أو اختيار مجموعة أخرى.
          </p>
          <button
            type="button"
            onClick={() => {
              setOnlyLearning(false);
              setDeckFilter('all');
            }}
            className="mt-5 rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:hover:bg-blue-500 cursor-pointer"
          >
            عرض جميع البطاقات
          </button>
        </div>
      ) : isSessionFinished ? (
        /* Session Completion Celebration Card */
        <div className="mx-auto max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-400">
            <Award className="h-7 w-7" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">أحسنت! أنهيت جولة البطاقات</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            استمرارك في الاستماع والتكرار يرسّخ المفردات في الذاكرة طويلة المدى.
          </p>

          <div className="my-6 grid grid-cols-2 gap-4 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 tabular-nums">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">مراجعات الجلسة</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{sessionCompleted}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">كلمات أتقنتها</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-400">{sessionMastered}</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={buildFreshQueue}
              className="flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>جولة تكرار جديدة</span>
            </button>
            <button
              type="button"
              onClick={onGoToQuiz}
              className="flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <span>اختبر نفسك سماعياً</span>
            </button>
          </div>
        </div>
      ) : (
        currentCard && cardColors && (
          <div className="mx-auto max-w-2xl">
            {/* Session Progress & Streak */}
            <div className="mb-4 flex items-center justify-between text-xs sm:text-sm text-slate-600 dark:text-slate-400 tabular-nums">
              <div className="flex items-center gap-3">
                <span className="font-semibold text-slate-900 dark:text-white">
                  البطاقة {Math.min(currentIndex + 1, queue.length)} من {queue.length}
                </span>
                <span className="text-slate-400 dark:text-slate-600">·</span>
                <span>{currentCard.deck}</span>
              </div>

              <div className="flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
                <Flame className="h-4 w-4 text-amber-500" />
                <span>تتابع: {sessionStreak}</span>
              </div>
            </div>

            <div className="mb-6 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full bg-blue-600 dark:bg-sky-500 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            {handsFreeMode && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/80 dark:bg-emerald-950/30 px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                  <Headphones className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    {handsFreePaused
                      ? 'الاستماع المتواصل متوقف مؤقتاً'
                      : handsFreeStage === 'word'
                        ? 'جارٍ نطق الكلمة الإنجليزية...'
                        : handsFreeStage === 'waiting'
                          ? `انتظار ${handsFreeCountdown} ثوانٍ قبل المثال والترجمة...`
                          : handsFreeStage === 'example'
                            ? 'جارٍ نطق المثال والترجمة العربية...'
                            : 'جاري تشغيل وضع الاستماع المتواصل...'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleHandsFreePause}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {handsFreePaused ? (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>متابعة الاستماع</span>
                      </>
                    ) : (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>إيقاف مؤقت</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={toggleHandsFreeMode}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-800/60 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Square className="h-3 w-3" />
                    <span>إيقاف</span>
                  </button>
                </div>
              </div>
            )}

            {/* Interactive 3D Flashcard */}
            <div className="card-perspective">
              <div
                className={`relative w-full transition-transform duration-500 ease-out card-preserve-3d min-h-[370px] sm:min-h-[400px] ${
                  isFlipped ? 'card-rotate-y-180' : ''
                }`}
              >
                {/* FRONT FACE (English Word + Pronunciation + Optional Visual) */}
                <div
                  onClick={() => setIsFlipped(true)}
                  role="button"
                  tabIndex={0}
                  aria-label="اضغط لقلب البطاقة وإظهار المعنى بالعربي"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setIsFlipped(true);
                  }}
                  className={`card-backface-hidden absolute inset-0 flex flex-col justify-between overflow-y-auto rounded-2xl border p-6 sm:p-8 shadow-xs cursor-pointer transition-colors ${cardColors.cardSurfaceClass}`}
                >
                  {/* Top Metadata Row */}
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {POS_ARABIC_LABELS[currentCard.partOfSpeech]} ·{' '}
                      {LEVEL_ARABIC_LABELS[currentCard.level]}
                    </span>
                    <span className="tabular-nums">
                      {currentCard.status === 'mastered' ? 'متقنة' : 'قيد التعلم'}
                    </span>
                  </div>

                  {/* Center Word, Audio & Illustration */}
                  <div className="my-auto flex flex-col items-center text-center py-3">
                    <h2
                      dir="ltr"
                      className={`font-en text-4xl sm:text-5xl font-extrabold tracking-tight break-words max-w-full ${cardColors.wordClass}`}
                    >
                      {currentCard.word}
                    </h2>
                    {currentCard.phonetic && (
                      <p dir="ltr" className="mt-1.5 font-mono text-sm sm:text-base text-slate-500 dark:text-slate-400">
                        {currentCard.phonetic}
                      </p>
                    )}

                    {/* Audio & AI Illustration Controls (Stop propagation so clicking doesn't flip card) */}
                    <div
                      className="mt-5 flex flex-wrap items-center justify-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => playCardWord(currentCard)}
                        className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                          isSpeakingWord && graduatedStepRate === null
                            ? 'bg-blue-700 text-white'
                            : 'bg-blue-600 text-white hover:bg-blue-700'
                        }`}
                      >
                        <Volume2 className="h-4 w-4" />
                        <span>
                          {isSpeakingWord && graduatedStepRate === null
                            ? 'جارٍ النطق...'
                            : `استمع للنطق (${speechRate}x)`}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => playCardWord(currentCard, 0.72)}
                        className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                      >
                        <Gauge className="h-3.5 w-3.5" />
                        <span>نطق بطيء</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => playCardWordGraduated(currentCard)}
                        className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:border-indigo-400 transition-colors cursor-pointer"
                      >
                        <TrendingUp className="h-3.5 w-3.5" />
                        <span>
                          {isSpeakingWord && graduatedStepRate !== null
                            ? `تدرج ${graduatedStepRate}x`
                            : 'تدرج بطيء ← سريع'}
                        </span>
                      </button>
                    </div>

                    {/* Optional Example Hint */}
                    {currentCard.exampleEn && (
                      <div className="mt-4" onClick={(e) => e.stopPropagation()}>
                        {!showHint ? (
                          <button
                            type="button"
                            onClick={() => setShowHint(true)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>تلميح: عرض مثال بالإنجليزية</span>
                          </button>
                        ) : (
                          <p dir="ltr" className={`font-en text-xs sm:text-sm max-w-md ${cardColors.exampleEnClass}`}>
                            “{currentCard.exampleEn}”
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bottom Flip Cue */}
                  <div className="flex items-center justify-center gap-1.5 pt-2 text-xs font-medium text-slate-400 dark:text-slate-500">
                    <RotateCw className="h-3.5 w-3.5" />
                    <span>اضغط على البطاقة أو مفتاح Space لإظهار المعنى بالعربي</span>
                  </div>
                </div>

                {/* BACK FACE (Arabic Meaning + Illustration + Example + Audio) */}
                <div
                  onClick={() => setIsFlipped(false)}
                  role="button"
                  tabIndex={0}
                  aria-label="اضغط للعودة إلى الكلمة الإنجليزية"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setIsFlipped(false);
                  }}
                  className={`card-backface-hidden card-rotate-y-180 absolute inset-0 flex flex-col justify-between overflow-y-auto rounded-2xl border p-6 sm:p-8 shadow-xs cursor-pointer transition-colors ${cardColors.cardSurfaceClass}`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span dir="ltr" className={`font-en font-bold text-sm ${cardColors.wordClass}`}>
                      {currentCard.word}
                    </span>
                    <div
                      className="flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => playCardWord(currentCard)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>نطق الكلمة</span>
                      </button>
                    </div>
                  </div>

                  <div className="my-auto text-center py-3 space-y-4">
                    <div className="rounded-2xl border border-blue-200/85 dark:border-sky-800/70 bg-blue-50/80 dark:bg-sky-950/35 px-4 py-3.5">
                      <p className="text-xs sm:text-sm font-extrabold text-blue-600 dark:text-sky-400 mb-1">
                        المعنى:
                      </p>
                      <h3 className={`text-2xl sm:text-3xl font-extrabold leading-snug ${cardColors.meaningClass}`}>
                        {currentCard.arabicMeaning}
                      </h3>
                    </div>

                    {currentCard.exampleEn && (
                      <div
                        className="rounded-2xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/30 p-4 text-start space-y-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1 min-w-0 space-y-1">
                            <span className="block text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                              المثال:
                            </span>
                            <p
                              dir="ltr"
                              className={`font-en text-sm sm:text-base font-bold leading-relaxed text-left ${cardColors.exampleEnClass}`}
                            >
                              {currentCard.exampleEn}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => playExampleSentence(currentCard)}
                            aria-label="استماع لنطق الجملة الإنجليزية"
                            className={`shrink-0 rounded-xl border px-3 py-2 min-h-[40px] text-xs font-extrabold transition-colors cursor-pointer flex items-center gap-1.5 ${
                              isSpeakingExample
                                ? 'border-emerald-700 bg-emerald-600 text-white'
                                : 'border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>نطق الجملة</span>
                          </button>
                        </div>
                        {currentCard.exampleAr && (
                          <p className={`text-sm font-bold leading-relaxed ${cardColors.exampleArClass}`}>
                            {currentCard.exampleAr}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-center gap-1.5 pt-2 text-xs font-bold text-slate-600 dark:text-slate-400">
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>اضغط للعودة أو اختر تقييم حفظك بالأسفل</span>
                  </div>
                </div>
              </div>
            </div>

            {audioError && (
              <p className="mt-3 text-center text-xs font-bold text-rose-600 dark:text-rose-400">{audioError}</p>
            )}

            {/* Flashcards Audio Dictation Box (Listen to word/example, type & auto-flag mistakes) */}
            <div className="mt-5">
              {!showDictationPanel ? (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowDictationPanel(true)}
                    className="inline-flex items-center gap-2 rounded-xl border border-violet-200 dark:border-violet-800/70 bg-violet-50/80 dark:bg-violet-950/35 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-extrabold text-violet-900 dark:text-violet-200 hover:bg-violet-100 dark:hover:bg-violet-900/50 transition-colors cursor-pointer"
                  >
                    <Keyboard className="h-4 w-4" />
                    <span>تدريب الإملاء السمعي لهذه البطاقة</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <DictationCheckerBox
                    compact
                    card={currentCard}
                    selectedVoice={selectedVoice}
                    onResult={(res) => {
                      if (res.isCorrect) {
                        onUpdateWord(currentCard.id, { needsRepetition: false });
                      } else {
                        onRateWord(currentCard.id, 'repeat');
                        onUpdateWord(currentCard.id, {
                          status: 'learning',
                          needsRepetition: true,
                          dictationMistakes: (currentCard.dictationMistakes ?? 0) + 1,
                        });
                      }
                    }}
                  />
                </div>
              )}
            </div>

            {/* Spaced Repetition Rating Buttons */}
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => handleRate('repeat')}
                className="flex items-center justify-center gap-2 rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/85 dark:bg-amber-950/35 px-4 py-3.5 min-h-[48px] text-sm font-extrabold text-amber-950 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors cursor-pointer"
              >
                <RotateCcw className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                <span>أعدها قريباً (1)</span>
              </button>

              <button
                type="button"
                onClick={() => handleRate('review')}
                className="flex items-center justify-center gap-2 rounded-xl border border-blue-300 dark:border-sky-800 bg-blue-50/85 dark:bg-sky-950/35 px-4 py-3.5 min-h-[48px] text-sm font-extrabold text-blue-900 dark:text-sky-200 hover:bg-blue-100 dark:hover:bg-sky-900/45 transition-colors cursor-pointer"
              >
                <span>جيد، سأراجعها (2)</span>
              </button>

              <button
                type="button"
                onClick={() => handleRate('mastered')}
                className="flex items-center justify-center gap-2 rounded-xl border border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/85 dark:bg-emerald-950/35 px-4 py-3.5 min-h-[48px] text-sm font-extrabold text-emerald-950 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                <span>أتقنتها تماماً (3)</span>
              </button>
            </div>

            <p className="mt-4 hidden sm:block text-center text-xs text-slate-400 dark:text-slate-500">
              اختصارات لوحة المفاتيح: Space لقلب البطاقة · R لإعادة النطق · 1 / 2 / 3 للتقييم
            </p>
          </div>
        )
      )}

    </section>
  );
}
