import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  RotateCcw,
  Shuffle,
  SquarePen,
  Trophy,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  CURATED_FILL_BLANK_QUESTIONS,
  FILL_BLANK_CATEGORY_LABELS,
  FillBlankCategory,
  FillBlankQuestionItem,
} from '../data/fillBlankQuestions';
import {
  EnglishDialect,
  LEVEL_ARABIC_LABELS,
  POS_ARABIC_LABELS,
  VocabWord,
  VoiceName,
} from '../types/vocab';
import { speakEnglish, stopCurrentSpeech } from '../utils/audioPlayer';

interface FillBlankExerciseProps {
  words: VocabWord[];
  selectedVoice: VoiceName;
  onRateWord: (id: string, outcome: 'repeat' | 'review' | 'mastered') => void;
}

type FilterCategory = 'all' | FillBlankCategory | 'personal';

function shuffleArray<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function startsWithPunctuation(text: string): boolean {
  return /^[.,!?;:’'")\]]/.test(text.trimStart());
}

function getOptionMeaningAr(question: FillBlankQuestionItem, option: string): string {
  if (question.optionMeaningsAr[option]) {
    return question.optionMeaningsAr[option];
  }
  const lower = option.trim().toLowerCase();
  const matchedEntry = Object.entries(question.optionMeaningsAr).find(
    ([k]) => k.trim().toLowerCase() === lower
  );
  return matchedEntry?.[1] ?? '';
}

function buildPersonalQuestions(words: VocabWord[]): FillBlankQuestionItem[] {
  if (words.length === 0) return [];

  const fallbackPoolByPos: Record<FillBlankCategory, Array<{ word: string; ar: string }>> = {
    verb: [
      { word: 'improve', ar: 'يحسّن' },
      { word: 'postpone', ar: 'يؤجل' },
      { word: 'collaborate', ar: 'يتعاون' },
      { word: 'evaluate', ar: 'يُقيّم' },
    ],
    noun: [
      { word: 'opportunity', ar: 'فرصة' },
      { word: 'strategy', ar: 'استراتيجية' },
      { word: 'evidence', ar: 'دليل' },
      { word: 'deadline', ar: 'موعد نهائي' },
    ],
    adjective: [
      { word: 'essential', ar: 'أساسي' },
      { word: 'reliable', ar: 'موثوق' },
      { word: 'accurate', ar: 'دقيق' },
      { word: 'resilient', ar: 'مرن وصامد' },
    ],
    adverb_prep: [
      { word: 'gradually', ar: 'تدريجياً' },
      { word: 'frequently', ar: 'بشكل متكرر' },
      { word: 'precisely', ar: 'بدقة' },
      { word: 'meanwhile', ar: 'في هذه الأثناء' },
    ],
  };

  const results: FillBlankQuestionItem[] = [];

  for (const w of words) {
    const target = w.word.trim();
    const exEn = (w.exampleEn || '').trim();
    if (!target || target.includes(' ') || !exEn || exEn.length < 15) continue;

    const exactRegex = new RegExp(`\\b(${escapeRegExp(target)})\\b`, 'i');
    const inflectedRegex = new RegExp(
      `\\b(${escapeRegExp(target)}(?:s|es|ed|d|ing|er|est|ly)?)\\b`,
      'i'
    );
    const match = exEn.match(exactRegex) || exEn.match(inflectedRegex);
    if (!match || match.index === undefined) continue;

    const matchedText = match[1];
    const before = exEn.slice(0, match.index).trimEnd();
    const after = exEn.slice(match.index + matchedText.length).trimStart();

    const mappedCategory: FillBlankCategory =
      w.partOfSpeech === 'verb'
        ? 'verb'
        : w.partOfSpeech === 'noun'
          ? 'noun'
          : w.partOfSpeech === 'adjective'
            ? 'adjective'
            : 'adverb_prep';

    const samePosWords = words.filter(
      (other) =>
        other.id !== w.id &&
        other.word.trim().toLowerCase() !== target.toLowerCase() &&
        !other.word.includes(' ') &&
        other.partOfSpeech === w.partOfSpeech
    );

    const anyOtherWords = words.filter(
      (other) =>
        other.id !== w.id &&
        other.word.trim().toLowerCase() !== target.toLowerCase() &&
        !other.word.includes(' ')
    );

    const distractorCandidates: Array<{ word: string; ar: string }> = [
      ...samePosWords.map((x) => ({ word: x.word.trim(), ar: x.arabicMeaning })),
      ...anyOtherWords.map((x) => ({ word: x.word.trim(), ar: x.arabicMeaning })),
      ...fallbackPoolByPos[mappedCategory],
    ];

    const pickedDistractors: Array<{ word: string; ar: string }> = [];
    const seen = new Set<string>([target.toLowerCase(), matchedText.toLowerCase()]);
    for (const cand of distractorCandidates) {
      const lower = cand.word.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        pickedDistractors.push(cand);
        if (pickedDistractors.length === 2) break;
      }
    }

    if (pickedDistractors.length < 2) continue;

    const shuffledOptions = shuffleArray([
      matchedText,
      pickedDistractors[0].word,
      pickedDistractors[1].word,
    ]) as [string, string, string];

    const meanings: Record<string, string> = {
      [matchedText]: w.arabicMeaning,
      [pickedDistractors[0].word]: pickedDistractors[0].ar,
      [pickedDistractors[1].word]: pickedDistractors[1].ar,
    };

    results.push({
      id: `fb-personal-${w.id}`,
      category: mappedCategory,
      categoryLabelAr: POS_ARABIC_LABELS[w.partOfSpeech] || 'كلمة',
      level: w.level,
      sentenceBefore: before,
      sentenceAfter: after,
      sentenceAr: w.exampleAr || w.arabicMeaning,
      correctWord: matchedText,
      options: shuffledOptions,
      optionMeaningsAr: meanings,
      explanationAr: `الكلمة الصحيحة هي «${matchedText}» (${POS_ARABIC_LABELS[w.partOfSpeech] || 'مفردة'}) وتعني: ${w.arabicMeaning}.`,
      sourceWordId: w.id,
    });
  }

  return results;
}

