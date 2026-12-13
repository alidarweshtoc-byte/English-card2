import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Gauge,
  HelpCircle,
  Keyboard,
  RefreshCw,
  Shuffle,
  Volume2,
} from 'lucide-react';
import { EnglishDialect, VocabWord, VoiceName } from '../types/vocab';
import {
  speakEnglish,
  speakEnglishGraduated,
  stopCurrentSpeech,
} from '../utils/audioPlayer';
import {
  DictationEvaluationResult,
  SentenceDictationResult,
  evaluateDictationSpelling,
  evaluateSentenceWordDictation,
} from '../utils/dictationSpellCheck';
import { SpeechSpeedControls } from './SpeechSpeedControls';

interface ListeningDictationExerciseProps {
  words: VocabWord[];
  selectedVoice: VoiceName;
  onRateWord: (id: string, outcome: 'repeat' | 'review' | 'mastered') => void;
  onUpdateWord?: (id: string, patch: Partial<VocabWord>) => void;
  onGoToExtract: () => void;
}

type DictationFilterMode = 'mixed' | 'word' | 'sentence';

interface PracticePromptItem {
  key: string;
  wordId?: string;
  kind: 'word' | 'sentence';
  englishText: string;
  arabicMeaning: string;
  hintWord?: string;
  levelLabel?: string;
  needsRepetition?: boolean;
}

const BUILTIN_SENTENCE_DRILLS: Array<{
  englishText: string;
  arabicMeaning: string;
  levelLabel: string;
}> = [
  {
    englishText: 'I would like to practice English every morning.',
    arabicMeaning: 'أود أن أمارس اللغة الإنجليزية كل صباح.',
    levelLabel: 'مبتدئ',
  },
  {
    englishText: 'Could you speak a little more slowly please?',
    arabicMeaning: 'هل يمكنك التحدث ببطء أكثر من فضلك؟',
    levelLabel: 'مبتدئ',
  },
  {
    englishText: 'She reads an interesting book before going to sleep.',
    arabicMeaning: 'هي تقرأ كتاباً ممتعاً قبل الذهاب إلى النوم.',
    levelLabel: 'متوسط',
  },
  {
    englishText: 'Learning new vocabulary helps us communicate with confidence.',
    arabicMeaning: 'تعلّم مفردات جديدة يساعدنا على التواصل بثقة.',
    levelLabel: 'متوسط',
  },
  {
    englishText: 'We arrived at the airport early to catch our flight.',
    arabicMeaning: 'وصلنا إلى المطار مبكراً للحاق برحلتنا الجوية.',
    levelLabel: 'متوسط',
  },
  {
    englishText: 'Consistent daily practice turns difficult words into habits.',
    arabicMeaning: 'الممارسة اليومية المستمرة تحوّل الكلمات الصعبة إلى عادات.',
    levelLabel: 'متقدم',
  },
];

