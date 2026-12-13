import React, { useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Briefcase,
  Check,
  CheckCircle2,
  Flame,
  Loader2,
  MessageCircle,
  Plane,
  RefreshCw,
  Utensils,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  ChallengeTopic,
  DailyChallengeData,
  DailyChallengeProgress,
  ExtractedWordCandidate,
  POS_ARABIC_LABELS,
  TOPIC_LABELS,
  VocabWord,
  VoiceName,
} from '../types/vocab';
import { speakEnglish } from '../utils/audioPlayer';
import {
  generateDailyChallengeWithLocalAi,
  hasReadyLocalAi,
  shouldPreferLocalAiFirst,
} from '../utils/localAi';

interface DailyChallengeViewProps {
  words: VocabWord[];
  existingWordsLower: Set<string>;
  selectedVoice: VoiceName;
  progress: DailyChallengeProgress;
  onCompleteToday: (dateKey: string) => void;
  onSaveNewWords: (candidates: ExtractedWordCandidate[], deckName: string) => number;
}

const TOPIC_CARDS: Array<{
  id: ChallengeTopic;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'travel', label: 'السفر والمطارات', desc: 'حجوزات، اتجاهات، وفنادق', icon: Plane },
  { id: 'work', label: 'العمل والاجتماعات', desc: 'مراسلات، مشاريع، وعروض', icon: Briefcase },
  { id: 'food', label: 'الطعام والمطاعم', desc: 'قوائم الطعام والطلبات', icon: Utensils },
  { id: 'daily', label: 'المحادثة اليومية', desc: 'تواصل وتعبير طبيعي', icon: MessageCircle },
];