function buildRoundQuestions(
  filter: FilterCategory,
  personalPool: FillBlankQuestionItem[]
): FillBlankQuestionItem[] {
  let pool: FillBlankQuestionItem[] = [];
  if (filter === 'personal') {
    pool = personalPool;
  } else if (filter === 'all') {
    pool = [...CURATED_FILL_BLANK_QUESTIONS, ...personalPool.slice(0, 6)];
  } else {
    pool = [
      ...CURATED_FILL_BLANK_QUESTIONS.filter((q) => q.category === filter),
      ...personalPool.filter((q) => q.category === filter),
    ];
  }

  if (pool.length === 0) {
    pool = CURATED_FILL_BLANK_QUESTIONS;
  }

  return shuffleArray(pool)
    .slice(0, 10)
    .map((q) => ({
      ...q,
      options: shuffleArray(q.options) as [string, string, string],
    }));
}

export function FillBlankExercise({
  words,
  selectedVoice,
  onRateWord,
}: FillBlankExerciseProps) {
  const [categoryFilter, setCategoryFilter] = useState<FilterCategory>('all');
  const [dialect, setDialect] = useState<EnglishDialect>('us');

  const personalQuestions = useMemo(() => buildPersonalQuestions(words), [words]);
  const personalQuestionsRef = useRef<FillBlankQuestionItem[]>(personalQuestions);
  useEffect(() => {
    personalQuestionsRef.current = personalQuestions;
  }, [personalQuestions]);

  // Freeze each round's questions in state so calling onRateWord mid-round NEVER reshuffles!
  const [roundQuestions, setRoundQuestions] = useState<FillBlankQuestionItem[]>(() =>
    buildRoundQuestions('all', buildPersonalQuestions(words))
  );

  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [results, setResults] = useState<
    Array<{ question: FillBlankQuestionItem; chosen: string; isCorrect: boolean }>
  >([]);
  const [isRoundFinished, setIsRoundFinished] = useState<boolean>(false);

  useEffect(() => {
    return () => {
      stopCurrentSpeech();
    };
  }, []);

  const startFreshRound = useCallback(
    (nextFilter?: FilterCategory) => {
      stopCurrentSpeech();
      const targetFilter = nextFilter ?? categoryFilter;
      if (nextFilter) setCategoryFilter(nextFilter);
      setRoundQuestions(buildRoundQuestions(targetFilter, personalQuestionsRef.current));
      setCurrentIndex(0);
      setSelectedOption(null);
      setResults([]);
      setIsRoundFinished(false);
    },
    [categoryFilter]
  );

  const advanceToNext = useCallback(() => {
    stopCurrentSpeech();
    setSelectedOption(null);
    if (currentIndex + 1 >= roundQuestions.length) {
      setIsRoundFinished(true);
    } else {
      setCurrentIndex((prev) => prev + 1);
    }
  }, [currentIndex, roundQuestions.length]);

  const currentQuestion = roundQuestions[currentIndex] || null;

  const handleSelectAnswer = (option: string) => {
    if (!currentQuestion || selectedOption !== null) return;
    const isCorrect = option.trim().toLowerCase() === currentQuestion.correctWord.trim().toLowerCase();

    setSelectedOption(option);
    setResults((prev) => [...prev, { question: currentQuestion, chosen: option, isCorrect }]);

    if (currentQuestion.sourceWordId) {
      onRateWord(currentQuestion.sourceWordId, isCorrect ? 'review' : 'repeat');
    }

    const fullSentence = [
      currentQuestion.sentenceBefore,
      currentQuestion.correctWord,
      currentQuestion.sentenceAfter,
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+([.,!?;:’')\]"])/g, '$1');

    if (isCorrect) {
      void speakEnglish({
        text: fullSentence,
        voice: selectedVoice,
        dialect,
        rate: 0.95,
      });
    }
  };

  const handleSpeakPrompt = () => {
    if (!currentQuestion) return;
    const textToRead = selectedOption
      ? [currentQuestion.sentenceBefore, currentQuestion.correctWord, currentQuestion.sentenceAfter]
          .filter(Boolean)
          .join(' ')
          .replace(/\s+([.,!?;:])/g, '$1')
      : [currentQuestion.sentenceBefore, 'blank', currentQuestion.sentenceAfter]
          .filter(Boolean)
          .join(' ')
          .replace(/\s+([.,!?;:])/g, '$1');

    void speakEnglish({
      text: textToRead,
      voice: selectedVoice,
      dialect,
      rate: 0.92,
    });
  };

  const correctCount = results.filter((r) => r.isCorrect).length;
  const wrongCount = results.length - correctCount;
  const progressPct =
    roundQuestions.length > 0
      ? Math.round(((currentIndex + (selectedOption ? 1 : 0)) / roundQuestions.length) * 100)
      : 0;

  return (
    <div className="space-y-5">
      {/* Header + Category Filter Controls */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          <div className="space-y-2">
            <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white flex items-center gap-2">
              <SquarePen className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>املا الفراغ — أفعال وأسماء وصفات وظروف متنوعة</span>
            </h2>
            <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
              <span className="font-extrabold text-violet-800 dark:text-violet-300">طريقة التمرين: </span>
              اقرأ الجملة الإنجليزية ومعناها، اختر الكلمة المناسبة للفراغ من الخيارات الثلاثة بالأسفل، ثم اضغط زر «السؤال التالي» بالأسفل للانتقال.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs font-extrabold">
              <button
                type="button"
                onClick={() => setDialect('us')}
                className={`min-h-[38px] rounded-lg px-2.5 py-1 cursor-pointer transition-colors ${
                  dialect === 'us'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                US أمريكي
              </button>
              <button
                type="button"
                onClick={() => setDialect('uk')}
                className={`min-h-[38px] rounded-lg px-2.5 py-1 cursor-pointer transition-colors ${
                  dialect === 'uk'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                UK بريطاني
              </button>
            </div>

            <button
              type="button"
              onClick={() => startFreshRound()}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/40 px-3.5 py-1.5 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-100 cursor-pointer"
            >
              <Shuffle className="h-3.5 w-3.5" />
              <span>أسئلة جديدة</span>
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1.5">
          {(
            ['all', 'verb', 'noun', 'adjective', 'adverb_prep', 'personal'] as FilterCategory[]
          ).map((cat) => {
            if (cat === 'personal' && personalQuestions.length === 0) return null;
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => startFreshRound(cat)}
                className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer truncate ${
                  active
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:text-black dark:hover:text-white'
                }`}
              >
                {FILL_BLANK_CATEGORY_LABELS[cat]}
                {cat === 'personal' ? ` (${personalQuestions.length})` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Active Exercise Stage OR Summary Stage */}
      {isRoundFinished ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xl font-extrabold text-black dark:text-white">
                <Trophy className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                <span className="tabular-nums">
                  أكملت جولة املا الفراغ: {correctCount} من {results.length} (
                  {results.length > 0 ? Math.round((correctCount / results.length) * 100) : 0}%)
                </span>
              </div>
              <p className="text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300">
                {wrongCount === 0
                  ? 'نتيجة مثالية! إتقان رائع للأفعال والأسماء والصفات في السياق.'
                  : `لديك ${correctCount} إجابات صحيحة و ${wrongCount} أخطاء — راجعها بالأسفل ثم ابدأ جولة جديدة.`}
              </p>
            </div>

            <button
              type="button"
              onClick={() => startFreshRound()}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-sm font-extrabold text-white shadow-xs cursor-pointer shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              <span>جولة جديدة بأسئلة متنوعة</span>
            </button>
          </div>

          {/* Review All Answered Questions */}
          <div className="space-y-3">
            <h3 className="text-sm sm:text-base font-extrabold text-black dark:text-white">
              مراجعة إجابات الجولة:
            </h3>
            {results.map((item, idx) => (
              <div
                key={`${item.question.id}-${idx}`}
                className={`rounded-xl border p-4 space-y-2 ${
                  item.isCorrect
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/45 dark:bg-emerald-950/20'
                    : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/45 dark:bg-rose-950/25'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p
                    dir="ltr"
                    className="font-en text-left text-sm sm:text-base font-extrabold text-black dark:text-white"
                  >
                    {idx + 1}. {item.question.sentenceBefore ? `${item.question.sentenceBefore} ` : ''}
                    <span className="text-emerald-700 dark:text-emerald-300 underline decoration-2 underline-offset-4">
                      {item.question.correctWord}
                    </span>
                    {item.question.sentenceAfter
                      ? `${startsWithPunctuation(item.question.sentenceAfter) ? '' : ' '}${item.question.sentenceAfter}`
                      : ''}
                  </p>
                  {item.isCorrect ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                </div>

                {!item.isCorrect && (
                  <p className="text-xs font-extrabold text-rose-700 dark:text-rose-400">
                    إجابتك كانت: «{item.chosen}» · الصحيح: «{item.question.correctWord}»
                  </p>
                )}

                <p className="text-xs sm:text-sm font-bold text-blue-800 dark:text-sky-300">
                  {item.question.sentenceAr}
                </p>
                <p className="text-xs font-bold text-violet-900 dark:text-violet-200">
                  <span className="font-extrabold text-violet-800 dark:text-violet-300">الشرح: </span>
                  {item.question.explanationAr}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : currentQuestion ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-5 shadow-xs">
          {/* Progress Header */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-extrabold">
              <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-300">
                <span className="text-black dark:text-white tabular-nums">
                  السؤال {currentIndex + 1} من {roundQuestions.length}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-violet-800 dark:text-violet-300">
                  التصنيف: {currentQuestion.categoryLabelAr}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-blue-800 dark:text-sky-300">
                  {LEVEL_ARABIC_LABELS[currentQuestion.level]}
                </span>
              </div>

              <div className="flex items-center gap-3 tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-300">
                  صحيح: {correctCount}
                </span>
                {wrongCount > 0 && (
                  <span className="text-rose-700 dark:text-rose-400">
                    أخطاء: {wrongCount}
                  </span>
                )}
              </div>
            </div>

            <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* English Sentence with Clear Interactive Blank */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-950/55 p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-600 dark:text-slate-400">
                أكمل الجملة بالكلمة المناسبة:
              </span>
              <button
                type="button"
                onClick={handleSpeakPrompt}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/40 px-3 py-1.5 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-100 cursor-pointer"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>استماع للجملة</span>
              </button>
            </div>

            <p
              dir="ltr"
              className="font-en text-left text-xl sm:text-2xl font-extrabold leading-[1.9] text-black dark:text-white"
            >
              {currentQuestion.sentenceBefore && <span>{currentQuestion.sentenceBefore} </span>}
              {selectedOption === null ? (
                <span className="inline-flex min-w-[115px] items-center justify-center rounded-xl border-2 border-dashed border-blue-500 dark:border-sky-400 bg-blue-50/80 dark:bg-sky-950/45 px-3 py-0.5 mx-1 font-extrabold text-blue-700 dark:text-sky-300 transition-colors">
                  ________
                </span>
              ) : selectedOption.trim().toLowerCase() ===
                currentQuestion.correctWord.trim().toLowerCase() ? (
                <span className="inline-flex min-w-[115px] items-center justify-center rounded-xl border-2 border-emerald-500 bg-emerald-100 dark:bg-emerald-950/70 px-3 py-0.5 mx-1 font-extrabold text-emerald-900 dark:text-emerald-200 transition-colors">
                  {currentQuestion.correctWord}
                </span>
              ) : (
                <span className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border-2 border-rose-400 bg-rose-50 dark:bg-rose-950/55 px-2.5 py-0.5 mx-1 font-extrabold">
                  <span className="line-through text-rose-700 dark:text-rose-300 opacity-80">
                    {selectedOption}
                  </span>
                  <span className="text-emerald-800 dark:text-emerald-300">
                    {currentQuestion.correctWord}
                  </span>
                </span>
              )}
              {currentQuestion.sentenceAfter && (
                <span>
                  {startsWithPunctuation(currentQuestion.sentenceAfter) ? '' : ' '}
                  {currentQuestion.sentenceAfter}
                </span>
              )}
            </p>

            {/* Arabic Sentence Meaning Hint in Blue */}
            <div className="rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-4 py-2.5 text-sm sm:text-base font-extrabold text-blue-900 dark:text-sky-200 leading-relaxed">
              <span className="text-blue-800 dark:text-sky-300">المعنى: </span>
              {currentQuestion.sentenceAr}
            </div>
          </div>

          {/* 3 Choices Directly Below the Question */}
          <div className="space-y-2.5">
            <p className="text-xs sm:text-sm font-extrabold text-black dark:text-white">
              اختر الإجابة الصحيحة من الخيارات الثلاثة:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {currentQuestion.options.map((opt, idx) => {
                const isAnswered = selectedOption !== null;
                const isChosen = selectedOption === opt;
                const isCorrectOpt =
                  opt.trim().toLowerCase() === currentQuestion.correctWord.trim().toLowerCase();

                let cardStyle =
                  'border-slate-200 dark:border-slate-700 border-b-4 border-b-slate-300 dark:border-b-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-sky-950/30 active:translate-y-0.5';

                if (isAnswered) {
                  if (isCorrectOpt) {
                    cardStyle =
                      'border-emerald-500 dark:border-emerald-600 border-b-4 border-b-emerald-700 bg-emerald-50 dark:bg-emerald-950/50';
                  } else if (isChosen) {
                    cardStyle =
                      'border-rose-400 dark:border-rose-700 border-b-4 border-b-rose-700 bg-rose-50 dark:bg-rose-950/50';
                  } else {
                    cardStyle =
                      'border-slate-200/70 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 opacity-70';
                  }
                }

                const meaningAr = getOptionMeaningAr(currentQuestion, opt);

                return (
                  <button
                    key={`${currentQuestion.id}-opt-${idx}`}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => handleSelectAnswer(opt)}
                    className={`min-h-[60px] rounded-2xl border px-4 py-3 transition-all flex items-center justify-between gap-2.5 ${
                      isAnswered ? 'cursor-default' : 'cursor-pointer'
                    } ${cardStyle}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                        {idx + 1}
                      </span>
                      <div className="text-left min-w-0" dir="ltr">
                        <div className="font-en text-base sm:text-lg font-extrabold text-black dark:text-white truncate">
                          {opt}
                        </div>
                        {isAnswered && meaningAr && (
                          <div
                            dir="rtl"
                            className="text-right text-xs font-bold text-blue-800 dark:text-sky-300"
                          >
                            {meaningAr}
                          </div>
                        )}
                      </div>
                    </div>

                    {isAnswered && isCorrectOpt && (
                      <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                    {isAnswered && isChosen && !isCorrectOpt && (
                      <XCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Feedback + Violet Explanation + Manual Next Question Button at Bottom */}
          {selectedOption !== null && (
            <div className="space-y-3 pt-1">
              <div
                className={`rounded-xl border px-4 py-2.5 text-xs sm:text-sm font-extrabold flex items-center gap-2 ${
                  selectedOption.toLowerCase() === currentQuestion.correctWord.toLowerCase()
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                    : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                }`}
              >
                {selectedOption.toLowerCase() === currentQuestion.correctWord.toLowerCase() ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>إجابة صحيحة! أحسنت.</span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-4 w-4 shrink-0" />
                    <span>
                      إجابة غير صحيحة — الكلمة الصحيحة هي «{currentQuestion.correctWord}».
                    </span>
                  </>
                )}
              </div>

              <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-4 py-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                <span className="font-extrabold text-violet-800 dark:text-violet-300">الشرح: </span>
                {currentQuestion.explanationAr}
              </div>

              {/* Explicit Bottom Navigation Button for Next Question */}
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={advanceToNext}
                  className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 border border-emerald-400 border-b-4 border-b-emerald-800 px-6 py-3 text-sm sm:text-base font-extrabold text-white shadow-sm active:translate-y-0.5 transition-all cursor-pointer"
                >
                  <span>
                    {currentIndex + 1 >= roundQuestions.length
                      ? 'إنهاء الجولة وعرض النتيجة'
                      : 'السؤال التالي'}
                  </span>
                  <ArrowLeft className="h-4 w-4 shrink-0" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
