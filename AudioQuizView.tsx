import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Ear,
  Keyboard,
  RefreshCw,
  Volume2,
  XCircle,
} from 'lucide-react';
import { VocabWord, VoiceName } from '../types/vocab';
import {
  speakEnglish,
  speakEnglishGraduated,
  stopCurrentSpeech,
} from '../utils/audioPlayer';
import { DictationCheckerBox } from './DictationCheckerBox';
import { SpeechSpeedControls } from './SpeechSpeedControls';

interface AudioQuizViewProps {
  words: VocabWord[];
  selectedVoice: VoiceName;
  onRateWord: (id: string, outcome: 'repeat' | 'review' | 'mastered') => void;
  onUpdateWord?: (id: string, patch: Partial<VocabWord>) => void;
  onGoToExtract: () => void;
}

interface QuizQuestion {
  target: VocabWord;
  options: VocabWord[];
}

function buildQuizQuestions(pool: VocabWord[]): QuizQuestion[] {
  // Prioritize words flagged for repetition at the front, then shuffle the rest
  const flagged = pool.filter((w) => w.needsRepetition);
  const others = pool.filter((w) => !w.needsRepetition).sort(() => Math.random() - 0.5);
  const selectedTargets = [...flagged, ...others].slice(0, 10);

  return selectedTargets.map((target) => {
    const distractors = pool
      .filter((w) => w.id !== target.id)
      .sort(() => Math.random() - 0.5)
      .slice(0, 3);
    const options = [target, ...distractors].sort(() => Math.random() - 0.5);
    return { target, options };
  });
}

