import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Hand,
  HelpCircle,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Target,
  Volume2,
  XCircle,
} from 'lucide-react';
import { POS_ARABIC_LABELS, VocabWord, VoiceName } from '../types/vocab';
import { speakEnglish, stopCurrentSpeech } from '../utils/audioPlayer';
import {
  RadialMeaningChoice,
  buildInitialGuessQueue,
  buildRadialChoices,
  enqueueWordForRepetition,
} from '../utils/guessGameLogic';

interface GuessAndLearnViewProps {
  words: VocabWord[];
  selectedVoice: VoiceName;
  onRateWord: (id: string, outcome: 'repeat' | 'review' | 'mastered') => void;
  onUpdateWord?: (id: string, patch: Partial<VocabWord>) => void;
  onGoToExtract: () => void;
}

const DEMO_STARTER_WORDS: VocabWord[] = [
  {
    id: 'demo-guess-1',
    word: 'Resilient',
    arabicMeaning: 'مرن وقادر على التعافي',
    partOfSpeech: 'adjective',
    phonetic: '/rɪˈzɪljənt/',
    exampleEn: 'She stayed resilient despite the challenges.',
    exampleAr: 'بقيت مرنة وقادرة على الصمود رغم التحديات.',
    level: 'intermediate',
    deck: 'تجريبي',
    status: 'learning',
    reviewCount: 0,
    correctCount: 0,
    createdAt: 1,
  },
  {
    id: 'demo-guess-2',
    word: 'Schedule',
    arabicMeaning: 'جدول مواعيد',
    partOfSpeech: 'noun',
    phonetic: '/ˈskedʒuːl/',
    exampleEn: 'Let me check my schedule for tomorrow.',
    exampleAr: 'دعني أتحقق من جدول مواعيدي لغد.',
    level: 'beginner',
    deck: 'تجريبي',
    status: 'learning',
    reviewCount: 0,
    correctCount: 0,
    createdAt: 2,
  },
  {
    id: 'demo-guess-3',
    word: 'Accomplish',
    arabicMeaning: 'ينجز أو يحقق',
    partOfSpeech: 'verb',
    phonetic: '/əˈkɑːmplɪʃ/',
    exampleEn: 'We can accomplish more when we work together.',
    exampleAr: 'يمكننا إنجاز المزيد عندما نعمل معاً.',
    level: 'intermediate',
    deck: 'تجريبي',
    status: 'learning',
    reviewCount: 0,
    correctCount: 0,
    createdAt: 3,
  },
  {
    id: 'demo-guess-4',
    word: 'Curious',
    arabicMeaning: 'فضولي وشغوف بالمعرفة',
    partOfSpeech: 'adjective',
    phonetic: '/ˈkjʊriəs/',
    exampleEn: 'Children are naturally curious about the world.',
    exampleAr: 'الأطفال فضوليون بطبيعتهم تجاه العالم.',
    level: 'beginner',
    deck: 'تجريبي',
    status: 'learning',
    reviewCount: 0,
    correctCount: 0,
    createdAt: 4,
  },
  {
    id: 'demo-guess-5',
    word: 'Accurate',
    arabicMeaning: 'دقيق وصحيح',
    partOfSpeech: 'adjective',
    phonetic: '/ˈækjərət/',
    exampleEn: 'Please give me an accurate summary.',
    exampleAr: 'من فضلك أعطني ملخصاً دقيقاً.',
    level: 'intermediate',
    deck: 'تجريبي',
    status: 'learning',
    reviewCount: 0,
    correctCount: 0,
    createdAt: 5,
  },
  {
    id: 'demo-guess-6',
    word: 'Improve',
    arabicMeaning: 'يحسّن أو يطوّر',
    partOfSpeech: 'verb',
    phonetic: '/ɪmˈpruːv/',
    exampleEn: 'Daily reading helps improve your vocabulary.',
    exampleAr: 'القراءة اليومية تساعد في تحسين مفرداتك.',
    level: 'beginner',
    deck: 'تجريبي',
    status: 'learning',
    reviewCount: 0,
    correctCount: 0,
    createdAt: 6,
  },
];