export function ListeningDictationExercise({
  words,
  selectedVoice,
  onRateWord,
  onUpdateWord,
  onGoToExtract,
}: ListeningDictationExerciseProps) {
  const [filterMode, setFilterMode] = useState<DictationFilterMode>('mixed');
  const [onlyWeakWords, setOnlyWeakWords] = useState(false);
  const [dialect, setDialect] = useState<EnglishDialect>('us');
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(0);

  const [typedText, setTypedText] = useState('');
  const [showArabicMeaning, setShowArabicMeaning] = useState(true);
  const [showWordCountHint, setShowWordCountHint] = useState(false);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [graduatedStepRate, setGraduatedStepRate] = useState<number | null>(null);

  const [wordEval, setWordEval] = useState<DictationEvaluationResult | null>(null);
  const [sentenceEval, setSentenceEval] = useState<SentenceDictationResult | null>(null);
  const [sessionScore, setSessionScore] = useState(0);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());

  const weakCount = useMemo(() => words.filter((w) => w.needsRepetition).length, [words]);

  const wordsStructureKey = useMemo(
    () => words.map((w) => w.id).join(','),
    [words]
  );

  const practiceItems = useMemo<PracticePromptItem[]>(() => {
    void wordsStructureKey;
    const sourcePool = onlyWeakWords ? words.filter((w) => w.needsRepetition) : words;
    const generated: PracticePromptItem[] = [];

    for (const w of sourcePool) {
      if (filterMode === 'word' || filterMode === 'mixed') {
        generated.push({
          key: `word-${w.id}`,
          wordId: w.id,
          kind: 'word',
          englishText: w.word.trim(),
          arabicMeaning: w.arabicMeaning.trim(),
          levelLabel: w.level === 'beginner' ? 'مبتدئ' : w.level === 'advanced' ? 'متقدم' : 'متوسط',
          needsRepetition: w.needsRepetition,
        });
      }
      if ((filterMode === 'sentence' || filterMode === 'mixed') && w.exampleEn?.trim()) {
        generated.push({
          key: `sent-${w.id}`,
          wordId: w.id,
          kind: 'sentence',
          englishText: w.exampleEn.trim(),
          arabicMeaning: (w.exampleAr || w.arabicMeaning).trim(),
          hintWord: w.word.trim(),
          levelLabel: w.level === 'beginner' ? 'مبتدئ' : w.level === 'advanced' ? 'متقدم' : 'متوسط',
          needsRepetition: w.needsRepetition,
        });
      }
    }

    if (
      generated.length === 0 ||
      (filterMode === 'sentence' && generated.length < 3 && !onlyWeakWords)
    ) {
      BUILTIN_SENTENCE_DRILLS.forEach((drill, idx) => {
        if (filterMode === 'word') return;
        generated.push({
          key: `builtin-sent-${idx}`,
          kind: 'sentence',
          englishText: drill.englishText,
          arabicMeaning: drill.arabicMeaning,
          levelLabel: drill.levelLabel,
        });
      });
    }

    if (shuffleSeed > 0) {
      return [...generated].sort(() => Math.random() - 0.5);
    }
    return generated;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wordsStructureKey, filterMode, onlyWeakWords, shuffleSeed]);

  useEffect(() => {
    setCurrentIndex(0);
    setTypedText('');
    setWordEval(null);
    setSentenceEval(null);
    setShowWordCountHint(false);
  }, [filterMode, onlyWeakWords, shuffleSeed]);

  useEffect(() => {
    return () => stopCurrentSpeech();
  }, []);

  const currentItem = practiceItems[currentIndex];

  const expectedWordsCount = useMemo(() => {
    if (!currentItem) return 0;
    return currentItem.englishText.trim().split(/\s+/).filter(Boolean).length;
  }, [currentItem]);

  const playCurrentAudio = useCallback(
    (overrideRate?: number) => {
      if (!currentItem) return;
      void speakEnglish({
        text: currentItem.englishText,
        voice: selectedVoice,
        dialect,
        rate: overrideRate ?? speechRate,
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    },
    [currentItem, selectedVoice, dialect, speechRate]
  );

  const playGraduatedAudio = useCallback(() => {
    if (!currentItem) return;
    void speakEnglishGraduated({
      text: currentItem.englishText,
      voice: selectedVoice,
      dialect,
      onStepChange: (r) => setGraduatedStepRate(r),
      onStart: () => setIsSpeaking(true),
      onEnd: () => {
        setIsSpeaking(false);
        setGraduatedStepRate(null);
      },
      onError: () => {
        setIsSpeaking(false);
        setGraduatedStepRate(null);
      },
    });
  }, [currentItem, selectedVoice, dialect]);

  function handleCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!currentItem || !typedText.trim()) return;

    const isMultiWord = currentItem.kind === 'sentence' || expectedWordsCount > 1;
    let passed = false;

    if (isMultiWord) {
      const sRes = evaluateSentenceWordDictation(currentItem.englishText, typedText);
      setSentenceEval(sRes);
      setWordEval(null);
      passed = sRes.isCorrect;
    } else {
      const wRes = evaluateDictationSpelling(currentItem.englishText, typedText);
      setWordEval(wRes);
      setSentenceEval(null);
      passed = wRes.isCorrect;
    }

    const firstAttemptForItem = !checkedKeys.has(currentItem.key);
    if (firstAttemptForItem) {
      setCheckedKeys((prev) => new Set(prev).add(currentItem.key));
      if (passed) {
        setSessionScore((s) => s + 1);
      }
    }

    if (currentItem.wordId) {
      const targetWord = words.find((w) => w.id === currentItem.wordId);
      if (passed) {
        if (firstAttemptForItem) {
          onRateWord(currentItem.wordId, 'mastered');
          onUpdateWord?.(currentItem.wordId, { needsRepetition: false });
        }
      } else {
        onRateWord(currentItem.wordId, 'repeat');
        onUpdateWord?.(currentItem.wordId, {
          status: 'learning',
          needsRepetition: true,
          dictationMistakes: (targetWord?.dictationMistakes ?? 0) + 1,
        });
      }
    }
  }

  function goToIndex(nextIdx: number) {
    stopCurrentSpeech();
    setCurrentIndex(nextIdx);
    setTypedText('');
    setWordEval(null);
    setSentenceEval(null);
    setShowWordCountHint(false);
  }

  if (practiceItems.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-10 text-center space-y-4">
        <Keyboard className="mx-auto h-10 w-10 text-blue-600 dark:text-sky-400" />
        <h2 className="text-xl font-extrabold text-black dark:text-white">
          تمرين الاستماع وكتابة الكلمات والجمل
        </h2>
        <p className="text-sm font-semibold text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
          {onlyWeakWords
            ? 'لا توجد كلمات في قائمة «تحتاج تكراراً» حالياً. أحسنت! يمكنك إيقاف الفلتر للتدرب على كل الكلمات والجمل.'
            : 'أضف كلمات جديدة من تبويب الاستخراج أو القاموس للتدرب على سماعها وكتابتها.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {onlyWeakWords && (
            <button
              type="button"
              onClick={() => setOnlyWeakWords(false)}
              className="min-h-[44px] rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 cursor-pointer"
            >
              عرض كل الكلمات والجمل
            </button>
          )}
          <button
            type="button"
            onClick={onGoToExtract}
            className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 py-2.5 text-sm font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            استخراج كلمات جديدة
          </button>
        </div>
      </div>
    );
  }

  const hasResult = Boolean(wordEval || sentenceEval);
  const resultPassed = sentenceEval ? sentenceEval.isCorrect : Boolean(wordEval?.isCorrect);
  const accuracy = sentenceEval
    ? sentenceEval.accuracyPercent
    : (wordEval?.accuracyPercent ?? 0);

  return (
    <div className="mx-auto max-w-[840px] space-y-5">
      {/* Header & Filters */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white">
              الاستماع وكتابة الكلمات والجمل
            </h2>
            <p className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3 py-2 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
              استمع إلى الكلمة أو الجملة الإنجليزية مع ظهور معناها بالعربي بالأزرق، ثم اكتب كلماتها بدقة وتحقق فوراً.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start shrink-0">
            <button
              type="button"
              onClick={() => {
                setShuffleSeed((s) => s + 1);
                setSessionScore(0);
                setCheckedKeys(new Set());
              }}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Shuffle className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              <span>خلط عشوائي</span>
            </button>
          </div>
        </div>

        {/* Mode + Scope + Dialect Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 dark:border-slate-800 pt-3.5">
          <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            {(
              [
                {
                  id: 'mixed',
                  label: 'كلمات وجمل',
                  activeCls: 'bg-blue-600 text-white shadow-xs',
                },
                {
                  id: 'word',
                  label: 'كلمات فقط',
                  activeCls: 'bg-violet-600 text-white shadow-xs',
                },
                {
                  id: 'sentence',
                  label: 'جمل كاملة فقط',
                  activeCls: 'bg-emerald-600 text-white shadow-xs',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                  filterMode === opt.id
                    ? opt.activeCls
                    : 'text-slate-700 dark:text-slate-200 hover:text-black dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {weakCount > 0 && (
              <button
                type="button"
                onClick={() => setOnlyWeakWords((v) => !v)}
                aria-pressed={onlyWeakWords}
                className={`min-h-[42px] rounded-xl border px-3.5 py-1.5 text-xs font-extrabold cursor-pointer transition-colors ${
                  onlyWeakWords
                    ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                تحتاج تكراراً ({weakCount})
              </button>
            )}

            <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1 text-xs">
              <button
                type="button"
                onClick={() => setDialect('us')}
                className={`min-h-[38px] rounded-lg px-3 py-1 font-extrabold cursor-pointer ${
                  dialect === 'us'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                أمريكي US
              </button>
              <button
                type="button"
                onClick={() => setDialect('uk')}
                className={`min-h-[38px] rounded-lg px-3 py-1 font-extrabold cursor-pointer ${
                  dialect === 'uk'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                بريطاني UK
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Active Dictation Card */}
      {currentItem && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8 space-y-6">
          {/* Progress & Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-extrabold text-black dark:text-white">
                التمرين {currentIndex + 1} من {practiceItems.length}
              </span>
              <span className="rounded-md bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 text-[11px] font-extrabold text-blue-800 dark:text-sky-300">
                {currentItem.kind === 'sentence' ? 'جملة كاملة' : 'كلمة مفردة'}
              </span>
              {currentItem.levelLabel && (
                <span className="rounded-md bg-violet-50 dark:bg-violet-950/50 px-2 py-0.5 text-[11px] font-bold text-violet-800 dark:text-violet-300">
                  {currentItem.levelLabel}
                </span>
              )}
              {currentItem.needsRepetition && (
                <span className="rounded-md bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                  تحتاج تكراراً
                </span>
              )}
            </div>

            <span className="font-extrabold text-emerald-700 dark:text-emerald-300">
              المتقنة في الجلسة: {sessionScore}
            </span>
          </div>

          {/* Prominent Arabic Meaning Display (Semantic Blue) */}
          <div className="rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-extrabold text-blue-800 dark:text-sky-300">
                {currentItem.kind === 'sentence' ? 'معنى الجملة بالعربي:' : 'معنى الكلمة بالعربي:'}
              </span>
              <button
                type="button"
                onClick={() => setShowArabicMeaning((v) => !v)}
                className="min-h-[38px] rounded-lg px-2.5 text-xs font-extrabold text-blue-700 dark:text-sky-300 hover:bg-blue-100/70 dark:hover:bg-sky-900/40 cursor-pointer"
              >
                {showArabicMeaning ? 'إخفاء المعنى للتحدي' : 'إظهار المعنى بالعربي'}
              </button>
            </div>

            {showArabicMeaning ? (
              <p className="text-lg sm:text-xl font-extrabold text-blue-900 dark:text-sky-200 leading-relaxed">
                {currentItem.arabicMeaning}
              </p>
            ) : (
              <p className="text-xs font-semibold text-violet-800 dark:text-violet-300">
                المعنى مخفي حالياً — استمع واكتب الكلمات ثم اضغط «إظهار المعنى بالعربي» إذا أردت مساعدة.
              </p>
            )}
          </div>

          {/* Audio Player & Speed Controls */}
          <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4">
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => playCurrentAudio()}
                className={`min-h-[44px] inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white transition-colors cursor-pointer ${
                  isSpeaking && graduatedStepRate === null
                    ? 'bg-blue-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                <Volume2 className="h-4 w-4" />
                <span>
                  {isSpeaking && graduatedStepRate === null
                    ? 'جارٍ التشغيل...'
                    : currentItem.kind === 'sentence'
                      ? 'استماع للجملة الإنجليزية'
                      : 'استماع للكلمة الإنجليزية'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => playCurrentAudio(0.72)}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Gauge className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                <span>نطق بطيء</span>
              </button>

              <button
                type="button"
                onClick={() => setShowWordCountHint((v) => !v)}
                className={`min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                  showWordCountHint
                    ? 'border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-950/40 text-violet-900 dark:text-violet-200'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <HelpCircle className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                <span>
                  {showWordCountHint
                    ? `عدد الكلمات: ${expectedWordsCount} · أول حرف: "${currentItem.englishText[0]}"`
                    : 'تلميح سريع'}
                </span>
              </button>
            </div>

            <SpeechSpeedControls
              compact
              rate={speechRate}
              onChangeRate={(r) => {
                setSpeechRate(r);
                playCurrentAudio(r);
              }}
              onPlayGraduated={playGraduatedAudio}
              isGraduatedPlaying={isSpeaking && graduatedStepRate !== null}
              graduatedStepRate={graduatedStepRate}
            />
          </div>

          {/* Typing Form */}
          <form onSubmit={handleCheck} className="space-y-3">
            <label
              htmlFor="dictation-sentence-input"
              className="block text-xs sm:text-sm font-extrabold text-black dark:text-white"
            >
              {currentItem.kind === 'sentence'
                ? 'اكتب كلمات الجملة الإنجليزية التي سمعتها بالترتيب:'
                : 'اكتب الكلمة الإنجليزية التي سمعتها:'}
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="dictation-sentence-input"
                type="text"
                dir="ltr"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder={
                  currentItem.kind === 'sentence'
                    ? 'Type all the words you heard in English...'
                    : 'Type the English word you heard...'
                }
                className="min-h-[48px] flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3 font-en text-base font-bold text-black dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!typedText.trim()}
                className="min-h-[48px] rounded-xl bg-slate-900 dark:bg-blue-600 px-6 py-3 text-sm font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
              >
                فحص الكتابة
              </button>
            </div>
          </form>

          {/* Word-by-Word / Letter-by-Letter Evaluation Result */}
          {hasResult && (
            <div
              className={`rounded-xl border p-4 space-y-3 ${
                resultPassed
                  ? 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/35'
                  : 'border-rose-300 dark:border-rose-800/70 bg-rose-50/80 dark:bg-rose-950/35'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                <div className="flex items-center gap-2 font-bold">
                  {resultPassed ? (
                    <>
                      <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-800 dark:text-emerald-300">
                        أحسنت! كتبت الكلمات بشكل صحيح 100%
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400" />
                      <span className="text-rose-800 dark:text-rose-300">
                        نسبة الدقة: {accuracy}% — راجع الكلمات المظللة وأعد المحاولة
                      </span>
                    </>
                  )}
                </div>

                {!resultPassed && (
                  <button
                    type="button"
                    onClick={() => {
                      setTypedText('');
                      setWordEval(null);
                      setSentenceEval(null);
                      playCurrentAudio();
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>إعادة المحاولة</span>
                  </button>
                )}
              </div>

              {sentenceEval && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 space-y-2">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    مقارنة كلمات الجملة (الأخضر صحيح · الأصفر كلمة ناقصة · الأحمر خطأ إملائي مع التصحيح):
                  </p>
                  <div dir="ltr" className="flex flex-wrap items-center gap-2 font-en text-base font-bold">
                    {sentenceEval.wordSegments.map((seg, idx) => {
                      if (seg.kind === 'correct') {
                        return (
                          <span
                            key={idx}
                            className="rounded-md bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 text-emerald-700 dark:text-emerald-300"
                          >
                            {seg.expectedWord}
                          </span>
                        );
                      }
                      if (seg.kind === 'missing') {
                        return (
                          <span
                            key={idx}
                            title="كلمة ناقصة"
                            className="rounded-md border border-dashed border-amber-500 bg-amber-100/80 dark:bg-amber-900/50 px-2 py-0.5 text-amber-900 dark:text-amber-200"
                          >
                            {seg.expectedWord}
                          </span>
                        );
                      }
                      if (seg.kind === 'wrong') {
                        return (
                          <span
                            key={idx}
                            title={`كتبت "${seg.typedWord}" والصحيح "${seg.expectedWord}"`}
                            className="inline-flex items-baseline gap-1.5 rounded-md bg-rose-100 dark:bg-rose-900/60 px-2 py-0.5 text-rose-800 dark:text-rose-200"
                          >
                            <span className="line-through opacity-65 text-xs">{seg.typedWord}</span>
                            <span>{seg.expectedWord}</span>
                          </span>
                        );
                      }
                      return (
                        <span
                          key={idx}
                          title="كلمة زائدة"
                          className="rounded-md bg-rose-200/70 dark:bg-rose-950 px-2 py-0.5 text-rose-700 dark:text-rose-400 line-through"
                        >
                          {seg.typedWord}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {wordEval && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 space-y-2">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    مقارنة الحروف (الأخضر صحيح · الأصفر حرف ناقص · الأحمر خطأ):
                  </p>
                  <div dir="ltr" className="font-en text-lg font-bold tracking-wide flex flex-wrap gap-0.5">
                    {wordEval.segments.map((seg, idx) => {
                      if (seg.kind === 'correct') {
                        return (
                          <span key={idx} className="rounded px-0.5 text-emerald-700 dark:text-emerald-400">
                            {seg.expectedChar === ' ' ? '\u00A0' : seg.expectedChar}
                          </span>
                        );
                      }
                      if (seg.kind === 'missing') {
                        return (
                          <span
                            key={idx}
                            className="rounded border-b-2 border-amber-500 bg-amber-100/85 dark:bg-amber-900/60 px-1 text-amber-900 dark:text-amber-200"
                          >
                            {seg.expectedChar === ' ' ? '␣' : seg.expectedChar}
                          </span>
                        );
                      }
                      if (seg.kind === 'wrong') {
                        return (
                          <span
                            key={idx}
                            className="inline-flex items-baseline gap-0.5 rounded bg-rose-100 dark:bg-rose-900/60 px-1 text-rose-800 dark:text-rose-200"
                          >
                            <span className="line-through opacity-65 text-xs">{seg.typedChar}</span>
                            <span>{seg.expectedChar}</span>
                          </span>
                        );
                      }
                      return (
                        <span
                          key={idx}
                          className="rounded bg-rose-200/70 dark:bg-rose-950 px-1 text-rose-700 dark:text-rose-400 line-through"
                        >
                          {seg.typedChar}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Previous / Next Navigation */}
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => goToIndex(Math.max(0, currentIndex - 1))}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <ArrowRight className="h-4 w-4" />
              <span>السابق</span>
            </button>

            <button
              type="button"
              onClick={() =>
                goToIndex(currentIndex + 1 >= practiceItems.length ? 0 : currentIndex + 1)
              }
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-blue-700 cursor-pointer"
            >
              <span>{currentIndex + 1 >= practiceItems.length ? 'البدء من الأول' : 'التالي'}</span>
              <ArrowLeft className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