export function AudioQuizView({
  words,
  selectedVoice,
  onRateWord,
  onUpdateWord,
  onGoToExtract,
}: AudioQuizViewProps) {
  const [quizMode, setQuizMode] = useState<'choice' | 'dictation'>(() =>
    words.length >= 4 ? 'choice' : 'dictation'
  );
  const [listenOnly, setListenOnly] = useState(false);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [graduatedStepRate, setGraduatedStepRate] = useState<number | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>(() =>
    words.length >= 1 ? buildQuizQuestions(words) : []
  );
  const [qIndex, setQIndex] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [dictationChecked, setDictationChecked] = useState<boolean>(false);
  const [dictationPassed, setDictationPassed] = useState<boolean>(false);
  const [score, setScore] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const startNewQuiz = useCallback(
    (nextMode?: 'choice' | 'dictation') => {
      const targetMode = nextMode ?? quizMode;
      if (targetMode === 'choice' && words.length < 4) {
        setQuestions([]);
        return;
      }
      if (words.length < 1) {
        setQuestions([]);
        return;
      }
      setQuestions(buildQuizQuestions(words));
      setQIndex(0);
      setPickedId(null);
      setDictationChecked(false);
      setDictationPassed(false);
      setScore(0);
    },
    [words, quizMode]
  );

  useEffect(() => {
    return () => stopCurrentSpeech();
  }, []);

  const currentQ = questions[qIndex];
  const isFinished = questions.length > 0 && qIndex >= questions.length;

  const playTarget = useCallback(
    (wordText: string, overrideRate?: number) => {
      void speakEnglish({
        text: wordText,
        voice: selectedVoice,
        rate: overrideRate ?? speechRate,
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
        onError: () => setIsSpeaking(false),
      });
    },
    [selectedVoice, speechRate]
  );

  const playTargetGraduated = useCallback(
    (wordText: string) => {
      void speakEnglishGraduated({
        text: wordText,
        voice: selectedVoice,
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
    },
    [selectedVoice]
  );

  useEffect(() => {
    if (quizMode === 'choice' && currentQ && !isFinished) {
      const targetWord = currentQ.target.word;
      const timer = window.setTimeout(() => {
        void speakEnglish({
          text: targetWord,
          voice: selectedVoice,
          rate: speechRate,
          onStart: () => setIsSpeaking(true),
          onEnd: () => setIsSpeaking(false),
          onError: () => setIsSpeaking(false),
        });
      }, 250);
      return () => window.clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizMode, qIndex, currentQ?.target.id, isFinished]);

  function handleSelectOption(optionId: string) {
    if (pickedId !== null || !currentQ) return;
    setPickedId(optionId);
    const isCorrect = optionId === currentQ.target.id;
    if (isCorrect) {
      setScore((s) => s + 1);
      onRateWord(currentQ.target.id, 'mastered');
    } else {
      onRateWord(currentQ.target.id, 'repeat');
      onUpdateWord?.(currentQ.target.id, {
        status: 'learning',
        needsRepetition: true,
      });
    }
  }

  function handleNext() {
    stopCurrentSpeech();
    setPickedId(null);
    setDictationChecked(false);
    setDictationPassed(false);
    setQIndex((i) => i + 1);
  }

  if (words.length === 0) {
    return (
      <section className="mx-auto max-w-[800px] px-3 sm:px-4 py-12 text-center">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-10 space-y-4">
          <h1 className="text-xl font-extrabold text-black dark:text-white">اختبار السمع والإملاء السمعي</h1>
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            أضف بعض الكلمات أولاً للبدء في اختبار السمع أو الإملاء السمعي.
          </p>
          <button
            type="button"
            onClick={onGoToExtract}
            className="min-h-[44px] rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 cursor-pointer"
          >
            إضافة كلمات جديدة
          </button>
        </div>
      </section>
    );
  }

  if (quizMode === 'choice' && words.length < 4) {
    return (
      <section className="mx-auto max-w-[800px] px-3 sm:px-4 py-12 text-center">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-10 space-y-4">
          <h1 className="text-xl font-extrabold text-black dark:text-white">تحدي السمع والمعاني</h1>
          <p className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 p-3.5 text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
            يحتاج وضع الاختيار من متعدد إلى 4 كلمات على الأقل، بينما يمكنك استخدام وضع{' '}
            <strong>الإملاء السمعي</strong> الآن بأي عدد من الكلمات.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setQuizMode('dictation');
                startNewQuiz('dictation');
              }}
              className="min-h-[44px] rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 cursor-pointer"
            >
              بدء الإملاء السمعي الآن
            </button>
            <button
              type="button"
              onClick={onGoToExtract}
              className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 py-2.5 text-sm font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              إضافة كلمات جديدة
            </button>
          </div>
        </div>
      </section>
    );
  }

  const totalQ = questions.length;

  return (
    <section className="mx-auto max-w-[820px] px-2 sm:px-6 py-4 sm:py-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-5">
        <div className="space-y-2 flex-1">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-black dark:text-white">
            اختبار السمع والإملاء السمعي
          </h1>
          <p className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3 py-2 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
            {quizMode === 'dictation'
              ? 'استمع للكلمة أو المثال الإنجليزي بالسرعة المناسبة واكتب التهجئة لفحصها وحفظ الأخطاء للتكرار.'
              : 'استمع لنطق الكلمة الإنجليزية بسرعة بطيئة أو سريعة أو متدرجة واختر المعنى العربي الصحيح باللون الأزرق.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start shrink-0">
          {/* Mode Switcher: Multiple Choice vs Audio Dictation */}
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => {
                setQuizMode('choice');
                startNewQuiz('choice');
              }}
              className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                quizMode === 'choice'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-200 hover:text-black dark:hover:text-white'
              }`}
            >
              <Ear className="h-4 w-4" />
              <span>اختيار المعنى</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuizMode('dictation');
                startNewQuiz('dictation');
              }}
              className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                quizMode === 'dictation'
                  ? 'bg-violet-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-200 hover:text-black dark:hover:text-white'
              }`}
            >
              <Keyboard className="h-4 w-4" />
              <span>الإملاء السمعي</span>
            </button>
          </div>

          {quizMode === 'choice' && (
            <button
              type="button"
              onClick={() => setListenOnly((v) => !v)}
              aria-pressed={listenOnly}
              className={`min-h-[44px] flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                listenOnly
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Ear className="h-4 w-4" />
              <span>{listenOnly ? 'سمع فقط: مفعل' : 'تحدي السمع فقط'}</span>
            </button>
          )}
        </div>
      </div>

      {isFinished ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-10 text-center space-y-3">
          <h2 className="text-2xl font-extrabold text-black dark:text-white">انتهى الاختبار!</h2>
          <p className="text-base font-bold text-slate-700 dark:text-slate-200 tabular-nums">
            نتيجتك: <span className="font-extrabold text-blue-700 dark:text-sky-400">{score}</span> من{' '}
            <span className="font-extrabold text-black dark:text-white">{totalQ}</span> إجابة صحيحة
          </p>
          <p className="text-xs font-semibold text-violet-800 dark:text-violet-300">
            تم حفظ الكلمات التي أخطأت فيها تلقائياً في قائمة «تحتاج تكراراً» لمراجعتها لاحقاً.
          </p>
          <button
            type="button"
            onClick={() => startNewQuiz()}
            className="min-h-[46px] mt-3 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" />
            <span>بدء اختبار جديد</span>
          </button>
        </div>
      ) : (
        currentQ && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8 space-y-6">
            <div className="flex items-center justify-between text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-black dark:text-white">
                  السؤال {qIndex + 1} من {totalQ}
                </span>
                {currentQ.target.needsRepetition && (
                  <span className="rounded-md bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                    من قائمة تحتاج تكراراً
                  </span>
                )}
              </div>
              <span className="font-semibold text-slate-800 dark:text-slate-200">النقاط: {score}</span>
            </div>

            {quizMode === 'dictation' ? (
              <div className="space-y-4">
                <DictationCheckerBox
                  card={currentQ.target}
                  selectedVoice={selectedVoice}
                  onResult={(res) => {
                    if (!dictationChecked) {
                      setDictationChecked(true);
                      if (res.isCorrect) {
                        setDictationPassed(true);
                        setScore((s) => s + 1);
                        onRateWord(currentQ.target.id, 'mastered');
                        onUpdateWord?.(currentQ.target.id, { needsRepetition: false });
                      } else {
                        setDictationPassed(false);
                        onRateWord(currentQ.target.id, 'repeat');
                        onUpdateWord?.(currentQ.target.id, {
                          status: 'learning',
                          needsRepetition: true,
                          dictationMistakes: (currentQ.target.dictationMistakes ?? 0) + 1,
                        });
                      }
                    } else if (!res.isCorrect) {
                      onUpdateWord?.(currentQ.target.id, {
                        status: 'learning',
                        needsRepetition: true,
                      });
                    }
                  }}
                />

                {dictationChecked && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-4">
                    <div className="text-xs sm:text-sm">
                      <span
                        className={`font-bold ${
                          dictationPassed
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {dictationPassed
                          ? 'إملاء متقن! تم تحديث تقدم الكلمة.'
                          : `التهجئة الصحيحة: ${currentQ.target.word} — تمت إضافتها لقائمة تحتاج تكراراً.`}
                      </span>
                    </div>
                      <button
                        type="button"
                        onClick={handleNext}
                        className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 dark:bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors cursor-pointer shrink-0"
                      >
                        <span>{qIndex + 1 >= totalQ ? 'عرض النتيجة' : 'الكلمة التالية'}</span>
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Word & Audio Prompt */}
                <div className="flex flex-col items-center text-center py-2">
                  {!listenOnly || pickedId !== null ? (
                    <>
                      <h2
                        dir="ltr"
                        className="font-en text-3xl sm:text-4xl font-extrabold text-black dark:text-white"
                      >
                        {currentQ.target.word}
                      </h2>
                      {currentQ.target.phonetic && (
                        <p dir="ltr" className="mt-1.5 font-mono text-sm font-bold text-slate-600 dark:text-slate-300">
                          {currentQ.target.phonetic}
                        </p>
                      )}
                    </>
                  ) : (
                    <div className="py-2 rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-4">
                      <p className="text-sm font-extrabold text-violet-900 dark:text-violet-200">
                        استمع جيداً للكلمة واختر معناها الصحيح
                      </p>
                      <p className="text-xs font-semibold text-violet-700 dark:text-violet-300 mt-1">
                        سيظهر الإملاء بعد اختيار الإجابة
                      </p>
                    </div>
                  )}

                  <div className="mt-5 flex flex-col items-center gap-3">
                    <button
                      type="button"
                      onClick={() => playTarget(currentQ.target.word)}
                      className={`min-h-[46px] flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-extrabold transition-colors cursor-pointer ${
                        isSpeaking && graduatedStepRate === null
                          ? 'bg-blue-700 text-white'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                      }`}
                    >
                      <Volume2 className="h-4 w-4" />
                      <span>
                        {isSpeaking && graduatedStepRate === null
                          ? 'جارٍ النطق...'
                          : `استماع للكلمة (${speechRate}x)`}
                      </span>
                    </button>

                    <SpeechSpeedControls
                      compact
                      rate={speechRate}
                      onChangeRate={(r) => {
                        setSpeechRate(r);
                        playTarget(currentQ.target.word, r);
                      }}
                      onPlayGraduated={() => playTargetGraduated(currentQ.target.word)}
                      isGraduatedPlaying={isSpeaking && graduatedStepRate !== null}
                      graduatedStepRate={graduatedStepRate}
                    />
                  </div>
                </div>

                {/* 4 Arabic Choices (Semantic Blue for Arabic Meanings) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {currentQ.options.map((opt) => {
                    const isSelected = pickedId === opt.id;
                    const isCorrect = opt.id === currentQ.target.id;
                    const revealed = pickedId !== null;

                    let cardStyle =
                      'border-blue-200/80 dark:border-sky-800/70 bg-blue-50/60 dark:bg-sky-950/25 text-blue-900 dark:text-sky-200 hover:border-blue-500 dark:hover:border-sky-400 hover:bg-blue-100/60 dark:hover:bg-sky-950/45';
                    if (revealed) {
                      if (isCorrect) {
                        cardStyle =
                          'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-200';
                      } else if (isSelected && !isCorrect) {
                        cardStyle =
                          'border-red-400 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-300';
                      } else {
                        cardStyle =
                          'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-400 dark:text-slate-600';
                      }
                    }

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={revealed}
                        onClick={() => handleSelectOption(opt.id)}
                        className={`min-h-[54px] flex items-center justify-between gap-3 rounded-xl border p-4 text-start text-sm sm:text-base font-extrabold transition-colors cursor-pointer disabled:cursor-default ${cardStyle}`}
                      >
                        <span>{opt.arabicMeaning}</span>
                        {revealed && isCorrect && (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        )}
                        {revealed && isSelected && !isCorrect && (
                          <XCircle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Next Step Feedback + Green Example Container */}
                {pickedId !== null && (
                  <div className="mt-6 flex flex-col gap-4 border-t border-slate-100 dark:border-slate-800 pt-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-sm space-y-1">
                        {pickedId === currentQ.target.id ? (
                          <span className="font-extrabold text-emerald-800 dark:text-emerald-300">
                            إجابة صحيحة! أحسنت.
                          </span>
                        ) : (
                          <p className="font-extrabold text-red-700 dark:text-rose-400">
                            إجابة خاطئة — المعنى الصحيح:{' '}
                            <span className="text-blue-800 dark:text-sky-300 underline decoration-blue-300 dark:decoration-sky-700">
                              {currentQ.target.arabicMeaning}
                            </span>
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleNext}
                        className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 dark:bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors cursor-pointer shrink-0"
                      >
                        <span>{qIndex + 1 >= totalQ ? 'عرض النتيجة' : 'السؤال التالي'}</span>
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                    </div>

                    {currentQ.target.exampleEn && (
                      <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 space-y-1">
                        <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                          المثال التطبيقي:
                        </span>
                        <p dir="ltr" className="font-en text-sm font-bold text-black dark:text-white text-left">
                          {currentQ.target.exampleEn}
                        </p>
                        {currentQ.target.exampleAr && (
                          <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                            {currentQ.target.exampleAr}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )
      )}
    </section>
  );
}
