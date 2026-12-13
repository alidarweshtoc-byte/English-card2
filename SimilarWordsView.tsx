import { useEffect, useMemo, useState } from 'react';
import {
  AudioLines,
  Gauge,
  Languages,
  Search,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import {
  SIMILAR_WORD_CATEGORIES,
  SIMILAR_WORDS_GROUPS,
  SimilarWordCategory,
  SimilarWordGroup,
  SimilarWordItem,
} from '../data/similarWordsData';
import { EnglishDialect, VoiceName } from '../types/vocab';
import {
  speakEnglish,
  speakWordWithArabicMeaning,
  speakWordsListWithMeanings,
  stopCurrentSpeech,
} from '../utils/audioPlayer';

interface SimilarWordsViewProps {
  selectedVoice: VoiceName;
}

type CategoryFilter = 'all' | SimilarWordCategory;

interface ActivePlaybackState {
  groupId: string;
  mode: 'word' | 'bilingual' | 'group';
  wordIndex: number;
}

const CATEGORY_BADGE_STYLES: Record<
  SimilarWordCategory,
  {
    badge: string;
    tabActive: string;
    tabIdle: string;
    borderAccent: string;
  }
> = {
  same_sound: {
    badge:
      'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70',
    tabActive:
      'bg-emerald-600 text-white border-emerald-700 shadow-sm',
    tabIdle:
      'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400',
    borderAccent: 'border-r-4 border-r-emerald-500',
  },
  same_spelling_diff_sound: {
    badge:
      'bg-violet-50 dark:bg-violet-950/40 text-violet-800 dark:text-violet-200 border border-violet-200 dark:border-violet-800/70',
    tabActive:
      'bg-violet-600 text-white border-violet-700 shadow-sm',
    tabIdle:
      'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-violet-400',
    borderAccent: 'border-r-4 border-r-violet-500',
  },
  similar_both: {
    badge:
      'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800/70',
    tabActive:
      'bg-sky-600 text-white border-sky-700 shadow-sm',
    tabIdle:
      'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-sky-400',
    borderAccent: 'border-r-4 border-r-sky-500',
  },
};

export function SimilarWordsView({ selectedVoice }: SimilarWordsViewProps) {
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dialect, setDialect] = useState<EnglishDialect>('us');
  const [slowMode, setSlowMode] = useState(false);
  const [activePlayback, setActivePlayback] = useState<ActivePlaybackState | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      stopCurrentSpeech();
    };
  }, []);

  const speechRate = slowMode ? 0.72 : 1.0;

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: SIMILAR_WORDS_GROUPS.length,
      same_sound: 0,
      same_spelling_diff_sound: 0,
      similar_both: 0,
    };
    for (const g of SIMILAR_WORDS_GROUPS) {
      counts[g.category] += 1;
    }
    return counts;
  }, []);

  const totalWordsCount = useMemo(
    () => SIMILAR_WORDS_GROUPS.reduce((sum, g) => sum + g.words.length, 0),
    []
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return SIMILAR_WORDS_GROUPS.filter((group) => {
      if (category !== 'all' && group.category !== category) {
        return false;
      }
      if (!q) return true;
      if (group.groupTitleAr.toLowerCase().includes(q)) return true;
      if (group.noteAr.toLowerCase().includes(q)) return true;
      return group.words.some(
        (item) =>
          item.word.toLowerCase().includes(q) ||
          item.arabicMeaning.toLowerCase().includes(q) ||
          item.phonetic.toLowerCase().includes(q)
      );
    });
  }, [category, searchQuery]);

  const handleStopAudio = () => {
    stopCurrentSpeech();
    setActivePlayback(null);
  };

  const handleSpeakSingleWord = (
    groupId: string,
    wordIndex: number,
    item: SimilarWordItem
  ) => {
    setAudioError(null);
    const isSamePlaying =
      activePlayback?.groupId === groupId &&
      activePlayback.mode === 'word' &&
      activePlayback.wordIndex === wordIndex;

    if (isSamePlaying) {
      handleStopAudio();
      return;
    }

    setActivePlayback({ groupId, mode: 'word', wordIndex });
    void speakEnglish({
      text: item.speakText || item.word,
      voice: selectedVoice,
      dialect,
      rate: speechRate,
      onEnd: () => {
        setActivePlayback((prev) =>
          prev?.groupId === groupId &&
          prev.mode === 'word' &&
          prev.wordIndex === wordIndex
            ? null
            : prev
        );
      },
      onError: (msg) => {
        setAudioError(msg);
        setActivePlayback(null);
      },
    });
  };

  const handleSpeakWordAndMeaning = (
    groupId: string,
    wordIndex: number,
    item: SimilarWordItem
  ) => {
    setAudioError(null);
    const isSamePlaying =
      activePlayback?.groupId === groupId &&
      activePlayback.mode === 'bilingual' &&
      activePlayback.wordIndex === wordIndex;

    if (isSamePlaying) {
      handleStopAudio();
      return;
    }

    setActivePlayback({ groupId, mode: 'bilingual', wordIndex });
    void speakWordWithArabicMeaning({
      wordText: item.speakText || item.word,
      arabicMeaning: item.arabicMeaning,
      voice: selectedVoice,
      dialect,
      rate: speechRate,
      onEnd: () => {
        setActivePlayback((prev) =>
          prev?.groupId === groupId &&
          prev.mode === 'bilingual' &&
          prev.wordIndex === wordIndex
            ? null
            : prev
        );
      },
      onError: (msg) => {
        setAudioError(msg);
        setActivePlayback(null);
      },
    });
  };

  const handleSpeakGroup = (group: SimilarWordGroup) => {
    setAudioError(null);
    const isSameGroupPlaying =
      activePlayback?.groupId === group.id && activePlayback.mode === 'group';

    if (isSameGroupPlaying) {
      handleStopAudio();
      return;
    }

    setActivePlayback({ groupId: group.id, mode: 'group', wordIndex: 0 });
    void speakWordsListWithMeanings({
      items: group.words.map((item) => ({
        wordText: item.speakText || item.word,
        arabicMeaning: item.arabicMeaning,
      })),
      voice: selectedVoice,
      dialect,
      rate: speechRate,
      includeArabic: true,
      onItemStart: (idx) => {
        setActivePlayback({ groupId: group.id, mode: 'group', wordIndex: idx });
      },
      onEnd: () => {
        setActivePlayback((prev) =>
          prev?.groupId === group.id && prev.mode === 'group' ? null : prev
        );
      },
      onError: (msg) => {
        setAudioError(msg);
        setActivePlayback(null);
      },
    });
  };

  const getCategoryMeta = (cat: SimilarWordCategory) =>
    SIMILAR_WORD_CATEGORIES.find((c) => c.id === cat) ?? SIMILAR_WORD_CATEGORIES[0];

  const getGridColsClass = (count: number) => {
    if (count === 2) return 'grid-cols-1 sm:grid-cols-2';
    if (count === 3) return 'grid-cols-1 sm:grid-cols-3';
    return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
  };

  return (
    <div className="space-y-5">
      {/* Header & Summary Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white">
              موسوعة الكلمات الإنجليزية المتشابهة
            </h2>
            <p className="mt-1 text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300">
              {SIMILAR_WORDS_GROUPS.length} مجموعة منظمة ({totalWordsCount}+ كلمة) مقسمة حسب تشابه النطق أو الكتابة مع الاستماع للكلمة ومعناها بالعربي.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Dialect Switcher */}
            <div
              role="group"
              aria-label="لهجة النطق"
              className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-1"
            >
              <button
                type="button"
                onClick={() => setDialect('us')}
                className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-extrabold transition cursor-pointer ${
                  dialect === 'us'
                    ? 'bg-white dark:bg-slate-900 text-black dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                أمريكي US
              </button>
              <button
                type="button"
                onClick={() => setDialect('uk')}
                className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-extrabold transition cursor-pointer ${
                  dialect === 'uk'
                    ? 'bg-white dark:bg-slate-900 text-black dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                بريطاني UK
              </button>
            </div>

            {/* Speed Toggle */}
            <button
              type="button"
              onClick={() => setSlowMode((prev) => !prev)}
              className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                slowMode
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <Gauge className="h-4 w-4 shrink-0" />
              <span>{slowMode ? 'نطق بطيء (0.7x)' : 'سرعة عادية'}</span>
            </button>

            {activePlayback && (
              <button
                type="button"
                onClick={handleStopAudio}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/50 px-3 py-1.5 text-xs font-extrabold text-rose-700 dark:text-rose-200 hover:bg-rose-100 transition cursor-pointer"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>إيقاف الصوت</span>
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Buttons */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`min-h-[46px] flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-extrabold transition cursor-pointer ${
              category === 'all'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white shadow-xs'
                : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-400'
            }`}
          >
            <span>جميع المجموعات</span>
            <span
              className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold ${
                category === 'all'
                  ? 'bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {categoryCounts.all}
            </span>
          </button>

          {SIMILAR_WORD_CATEGORIES.map((cat) => {
            const isSelected = category === cat.id;
            const styles = CATEGORY_BADGE_STYLES[cat.id];
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`min-h-[46px] flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-right text-xs sm:text-sm font-extrabold transition cursor-pointer ${
                  isSelected ? styles.tabActive : styles.tabIdle
                }`}
              >
                <span className="leading-snug">{cat.labelAr}</span>
                <span
                  className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-extrabold ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {categoryCounts[cat.id]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Selected Category Description */}
        {category !== 'all' && (
          <div className="mt-3 rounded-xl bg-violet-50/80 dark:bg-violet-950/30 border border-violet-200/80 dark:border-violet-800/70 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200">
            {getCategoryMeta(category).shortDescAr}
          </div>
        )}

        {/* Search Input */}
        <div className="mt-3 relative">
          <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث عن كلمة إنجليزية أو معنى عربي (مثال: sea, read, يقرأ)..."
            aria-label="ابحث في الكلمات المتشابهة"
            className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 pr-10 pl-10 py-2.5 text-sm font-bold text-black dark:text-white placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="مسح البحث"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {audioError && (
          <p className="mt-2.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-200">
            {audioError}
          </p>
        )}
      </div>

      {/* Results Count */}
      <div className="flex items-center justify-between px-1 text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300">
        <span>
          المعروض: <strong className="text-black dark:text-white">{filteredGroups.length}</strong> مجموعة
        </span>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          اضغط «نطق الكلمة» أو «الكلمة + المعنى» للاستماع
        </span>
      </div>

      {/* Empty Search State */}
      {filteredGroups.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <p className="text-base font-extrabold text-black dark:text-white">
            لم يتم العثور على مجموعات مطابقة لبحثك
          </p>
          <p className="mt-1 text-sm font-bold text-slate-500 dark:text-slate-400">
            جرّب كلمة إنجليزية أو عربية أخرى، أو أعد عرض جميع المجموعات.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setCategory('all');
            }}
            className="mt-4 min-h-[44px] rounded-xl bg-emerald-600 px-5 py-2 text-sm font-extrabold text-white hover:bg-emerald-700 transition cursor-pointer"
          >
            عرض كل المجموعات
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredGroups.map((group, groupIdx) => {
            const catMeta = getCategoryMeta(group.category);
            const catStyle = CATEGORY_BADGE_STYLES[group.category];
            const isGroupPlaying =
              activePlayback?.groupId === group.id &&
              activePlayback.mode === 'group';
            const displayNumber =
              category === 'all' && !searchQuery.trim() ? groupIdx + 1 : group.order;

            return (
              <article
                key={group.id}
                className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-xs ${catStyle.borderAccent}`}
              >
                {/* Group Header */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-7 min-w-[28px] items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 px-2 text-xs font-extrabold text-slate-700 dark:text-slate-200">
                      #{displayNumber}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${catStyle.badge}`}
                    >
                      {catMeta.labelAr}
                    </span>
                    <h3 className="text-base sm:text-lg font-extrabold text-black dark:text-white">
                      {group.groupTitleAr}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSpeakGroup(group)}
                    className={`min-h-[42px] shrink-0 inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition cursor-pointer ${
                      isGroupPlaying
                        ? 'border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-200'
                        : 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                    }`}
                  >
                    {isGroupPlaying ? (
                      <>
                        <Square className="h-3.5 w-3.5 fill-current" />
                        <span>إيقاف المجموعة</span>
                      </>
                    ) : (
                      <>
                        <AudioLines className="h-4 w-4" />
                        <span>استماع للمجموعة كاملة</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Clarification / Rule Note (Semantic Violet) */}
                <div className="mt-3 rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/85 dark:bg-violet-950/30 px-3.5 py-2.5 text-xs sm:text-sm font-bold leading-relaxed text-violet-900 dark:text-violet-200">
                  {group.noteAr}
                </div>

                {/* Words Grid — Strictly NO Example Sentences */}
                <div className={`mt-3.5 grid gap-3 ${getGridColsClass(group.words.length)}`}>
                  {group.words.map((item, idx) => {
                    const isActiveItem =
                      activePlayback?.groupId === group.id &&
                      activePlayback.wordIndex === idx;
                    const isPlayingWordOnly =
                      isActiveItem && activePlayback?.mode === 'word';
                    const isPlayingBilingual =
                      isActiveItem && activePlayback?.mode === 'bilingual';

                    return (
                      <div
                        key={`${group.id}-${item.word}-${idx}`}
                        className={`flex flex-col justify-between rounded-xl border p-3.5 transition ${
                          isActiveItem
                            ? 'border-emerald-500 ring-2 ring-emerald-400/40 bg-emerald-50/40 dark:bg-emerald-950/25'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45'
                        }`}
                      >
                        <div>
                          {/* English Word + Part of Speech */}
                          <div className="flex items-start justify-between gap-2">
                            <span
                              dir="ltr"
                              className="font-en text-xl sm:text-2xl font-extrabold tracking-tight text-black dark:text-white break-words"
                            >
                              {item.word}
                            </span>
                            {item.posAr && (
                              <span className="shrink-0 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                {item.posAr}
                              </span>
                            )}
                          </div>

                          {/* IPA Phonetics */}
                          <div
                            dir="ltr"
                            className="mt-1 font-mono text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300"
                          >
                            {item.phonetic}
                          </div>

                          {/* Arabic Meaning (Semantic Blue) */}
                          <div className="mt-2.5 rounded-lg border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/90 dark:bg-sky-950/35 px-3 py-2 text-sm font-extrabold text-blue-800 dark:text-sky-200">
                            {item.arabicMeaning}
                          </div>
                        </div>

                        {/* Audio Controls */}
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleSpeakSingleWord(group.id, idx, item)}
                            className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-extrabold transition cursor-pointer ${
                              isPlayingWordOnly
                                ? 'border-rose-300 bg-rose-600 text-white'
                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-black dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {isPlayingWordOnly ? (
                              <Square className="h-3.5 w-3.5 fill-current shrink-0" />
                            ) : (
                              <Volume2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            )}
                            <span>{isPlayingWordOnly ? 'إيقاف' : 'نطق الكلمة'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSpeakWordAndMeaning(group.id, idx, item)}
                            className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-extrabold transition cursor-pointer ${
                              isPlayingBilingual
                                ? 'border-rose-300 bg-rose-600 text-white'
                                : 'border-blue-200 dark:border-sky-800 bg-blue-600 text-white hover:bg-blue-700'
                            }`}
                          >
                            {isPlayingBilingual ? (
                              <Square className="h-3.5 w-3.5 fill-current shrink-0" />
                            ) : (
                              <Languages className="h-4 w-4 shrink-0" />
                            )}
                            <span>{isPlayingBilingual ? 'إيقاف' : 'الكلمة + المعنى'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