export function DailyChallengeView({
  words,
  existingWordsLower,
  selectedVoice,
  progress,
  onCompleteToday,
  onSaveNewWords,
}: DailyChallengeViewProps) {
  const todayKey = new Date().toISOString().slice(0, 10);
  const completedToday = progress.completedDates.includes(todayKey);

  const [sourceMode, setSourceMode] = useState<'topic' | 'user_words'>(
    words.length >= 4 ? 'user_words' : 'topic'
  );
  const [selectedTopic, setSelectedTopic] = useState<ChallengeTopic>('travel');
  const [challenge, setChallenge] = useState<DailyChallengeData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Active task runner state
  const [taskIdx, setTaskIdx] = useState(0);
  const [pickedOption, setPickedOption] = useState<string | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [savedChallengeWords, setSavedChallengeWords] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  async function generateChallenge() {
    setErrorMsg(null);
    setIsLoading(true);
    setSavedChallengeWords(false);

    const applyChallenge = (data: DailyChallengeData) => {
      setChallenge(data);
      setTaskIdx(0);
      setPickedOption(null);
      setCorrectCount(0);
      setIsFinished(false);
    };

    const runLocalChallengeFallback = async (): Promise<DailyChallengeData | null> => {
      if (!hasReadyLocalAi()) return null;
      return generateDailyChallengeWithLocalAi({
        source: sourceMode,
        topic: selectedTopic,
        level: 'intermediate',
        dateKey: todayKey,
        userWords: words.slice(0, 12).map((w) => ({
          word: w.word,
          arabicMeaning: w.arabicMeaning,
        })),
      });
    };

    try {
      if (shouldPreferLocalAiFirst()) {
        const localData = await runLocalChallengeFallback();
        if (localData && localData.tasks?.length) {
          applyChallenge(localData);
          return;
        }
      }

      const response = await fetch('/api/daily-challenge/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: sourceMode,
          topic: selectedTopic,
          level: 'intermediate',
          dateKey: todayKey,
          userWords: words.slice(0, 12).map((w) => ({
            word: w.word,
            arabicMeaning: w.arabicMeaning,
          })),
        }),
      });

      const data = (await response.json().catch(() => ({}))) as DailyChallengeData & {
        error?: string;
      };
      if (!response.ok || !data.tasks?.length) {
        throw new Error(data.error || 'تعذر إنشاء التحدي اليومي.');
      }

      applyChallenge(data);
    } catch (err) {
      try {
        const localData = await runLocalChallengeFallback();
        if (localData && localData.tasks?.length) {
          applyChallenge(localData);
          return;
        }
      } catch {
        // Fall through to error message
      }
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تجهيز التحدي.');
    } finally {
      setIsLoading(false);
    }
  }

  const currentTask = challenge?.tasks[taskIdx];

  function handleOptionPick(opt: string) {
    if (!currentTask || pickedOption !== null) return;
    setPickedOption(opt);
    if (opt.trim().toLowerCase() === currentTask.correctAnswer.trim().toLowerCase()) {
      setCorrectCount((c) => c + 1);
    }
  }

  function handleSpeakTaskDone() {
    if (!currentTask || pickedOption !== null) return;
    setPickedOption(currentTask.correctAnswer);
    setCorrectCount((c) => c + 1);
  }

  function handleNextTask() {
    if (!challenge) return;
    if (taskIdx + 1 >= challenge.tasks.length) {
      setIsFinished(true);
      onCompleteToday(todayKey);
    } else {
      setTaskIdx((i) => i + 1);
      setPickedOption(null);
    }
  }

  function handleSaveBonusWords() {
    if (!challenge?.newWords.length) return;
    const deckTitle =
      sourceMode === 'topic' ? `تحدي ${TOPIC_LABELS[selectedTopic]}` : 'تحديات يومية';
    onSaveNewWords(challenge.newWords, deckTitle);
    setSavedChallengeWords(true);
  }

  return (
    <div className="space-y-6">
      {/* Daily Streak & Selector Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-xl font-extrabold text-black dark:text-white">التحدي اليومي السريع</h2>
            <p className="mt-1 text-sm font-bold text-slate-700 dark:text-slate-300">
              تدريب قصير وممتع مدته دقيقتان على كلماتك المحفوظة أو على موضوع يومي جديد.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 tabular-nums">
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/75 dark:bg-amber-950/30 px-4 py-2.5 text-amber-900 dark:text-amber-200">
              <Flame className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="text-xs font-bold text-amber-800 dark:text-amber-300">سلسلة الالتزام</p>
                <p className="text-base font-extrabold">{progress.streak} أيام</p>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-slate-800 dark:text-slate-200">
              <p className="text-xs font-bold text-slate-600 dark:text-slate-400">حالة اليوم</p>
              <p className="text-sm font-extrabold text-black dark:text-white">
                {completedToday ? 'مكتمل اليوم' : 'جاهز للبدء'}
              </p>
            </div>
          </div>
        </div>

        {/* Challenge Source & Topic Selection */}
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSourceMode('user_words')}
              disabled={words.length < 3}
              className={`min-h-[44px] rounded-xl border px-4 py-2 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                sourceMode === 'user_words'
                  ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-black dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              تحدي من كلماتي المحفوظة ({words.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('topic')}
              className={`min-h-[44px] rounded-xl border px-4 py-2 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                sourceMode === 'topic'
                  ? 'border-violet-600 bg-violet-600 text-white shadow-xs'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-black dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              تحدي مفردات موضوع جديد
            </button>
          </div>

          {sourceMode === 'topic' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {TOPIC_CARDS.map((t) => {
                const Icon = t.icon;
                const active = selectedTopic === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTopic(t.id)}
                    className={`min-h-[60px] flex items-start gap-3 rounded-xl border p-3.5 text-start transition-colors cursor-pointer ${
                      active
                        ? 'border-violet-600 bg-violet-50/80 dark:bg-violet-950/50 text-violet-950 dark:text-violet-100'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-black dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 shrink-0 mt-0.5 ${
                        active ? 'text-violet-600 dark:text-violet-400' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    <div>
                      <p className="text-sm font-extrabold">{t.label}</p>
                      <p className="text-xs font-bold text-slate-600 dark:text-slate-400 mt-0.5">{t.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs sm:text-sm font-bold text-red-800 dark:text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            onClick={generateChallenge}
            disabled={isLoading}
            className="min-h-[46px] flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 disabled:bg-blue-400 transition-colors cursor-pointer"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>جارٍ تحضير التحدي...</span>
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" />
                <span>{challenge ? 'تحدي جديد الآن' : 'ابدأ تحدي اليوم'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Active Challenge Stage */}
      {challenge && !isFinished && currentTask && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-8">
          <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-400 pb-4 border-b border-slate-100 dark:border-slate-800 tabular-nums">
            <span className="font-extrabold text-black dark:text-white">
              {challenge.titleAr} · {challenge.themeLabelAr}
            </span>
            <span>
              المهمة {taskIdx + 1} من {challenge.tasks.length}
            </span>
          </div>

          <div className="my-5 space-y-4">
            <div className="rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-4 py-2.5">
              <p className="text-sm font-extrabold text-blue-800 dark:text-sky-300">{currentTask.promptAr}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p dir="ltr" className="font-en text-xl font-extrabold text-black dark:text-white text-left">
                {currentTask.promptEn}
              </p>
              <button
                type="button"
                onClick={() =>
                  speakEnglish({
                    text: currentTask.promptEn.replace(/_____/g, 'blank'),
                    voice: selectedVoice,
                    onStart: () => setIsSpeaking(true),
                    onEnd: () => setIsSpeaking(false),
                    onError: () => setIsSpeaking(false),
                  })
                }
                className="min-h-[44px] flex items-center gap-1.5 rounded-xl border border-blue-200 dark:border-sky-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-slate-800 shrink-0 cursor-pointer self-start sm:self-center"
              >
                <Volume2 className="h-4 w-4" />
                <span>{isSpeaking ? 'جارٍ النطق...' : 'استماع'}</span>
              </button>
            </div>

            {currentTask.type === 'speak' ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 text-center space-y-3">
                <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  استمع للعبارة أعلاه وكررها بصوت مسموع ثم اضغط تأكيد لإتمام المهمة الصوتية.
                </p>
                {pickedOption === null && (
                  <button
                    type="button"
                    onClick={handleSpeakTaskDone}
                    className="min-h-[44px] rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    نطقتها بنجاح
                  </button>
                )}
              </div>
            ) : (
              currentTask.options && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {currentTask.options.map((opt) => {
                    const revealed = pickedOption !== null;
                    const isPicked = pickedOption === opt;
                    const isCorrect =
                      opt.trim().toLowerCase() === currentTask.correctAnswer.trim().toLowerCase();

                    let style =
                      'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-black dark:text-white hover:border-blue-400 dark:hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-blue-950/30';
                    if (revealed) {
                      if (isCorrect) style = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-200';
                      else if (isPicked) style = 'border-red-400 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-300';
                      else style = 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-400 dark:text-slate-600';
                    }

                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={revealed}
                        onClick={() => handleOptionPick(opt)}
                        className={`min-h-[52px] flex items-center justify-between gap-2 rounded-xl border p-4 text-start text-sm font-extrabold transition-colors cursor-pointer disabled:cursor-default ${style}`}
                      >
                        <span dir="auto">{opt}</span>
                        {revealed && isCorrect && (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        )}
                        {revealed && isPicked && !isCorrect && (
                          <XCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )
            )}
          </div>

          {pickedOption !== null && (
            <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-4">
              <div className="flex-1 rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-4 py-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200">
                <span className="font-extrabold text-violet-800 dark:text-violet-300">الشرح: </span>
                {currentTask.tipAr}
              </div>
              <button
                type="button"
                onClick={handleNextTask}
                className="min-h-[44px] rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 cursor-pointer shrink-0"
              >
                {taskIdx + 1 >= challenge.tasks.length ? 'إتمام التحدي' : 'المهمة التالية'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Finished Challenge + Bonus New Words */}
      {challenge && isFinished && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-white dark:bg-slate-900 p-6 sm:p-8 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600 dark:text-emerald-400 mb-3" />
            <h3 className="text-2xl font-bold text-slate-900 dark:text-white">أتممت تحدي اليوم بنجاح!</h3>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 tabular-nums">
              أنجزت {correctCount} من {challenge.tasks.length} مهام بدقة. سلسلتك الحالية:{' '}
              <span className="font-bold text-amber-700 dark:text-amber-400">{progress.streak} أيام</span>
            </p>
          </div>

          {challenge.newWords.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h4 className="text-base font-extrabold text-black dark:text-white">
                    مفردات جديدة من التحدي ({challenge.newWords.length})
                  </h4>
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                    أضف هذه الكلمات إلى قائمة مفرداتك للتدرب عليها لاحقاً بالبطاقات.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={savedChallengeWords}
                  onClick={handleSaveBonusWords}
                  className="min-h-[44px] flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-blue-700 disabled:bg-emerald-700 transition-colors cursor-pointer shrink-0"
                >
                  {savedChallengeWords ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>تم الحفظ في قائمتك</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="h-4 w-4" />
                      <span>حفظ الكلمات في قائمتي</span>
                    </>
                  )}
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {challenge.newWords.map((w, i) => {
                  const exists = existingWordsLower.has(w.word.toLowerCase());
                  return (
                    <div key={i} className="py-3.5 flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span dir="ltr" className="font-en text-base sm:text-lg font-extrabold text-black dark:text-white">
                            {w.word}
                          </span>
                          <span dir="ltr" className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            {w.phonetic}
                          </span>
                          <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                            {POS_ARABIC_LABELS[w.partOfSpeech]}
                            {exists ? ' · محفوظة مسبقاً' : ''}
                          </span>
                        </div>
                        <div className="mt-1.5 inline-block rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-3 py-1 text-sm font-extrabold text-blue-800 dark:text-sky-300">
                          {w.arabicMeaning}
                        </div>
                        {w.exampleEn && (
                          <div className="mt-2 rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2 text-xs sm:text-sm">
                            <p dir="ltr" className="font-en font-bold text-black dark:text-white text-left">
                              <span dir="rtl" className="font-ar font-extrabold text-emerald-800 dark:text-emerald-300 me-1.5">
                                المثال:
                              </span>
                              {w.exampleEn}
                            </p>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          speakEnglish({ text: w.word, voice: selectedVoice })
                        }
                        aria-label={`نطق ${w.word}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-blue-700 dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