function playFeedbackTone(kind: 'correct' | 'wrong') {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'correct') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.09);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.start(now);
      osc.stop(now + 0.29);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.setValueAtTime(190, now + 0.1);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.start(now);
      osc.stop(now + 0.29);
    }

    osc.onended = () => {
      void ctx.close().catch(() => undefined);
    };
  } catch {
    // Web Audio API optional; ignore blocked contexts
  }
}

interface DragState {
  choiceId: string;
  pointerId: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  hasMoved: boolean;
}

interface TurnResolution {
  status: 'correct' | 'wrong' | 'skipped';
  selectedChoiceId: string | null;
  wasRetryWord: boolean;
}

export function GuessAndLearnView({
  words,
  selectedVoice,
  onRateWord,
  onUpdateWord,
  onGoToExtract,
}: GuessAndLearnViewProps) {
  const [usingDemoPool, setUsingDemoPool] = useState(false);
  const activePool = useMemo(
    () => (words.length > 0 && !usingDemoPool ? words : usingDemoPool ? DEMO_STARTER_WORDS : []),
    [words, usingDemoPool]
  );

  const [choiceCount, setChoiceCount] = useState<3 | 4 | 6>(() =>
    words.length >= 6 ? 6 : words.length === 3 ? 3 : 4
  );
  const [interactionMode, setInteractionMode] = useState<'drag' | 'tap'>('drag');
  const [autoSpeak, setAutoSpeak] = useState(true);

  const [queue, setQueue] = useState<string[]>(() =>
    activePool.length > 0 ? buildInitialGuessQueue(activePool, 10) : []
  );
  const [queueIdx, setQueueIdx] = useState(0);
  const [choices, setChoices] = useState<RadialMeaningChoice[]>([]);
  const [resolution, setResolution] = useState<TurnResolution | null>(null);

  // Track misses & repetition within the session
  const [retryCounts, setRetryCounts] = useState<Record<string, number>>({});
  const [missedWordIds, setMissedWordIds] = useState<string[]>([]);
  const [firstTryCorrectCount, setFirstTryCorrectCount] = useState(0);
  const [learnedAfterRepeatCount, setLearnedAfterRepeatCount] = useState(0);

  const [dragState, setDragState] = useState<DragState | null>(null);
  const [isOverDropZone, setIsOverDropZone] = useState(false);
  const [dragTapHint, setDragTapHint] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const centerDropRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const dragTapHintTimerRef = useRef<number | null>(null);
  const autoAdvanceTimerRef = useRef<number | null>(null);

  const wordsById = useMemo(() => {
    const map = new Map<string, VocabWord>();
    for (const w of activePool) map.set(w.id, w);
    return map;
  }, [activePool]);

  const activePoolRef = useRef(activePool);
  activePoolRef.current = activePool;
  const wordsByIdRef = useRef(wordsById);
  wordsByIdRef.current = wordsById;

  const currentWordId = queue[queueIdx];
  const currentWord = currentWordId ? wordsById.get(currentWordId) : undefined;
  const isRoundFinished = queue.length > 0 && queueIdx >= queue.length;

  const clearAutoAdvanceTimer = useCallback(() => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, []);

  const startNewRound = useCallback(
    (customSubset?: VocabWord[], overrideChoiceCount?: 3 | 4 | 6) => {
      clearAutoAdvanceTimer();
      stopCurrentSpeech();
      const poolSource =
        customSubset && customSubset.length > 0 ? customSubset : activePoolRef.current;
      const nextQueue = buildInitialGuessQueue(poolSource, 10);
      setQueue(nextQueue);
      setQueueIdx(0);
      setResolution(null);
      setRetryCounts({});
      setMissedWordIds([]);
      setFirstTryCorrectCount(0);
      setLearnedAfterRepeatCount(0);
      setDragState(null);
      dragStateRef.current = null;
      setIsOverDropZone(false);
      setDragTapHint(false);

      const firstWord = nextQueue[0]
        ? poolSource.find((w) => w.id === nextQueue[0]) ||
          activePoolRef.current.find((w) => w.id === nextQueue[0])
        : undefined;
      if (firstWord) {
        setChoices(
          buildRadialChoices(firstWord, activePoolRef.current, overrideChoiceCount ?? choiceCount)
        );
      } else {
        setChoices([]);
      }
    },
    [choiceCount, clearAutoAdvanceTimer]
  );

  // Sync initial queue when words load or user toggles demo pool
  useEffect(() => {
    if (activePool.length > 0 && queue.length === 0) {
      startNewRound(activePool);
    }
  }, [activePool, queue.length, startNewRound]);

  // Recover cleanly if the queued word was deleted/replaced externally
  useEffect(() => {
    if (activePool.length > 0 && queue.length > 0 && !isRoundFinished && !currentWord) {
      startNewRound(activePool);
    }
  }, [activePool, currentWord, isRoundFinished, queue.length, startNewRound]);

  // Rebuild radial choices ONLY when advancing to a new card index/ID or changing choiceCount.
  // Never include activePool/currentWord object identity here, otherwise calling onRateWord/onUpdateWord
  // mid-turn would wipe `resolution` and trap the learner on the same word.
  useEffect(() => {
    if (!currentWordId || isRoundFinished) return;
    const targetWord = wordsByIdRef.current.get(currentWordId);
    if (!targetWord) return;
    clearAutoAdvanceTimer();
    setChoices(buildRadialChoices(targetWord, activePoolRef.current, choiceCount));
    setResolution(null);
    setDragState(null);
    dragStateRef.current = null;
    setIsOverDropZone(false);
  }, [queueIdx, currentWordId, choiceCount, isRoundFinished, clearAutoAdvanceTimer]);

  // Auto-pronounce the center English word cleanly once per card step
  useEffect(() => {
    if (!autoSpeak || !currentWordId || isRoundFinished) return;
    const targetWord = wordsByIdRef.current.get(currentWordId);
    if (!targetWord) return;
    const t = window.setTimeout(() => {
      void speakEnglish({
        text: targetWord.word,
        voice: selectedVoice,
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    }, 220);
    return () => window.clearTimeout(t);
  }, [autoSpeak, currentWordId, isRoundFinished, selectedVoice, queueIdx]);

  useEffect(() => {
    return () => {
      clearAutoAdvanceTimer();
      stopCurrentSpeech();
      if (dragTapHintTimerRef.current) {
        window.clearTimeout(dragTapHintTimerRef.current);
      }
    };
  }, [clearAutoAdvanceTimer]);

  const checkHitDropZone = useCallback((clientX: number, clientY: number): boolean => {
    const el = centerDropRef.current;
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const pad = 34; // generous ergonomic drop target around the center word circle
    return (
      clientX >= rect.left - pad &&
      clientX <= rect.right + pad &&
      clientY >= rect.top - pad &&
      clientY <= rect.bottom + pad
    );
  }, []);

  const handleEvaluateChoice = useCallback(
    (choice: RadialMeaningChoice | null, skipped = false) => {
      if (!currentWord || resolution) return;

      const isRetryWord = missedWordIds.includes(currentWord.id);
      const isRealWord = !usingDemoPool && words.some((w) => w.id === currentWord.id);

      if (!skipped && choice?.isCorrect) {
        playFeedbackTone('correct');
        setResolution({
          status: 'correct',
          selectedChoiceId: choice.id,
          wasRetryWord: isRetryWord,
        });

        if (isRetryWord) {
          setLearnedAfterRepeatCount((c) => c + 1);
        } else {
          setFirstTryCorrectCount((c) => c + 1);
        }

        if (isRealWord) {
          onRateWord(currentWord.id, 'mastered');
          onUpdateWord?.(currentWord.id, {
            status: 'mastered',
            needsRepetition: false,
          });
        }

        clearAutoAdvanceTimer();
        autoAdvanceTimerRef.current = window.setTimeout(() => {
          autoAdvanceTimerRef.current = null;
          stopCurrentSpeech();
          setQueueIdx((i) => i + 1);
        }, 1150);
        return;
      }

      // Wrong answer or "لا أعرفها": record miss, mark needsRepetition, and re-queue in session
      playFeedbackTone('wrong');
      setResolution({
        status: skipped ? 'skipped' : 'wrong',
        selectedChoiceId: choice ? choice.id : null,
        wasRetryWord: isRetryWord,
      });

      setMissedWordIds((prev) =>
        prev.includes(currentWord.id) ? prev : [...prev, currentWord.id]
      );

      const priorRetries = retryCounts[currentWord.id] || 0;
      if (priorRetries < 2) {
        setRetryCounts((prev) => ({
          ...prev,
          [currentWord.id]: priorRetries + 1,
        }));
        setQueue((prevQueue) =>
          enqueueWordForRepetition(prevQueue, queueIdx, currentWord.id, 2)
        );
      }

      if (isRealWord) {
        onRateWord(currentWord.id, 'repeat');
        onUpdateWord?.(currentWord.id, {
          status: 'learning',
          needsRepetition: true,
        });
      }
    },
    [
      clearAutoAdvanceTimer,
      currentWord,
      missedWordIds,
      onRateWord,
      onUpdateWord,
      queueIdx,
      resolution,
      retryCounts,
      usingDemoPool,
      words,
    ]
  );

  // Global pointer move / up listeners for crisp drag across mouse & touch
  useEffect(() => {
    if (!dragState) return;

    const handlePointerMove = (e: PointerEvent) => {
      const current = dragStateRef.current;
      if (!current || e.pointerId !== current.pointerId) return;
      const dx = e.clientX - current.startX;
      const dy = e.clientY - current.startY;
      const moved = current.hasMoved || Math.hypot(dx, dy) > 6;
      const next: DragState = { ...current, dx, dy, hasMoved: moved };
      dragStateRef.current = next;
      setDragState(next);
      setIsOverDropZone(moved && checkHitDropZone(e.clientX, e.clientY));
    };

    const handlePointerUp = (e: PointerEvent) => {
      const current = dragStateRef.current;
      if (!current || e.pointerId !== current.pointerId) return;

      const droppedOnCenter = current.hasMoved && checkHitDropZone(e.clientX, e.clientY);
      dragStateRef.current = null;
      setDragState(null);
      setIsOverDropZone(false);

      if (droppedOnCenter) {
        const picked = choices.find((c) => c.id === current.choiceId);
        if (picked) {
          handleEvaluateChoice(picked, false);
        }
      } else if (!current.hasMoved && interactionMode === 'drag') {
        setDragTapHint(true);
        if (dragTapHintTimerRef.current) window.clearTimeout(dragTapHintTimerRef.current);
        dragTapHintTimerRef.current = window.setTimeout(() => {
          setDragTapHint(false);
        }, 2000);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [checkHitDropZone, choices, dragState !== null, handleEvaluateChoice, interactionMode]);

  function handleOptionPointerDown(e: React.PointerEvent, choice: RadialMeaningChoice) {
    if (resolution) return;
    if (interactionMode === 'tap') {
      handleEvaluateChoice(choice, false);
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    const initial: DragState = {
      choiceId: choice.id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      dx: 0,
      dy: 0,
      hasMoved: false,
    };
    dragStateRef.current = initial;
    setDragState(initial);
  }

  function handleNextCard() {
    clearAutoAdvanceTimer();
    stopCurrentSpeech();
    setQueueIdx((i) => i + 1);
  }

  function handleSpeakCenter() {
    if (!currentWord) return;
    void speakEnglish({
      text: currentWord.word,
      voice: selectedVoice,
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
      onError: () => setIsSpeaking(false),
    });
  }

  // Empty state when user has no saved vocabulary yet
  if (activePool.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
          <Target className="h-6 w-6" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          لعبة خمن وتعلم الدائرية
        </h2>
        <p className="mt-2 mx-auto max-w-md text-sm text-slate-600 dark:text-slate-400">
          أضف بعض الكلمات أولاً للتدرب على سحب المعنى العربي الصحيح إلى الكلمة الإنجليزية، أو جرّب الآن بكلمات نموذجية.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onGoToExtract}
            className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            إضافة كلمات جديدة
          </button>
          <button
            type="button"
            onClick={() => {
              setUsingDemoPool(true);
              setQueue([]);
            }}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-5 py-2.5 text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            تجربة سريعة بكلمات نموذجية
          </button>
        </div>
      </div>
    );
  }

  // Round Summary View
  if (isRoundFinished) {
    const missedWordsList = missedWordIds
      .map((id) => wordsById.get(id))
      .filter((w): w is VocabWord => Boolean(w));
    const uniqueWordCount = new Set(queue).size;
    const accuracyPct =
      uniqueWordCount > 0 ? Math.round((firstTryCorrectCount / uniqueWordCount) * 100) : 100;

    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2 pb-5 border-b border-slate-100 dark:border-slate-800">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            انتهت جولة خمن وتعلم!
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            كل كلمة لم تعرفها تم حفظها للمراجعة وتكرارها تلقائياً لتثبيتها في ذاكرتك.
          </p>
        </div>

        {/* Clean Unboxed Tabular Stats Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4">
            <span className="block text-xs font-bold text-slate-500 dark:text-slate-400">
              من المحاولة الأولى
            </span>
            <span className="mt-1 block text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {firstTryCorrectCount} / {uniqueWordCount}
            </span>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4">
            <span className="block text-xs font-bold text-slate-500 dark:text-slate-400">
              أُتقنت بعد التكرار
            </span>
            <span className="mt-1 block text-2xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
              {learnedAfterRepeatCount}
            </span>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4">
            <span className="block text-xs font-bold text-slate-500 dark:text-slate-400">
              دقة الجولة
            </span>
            <span className="mt-1 block text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {accuracyPct}%
            </span>
          </div>
        </div>

        {/* Missed / Repeated Words Review */}
        {missedWordsList.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              كلمات احتاجت تكراراً ({missedWordsList.length})
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
              {missedWordsList.map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p dir="ltr" className="font-en text-sm font-extrabold text-black dark:text-white truncate">
                      {w.word}
                    </p>
                    <p className="text-xs font-extrabold text-blue-800 dark:text-sky-300 truncate">
                      {w.arabicMeaning}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void speakEnglish({ text: w.word, voice: selectedVoice })
                    }
                    aria-label={`استمع إلى ${w.word}`}
                    className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-blue-700 dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {missedWordsList.length > 0 && (
            <button
              type="button"
              onClick={() => startNewRound(missedWordsList)}
              className="flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-700 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>تكرار الكلمات الصعبة فقط</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => startNewRound(activePool)}
            className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" />
            <span>جولة جديدة</span>
          </button>
          {!usingDemoPool && words.length < 4 && (
            <button
              type="button"
              onClick={() => {
                setUsingDemoPool(true);
                setQueue([]);
              }}
              className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-5 py-2.5 text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <span>التدرب على كلمات نموذجية إضافية</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const totalSteps = queue.length;
  const currentRetryCount = currentWord ? retryCounts[currentWord.id] || 0 : 0;
  const isWordBeingRepeated = Boolean(
    currentWord && (missedWordIds.includes(currentWord.id) || currentWord.needsRepetition)
  );
  const progressPct = totalSteps > 0 ? Math.round(((queueIdx + 1) / totalSteps) * 100) : 0;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white flex items-center gap-2">
            <Target className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>خمن وتعلم — اسحب المعنى الصحيح</span>
          </h2>
          <p className="mt-1 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300">
            اسحب بطاقة المعنى العربي الصحيحة من الدائرة وأفلتها فوق الكلمة الإنجليزية في الوسط؛ الكلمات التي تخطئ بها تتكرر تلقائياً حتى تتقنها.
          </p>
        </div>

        {/* Interactive Controls Bar */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Choice Count Selector (3 / 4 / 6) */}
          <div
            role="group"
            aria-label="عدد المعاني حول الكلمة"
            className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1"
          >
            {([3, 4, 6] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => {
                  setChoiceCount(cnt);
                  if (currentWord && !resolution) {
                    setChoices(buildRadialChoices(currentWord, activePool, cnt));
                  }
                }}
                className={`min-h-[40px] rounded-lg px-2.5 py-1.5 text-xs whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
                  choiceCount === cnt
                    ? 'bg-blue-600 text-white font-extrabold shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 font-bold hover:text-black dark:hover:text-white'
                }`}
              >
                {cnt} معاني
              </button>
            ))}
          </div>

          {/* Interaction Mode Toggle (Drag vs Tap) */}
          <div
            role="group"
            aria-label="طريقة الاختيار"
            className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1"
          >
            <button
              type="button"
              onClick={() => setInteractionMode('drag')}
              className={`min-h-[40px] flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                interactionMode === 'drag'
                  ? 'bg-violet-600 text-white font-extrabold shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 font-bold hover:text-black dark:hover:text-white'
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
              <span>سحب</span>
            </button>
            <button
              type="button"
              onClick={() => setInteractionMode('tap')}
              className={`min-h-[40px] flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs whitespace-nowrap transition-colors cursor-pointer ${
                interactionMode === 'tap'
                  ? 'bg-violet-600 text-white font-extrabold shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 font-bold hover:text-black dark:hover:text-white'
              }`}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              <span>نقر سريع</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAutoSpeak((v) => !v)}
            className={`min-h-[44px] rounded-xl border px-3 py-1.5 text-xs font-extrabold whitespace-nowrap transition-colors cursor-pointer ${
              autoSpeak
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
            }`}
          >
            نطق تلقائي: {autoSpeak ? 'مفعل' : 'متوقف'}
          </button>
        </div>
      </div>

      {/* Unboxed Quiet Progress Metadata */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <span className="font-bold text-slate-900 dark:text-slate-100">
              البطاقة {queueIdx + 1} من {totalSteps}
            </span>
            <span aria-hidden="true">·</span>
            <span>صحيحة: {firstTryCorrectCount + learnedAfterRepeatCount}</span>
            <span aria-hidden="true">·</span>
            <span>قيد التكرار: {missedWordIds.length}</span>
            {usingDemoPool && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-blue-600 dark:text-blue-400 font-semibold">وضع تجريبي</span>
              </>
            )}
          </div>

          {isWordBeingRepeated && (
            <span className="text-xs font-bold text-amber-700 dark:text-amber-400">
              كلمة متكررة للتثبيت {currentRetryCount > 0 ? `(إعادة ${currentRetryCount})` : ''}
            </span>
          )}
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full bg-blue-600 transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Circular Radial Drag & Drop Arena */}
      {currentWord && (
        <div className="relative mx-auto w-full max-w-[720px] h-[450px] sm:h-[520px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden select-none">
          {/* Concentric Circular Orbit Guides (SVG) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 600 500"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <ellipse
              cx="300"
              cy="250"
              rx="205"
              ry="180"
              fill="none"
              stroke="currentColor"
              strokeDasharray="5 7"
              strokeWidth="1.5"
              className="text-slate-300/80 dark:text-slate-700/70"
            />
            <circle
              cx="300"
              cy="250"
              r="102"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              className={`transition-colors duration-150 ${
                isOverDropZone
                  ? 'text-blue-500 dark:text-blue-400'
                  : 'text-slate-200 dark:text-slate-800'
              }`}
            />
          </svg>

          {/* Center Target Hub (Drop Zone with English Word) */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
            <div
              ref={centerDropRef}
              className={`flex flex-col items-center justify-center text-center rounded-full w-[144px] h-[144px] sm:w-[198px] sm:h-[198px] px-3 sm:px-4 transition-all duration-150 ${
                resolution?.status === 'correct'
                  ? 'border-2 border-emerald-500 bg-emerald-50 dark:bg-emerald-950/90 shadow-lg ring-4 ring-emerald-500/20'
                  : resolution?.status === 'wrong' || resolution?.status === 'skipped'
                    ? 'border-2 border-red-500 bg-red-50 dark:bg-rose-950/90 shadow-lg ring-4 ring-red-500/20'
                    : isOverDropZone
                      ? 'border-2 border-dashed border-blue-600 bg-blue-50 dark:bg-blue-950/90 scale-105 shadow-xl ring-4 ring-blue-500/25'
                      : dragState?.hasMoved
                        ? 'border-2 border-dashed border-blue-400 dark:border-blue-500 bg-white dark:bg-slate-900 shadow-md'
                        : 'border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-md'
              }`}
            >
              <span className="text-[11px] font-extrabold text-violet-700 dark:text-violet-300">
                {POS_ARABIC_LABELS[currentWord.partOfSpeech]}
              </span>

              <h3
                dir="ltr"
                className="mt-1 font-en text-xl sm:text-2xl font-extrabold tracking-tight text-black dark:text-white break-words max-w-full leading-tight"
              >
                {currentWord.word}
              </h3>

              {currentWord.phonetic && (
                <span
                  dir="ltr"
                  className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-full"
                >
                  {currentWord.phonetic}
                </span>
              )}

              <button
                type="button"
                onClick={handleSpeakCenter}
                aria-label={`استمع لنطق ${currentWord.word}`}
                className={`mt-2 min-h-[36px] flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-extrabold transition-colors cursor-pointer ${
                  isSpeaking
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-blue-800 dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-slate-700'
                }`}
              >
                <Volume2 className="h-3.5 w-3.5 shrink-0" />
                <span>استمع</span>
              </button>

              {isOverDropZone && !resolution && (
                <span className="mt-1.5 text-[11px] font-extrabold text-blue-700 dark:text-blue-300">
                  أفلت المعنى هنا
                </span>
              )}
            </div>
          </div>

          {/* Surrounding Circular Arabic Meaning Chips */}
          {choices.map((choice, idx) => {
            const count = choices.length;
            const angle = -Math.PI / 2 + (2 * Math.PI * idx) / count;
            const rx = count === 3 ? 30.5 : 31.5;
            const ry = count === 3 ? 35 : 36.5;
            const leftPct = 50 + rx * Math.cos(angle);
            const topPct = 50 + ry * Math.sin(angle);

            const isThisDragging = dragState?.choiceId === choice.id && dragState.hasMoved;
            const isPickedWrong =
              resolution?.selectedChoiceId === choice.id && !choice.isCorrect;
            const isCorrectReveal = Boolean(resolution && choice.isCorrect);

            let cardTone =
              'border-blue-300 dark:border-sky-800 bg-blue-50/90 dark:bg-sky-950/50 text-blue-900 dark:text-sky-200 hover:border-blue-500 dark:hover:border-sky-400 hover:shadow-md';

            if (isCorrectReveal) {
              cardTone =
                'border-2 border-emerald-500 bg-emerald-50 dark:bg-emerald-950/90 text-emerald-900 dark:text-emerald-200 shadow-md ring-2 ring-emerald-500/25';
            } else if (isPickedWrong) {
              cardTone =
                'border-2 border-red-500 bg-red-50 dark:bg-rose-950/90 text-red-900 dark:text-rose-200 shadow-md';
            } else if (resolution) {
              cardTone =
                'border-slate-200/70 dark:border-slate-800 bg-white/60 dark:bg-slate-900/60 text-slate-400 dark:text-slate-500 opacity-60';
            } else if (isThisDragging) {
              cardTone =
                'border-2 border-blue-600 bg-blue-100 dark:bg-blue-950 text-blue-950 dark:text-blue-100 shadow-xl ring-4 ring-blue-500/20';
            }

            return (
              <div
                key={choice.id}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 ${
                  isThisDragging ? 'z-30' : 'z-20'
                }`}
              >
                <button
                  type="button"
                  disabled={Boolean(resolution)}
                  onPointerDown={(e) => handleOptionPointerDown(e, choice)}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !resolution) {
                      e.preventDefault();
                      handleEvaluateChoice(choice, false);
                    }
                  }}
                  style={
                    isThisDragging && dragState
                      ? {
                          transform: `translate3d(${dragState.dx}px, ${dragState.dy}px, 0) scale(1.06)`,
                        }
                      : undefined
                  }
                  className={`touch-none select-none min-w-[84px] max-w-[110px] sm:min-w-[132px] sm:max-w-[172px] min-h-[44px] rounded-xl border px-2 sm:px-3 py-2 sm:py-2.5 text-center text-xs sm:text-sm font-extrabold leading-snug shadow-xs transition-[border-color,background-color,box-shadow,opacity] duration-150 ${
                    resolution
                      ? 'cursor-default'
                      : interactionMode === 'drag'
                        ? 'cursor-grab active:cursor-grabbing'
                        : 'cursor-pointer'
                  } ${cardTone}`}
                >
                  <span className="block">{choice.arabicMeaning}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Gentle drag instruction toast if user tapped in drag mode */}
      {dragTapHint && !resolution && (
        <div className="flex items-center justify-center gap-2 text-xs font-extrabold text-blue-800 dark:text-sky-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>اسحب البطاقة وأفلتها فوق الكلمة الإنجليزية في الوسط (أو فعّل «نقر سريع» بالأعلى).</span>
        </div>
      )}

      {/* Footer Action / Feedback Bar */}
      {currentWord && !resolution ? (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
            {interactionMode === 'drag'
              ? 'اسحب المعنى الصحيح إلى الدائرة الوسطى'
              : 'اضغط على المعنى العربي الصحيح حول الكلمة'}
          </span>

          <button
            type="button"
            onClick={() => handleEvaluateChoice(null, true)}
            className="min-h-[44px] flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-extrabold text-black dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <HelpCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <span>لا أعرفها (كررها لاحقاً)</span>
          </button>
        </div>
      ) : (
        currentWord &&
        resolution && (
          <div
            className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              resolution.status === 'correct'
                ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/40'
                : 'border-red-200 dark:border-rose-900/70 bg-red-50/80 dark:bg-rose-950/35'
            }`}
          >
            <div className="space-y-2 flex-1 min-w-0">
              <div className="flex items-center gap-2">
                {resolution.status === 'correct' ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="h-5 w-5 text-red-600 dark:text-rose-400 shrink-0" />
                )}
                <p
                  className={`text-sm font-extrabold ${
                    resolution.status === 'correct'
                      ? 'text-emerald-950 dark:text-emerald-200'
                      : 'text-red-950 dark:text-rose-200'
                  }`}
                >
                  {resolution.status === 'correct'
                    ? resolution.wasRetryWord
                      ? 'أحسنت! أتقنت الكلمة بعد تكرارها.'
                      : 'إجابة صحيحة! أحسنت.'
                    : (
                      <>
                        المعنى الصحيح لكلمة{' '}
                        <span dir="ltr" className="font-en text-black dark:text-white">
                          "{currentWord.word}"
                        </span>{' '}
                        هو:{' '}
                        <span className="text-blue-800 dark:text-sky-300">
                          {currentWord.arabicMeaning}
                        </span>
                      </>
                    )}
                </p>
              </div>

              {resolution.status === 'correct' ? (
                <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300/90">
                  {queueIdx + 1 >= totalSteps
                    ? 'تم إتمام جميع كلمات الجولة — جارٍ عرض النتيجة...'
                    : 'جارٍ الانتقال تلقائياً إلى الكلمة التالية...'}
                </p>
              ) : (
                <p className="text-xs font-bold text-red-800 dark:text-rose-300/90">
                  تمت إضافتها للتكرار وستظهر لك مجدداً في هذه الجولة لتثبيت حفظها.
                </p>
              )}

              {currentWord.exampleEn && (
                <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/30 px-3 py-2 text-xs sm:text-sm space-y-0.5">
                  <p dir="ltr" className="font-en font-bold text-black dark:text-white text-left">
                    <span dir="rtl" className="font-ar font-extrabold text-emerald-800 dark:text-emerald-300 me-1.5">
                      المثال:
                    </span>
                    {currentWord.exampleEn}
                  </p>
                  {currentWord.exampleAr && (
                    <p className="font-bold text-emerald-800 dark:text-emerald-300">
                      {currentWord.exampleAr}
                    </p>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleNextCard}
              className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 transition-colors cursor-pointer shrink-0"
            >
              <span>{queueIdx + 1 >= totalSteps ? 'عرض النتيجة' : 'الكلمة التالية'}</span>
              <ArrowLeft className="h-4 w-4" />
            </button>
          </div>
        )
      )}
    </div>
  );
}
