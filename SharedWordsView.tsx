import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ClipboardPaste,
  Clock,
  FilePenLine,
  Headphones,
  Loader2,
  Mic,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
  Youtube,
} from 'lucide-react';
import {
  DifficultyLevel,
  EnglishStory,
  ExtractedWordCandidate,
  LEVEL_ARABIC_LABELS,
  PodcastArticle,
  SavedCustomPodcastItem,
  SharedVocabWord,
  VocabWord,
  VoiceName,
} from '../types/vocab';
import { ForeignPodcastView } from './ForeignPodcastView';
import { PodcastSyncPlayer } from './PodcastSyncPlayer';
import { SemanticColorLegend } from './SemanticColorLegend';
import { StoriesView } from './StoriesView';

const SAVED_PODCASTS_PREFIX = 'mufradat_saved_podcasts_v1';
const SAVED_CUSTOM_PODCASTS_PREFIX = 'mufradat_saved_custom_podcasts_v1';

function getScopedLibraryKey(base: string, accountStorageKey?: string): string {
  const clean = (accountStorageKey || '').trim().toLowerCase();
  return clean ? `${base}:${clean}` : base;
}

function loadSavedPodcastsLocal(key: string): PodcastArticle[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as PodcastArticle[]) : [];
    }
    if (key !== SAVED_PODCASTS_PREFIX) {
      const legacy = localStorage.getItem(SAVED_PODCASTS_PREFIX);
      if (legacy) {
        const parsed = JSON.parse(legacy);
        return Array.isArray(parsed) ? (parsed as PodcastArticle[]) : [];
      }
    }
    return [];
  } catch {
    return [];
  }
}

function loadSavedCustomPodcastsLocal(key: string): SavedCustomPodcastItem[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as SavedCustomPodcastItem[]) : [];
    }
    if (key !== SAVED_CUSTOM_PODCASTS_PREFIX) {
      const legacy = localStorage.getItem(SAVED_CUSTOM_PODCASTS_PREFIX);
      if (legacy) {
        const parsed = JSON.parse(legacy);
        return Array.isArray(parsed) ? (parsed as SavedCustomPodcastItem[]) : [];
      }
    }
    return [];
  } catch {
    return [];
  }
}

interface SharedWordsViewProps {
  sharedWords: SharedVocabWord[];
  personalWords?: VocabWord[];
  isLoading?: boolean;
  isReclassifying?: boolean;
  existingWordsLower: Set<string>;
  selectedVoice: VoiceName;
  autoColorCards?: boolean;
  accountStorageKey?: string;
  savedPodcasts?: PodcastArticle[];
  savedCustomPodcasts?: SavedCustomPodcastItem[];
  savedStories?: EnglishStory[];
  onSavedPodcastsChange?: (next: PodcastArticle[]) => void;
  onSavedCustomPodcastsChange?: (next: SavedCustomPodcastItem[]) => void;
  onSavedStoriesChange?: (next: EnglishStory[]) => void;
  onRefresh?: () => void;
  onReclassifyLevels?: () => void;
  onSaveToPersonalList: (items: SharedVocabWord[]) => number;
  onSaveExtractedWords?: (candidates: ExtractedWordCandidate[], deckName: string) => number;
  onStudyAsFlashcards: (items: VocabWord[]) => void;
  onGoToExtract?: () => void;
}

type LibrarySubTab = 'foreign-podcast' | 'podcast' | 'custom-podcast' | 'stories';

interface PriorityWordCandidate {
  word: string;
  arabicMeaning: string;
  source: 'library' | 'personal' | 'manual' | 'foreign';
}

export function SharedWordsView({
  sharedWords,
  personalWords = [],
  existingWordsLower,
  selectedVoice,
  accountStorageKey,
  savedPodcasts,
  savedCustomPodcasts,
  savedStories,
  onSavedPodcastsChange,
  onSavedCustomPodcastsChange,
  onSavedStoriesChange,
  onSaveToPersonalList,
  onSaveExtractedWords,
  onStudyAsFlashcards,
}: SharedWordsViewProps) {
  const [librarySubTab, setLibrarySubTab] = useState<LibrarySubTab>('foreign-podcast');

  const podcastsKey = useMemo(
    () => getScopedLibraryKey(SAVED_PODCASTS_PREFIX, accountStorageKey),
    [accountStorageKey]
  );
  const customPodcastsKey = useMemo(
    () => getScopedLibraryKey(SAVED_CUSTOM_PODCASTS_PREFIX, accountStorageKey),
    [accountStorageKey]
  );

  // Podcast Tab State (AI Essay prioritizing user's selected words)
  const [extraPriorityWords, setExtraPriorityWords] = useState<PriorityWordCandidate[]>([]);
  const [pickerSource, setPickerSource] = useState<'personal' | 'library'>('personal');
  const [pickerSearch, setPickerSearch] = useState('');
  const [manualPriorityWord, setManualPriorityWord] = useState('');
  const [podcastLevel, setPodcastLevel] = useState<DifficultyLevel>('intermediate');
  const [podcastLength, setPodcastLength] = useState<'medium' | 'long'>('long');
  const [podcastTopic, setPodcastTopic] = useState('');
  const [savedPodcastsList, setSavedPodcastsList] = useState<PodcastArticle[]>(() =>
    savedPodcasts && savedPodcasts.length > 0
      ? savedPodcasts
      : loadSavedPodcastsLocal(podcastsKey)
  );
  const [generatedPodcast, setGeneratedPodcast] = useState<PodcastArticle | null>(
    () => savedPodcasts?.[0] ?? loadSavedPodcastsLocal(podcastsKey)[0] ?? null
  );
  const [isGeneratingPodcast, setIsGeneratingPodcast] = useState(false);
  const [podcastError, setPodcastError] = useState<string | null>(null);

  // Custom Podcast Tab State (User pastes their own text)
  const [customTitleInput, setCustomTitleInput] = useState('My Custom English Podcast');
  const [customRawText, setCustomRawText] = useState('');
  const [savedCustomPodcastsList, setSavedCustomPodcastsList] = useState<SavedCustomPodcastItem[]>(
    () =>
      savedCustomPodcasts && savedCustomPodcasts.length > 0
        ? savedCustomPodcasts
        : loadSavedCustomPodcastsLocal(customPodcastsKey)
  );
  const [customActivePodcast, setCustomActivePodcast] =
    useState<SavedCustomPodcastItem | null>(
      () => savedCustomPodcasts?.[0] ?? loadSavedCustomPodcastsLocal(customPodcastsKey)[0] ?? null
    );
  const [isTranslatingCustom, setIsTranslatingCustom] = useState(false);
  const [customTranslateError, setCustomTranslateError] = useState<string | null>(null);
  const [customInputError, setCustomInputError] = useState<string | null>(null);

  useEffect(() => {
    const resolvedPodcasts =
      savedPodcasts !== undefined && savedPodcasts.length > 0
        ? savedPodcasts
        : loadSavedPodcastsLocal(podcastsKey);
    setSavedPodcastsList(resolvedPodcasts);
    setGeneratedPodcast((prev) => {
      if (prev && resolvedPodcasts.some((p) => p.id === prev.id)) return prev;
      return resolvedPodcasts[0] ?? null;
    });
  }, [podcastsKey, savedPodcasts]);

  useEffect(() => {
    const resolvedCustom =
      savedCustomPodcasts !== undefined && savedCustomPodcasts.length > 0
        ? savedCustomPodcasts
        : loadSavedCustomPodcastsLocal(customPodcastsKey);
    setSavedCustomPodcastsList(resolvedCustom);
    setCustomActivePodcast((prev) => {
      if (prev && resolvedCustom.some((p) => p.id === prev.id)) return prev;
      return resolvedCustom[0] ?? null;
    });
  }, [customPodcastsKey, savedCustomPodcasts]);

  const persistSavedPodcasts = useCallback(
    (next: PodcastArticle[]) => {
      const capped = next.slice(0, 25);
      setSavedPodcastsList(capped);
      try {
        localStorage.setItem(podcastsKey, JSON.stringify(capped));
      } catch {
        // ignore quota
      }
      onSavedPodcastsChange?.(capped);
    },
    [onSavedPodcastsChange, podcastsKey]
  );

  const persistSavedCustomPodcasts = useCallback(
    (next: SavedCustomPodcastItem[]) => {
      const capped = next.slice(0, 25);
      setSavedCustomPodcastsList(capped);
      try {
        localStorage.setItem(customPodcastsKey, JSON.stringify(capped));
      } catch {
        // ignore quota
      }
      onSavedCustomPodcastsChange?.(capped);
    },
    [customPodcastsKey, onSavedCustomPodcastsChange]
  );

  const combinedPriorityWords = useMemo<PriorityWordCandidate[]>(() => {
    const map = new Map<string, PriorityWordCandidate>();
    for (const extra of extraPriorityWords) {
      const lower = extra.word.trim().toLowerCase();
      if (!lower || map.has(lower)) continue;
      map.set(lower, extra);
    }
    return Array.from(map.values());
  }, [extraPriorityWords]);

  // Pre-fill up to 8 personal words when entering Podcast tab if user hasn't picked any yet
  useEffect(() => {
    if (
      librarySubTab === 'podcast' &&
      combinedPriorityWords.length === 0 &&
      personalWords.length > 0 &&
      extraPriorityWords.length === 0
    ) {
      const starter = personalWords.slice(0, 8).map((w) => ({
        word: w.word.trim(),
        arabicMeaning: w.arabicMeaning.trim(),
        source: 'personal' as const,
      }));
      if (starter.length > 0) {
        setExtraPriorityWords(starter);
      }
    }
  }, [combinedPriorityWords.length, extraPriorityWords.length, librarySubTab, personalWords]);

  const pickerPool = useMemo<PriorityWordCandidate[]>(() => {
    const q = pickerSearch.trim().toLowerCase();
    const list: PriorityWordCandidate[] =
      pickerSource === 'personal'
        ? personalWords.map((w) => ({
            word: w.word.trim(),
            arabicMeaning: w.arabicMeaning.trim(),
            source: 'personal',
          }))
        : sharedWords.map((w) => ({
            word: w.word.trim(),
            arabicMeaning: w.arabicMeaning.trim(),
            source: 'library',
          }));

    return list
      .filter((item) => {
        if (!q) return true;
        return (
          item.word.toLowerCase().includes(q) ||
          item.arabicMeaning.toLowerCase().includes(q)
        );
      })
      .slice(0, 48);
  }, [personalWords, pickerSearch, pickerSource, sharedWords]);

  function togglePriorityCandidate(candidate: PriorityWordCandidate) {
    const lower = candidate.word.trim().toLowerCase();
    if (!lower) return;

    setExtraPriorityWords((prev) => {
      const exists = prev.some((p) => p.word.trim().toLowerCase() === lower);
      if (exists) {
        return prev.filter((p) => p.word.trim().toLowerCase() !== lower);
      }
      return [...prev, candidate];
    });
  }

  function handleAddManualPriorityWord(e: React.FormEvent) {
    e.preventDefault();
    const clean = manualPriorityWord.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    setExtraPriorityWords((prev) => {
      if (prev.some((p) => p.word.trim().toLowerCase() === lower)) return prev;
      return [...prev, { word: clean, arabicMeaning: '', source: 'manual' }];
    });
    setManualPriorityWord('');
  }

  function handleUseForeignWordsInPodcast(
    candidates: Array<{ word: string; arabicMeaning: string }>
  ) {
    setExtraPriorityWords((prev) => {
      const map = new Map<string, PriorityWordCandidate>();
      for (const item of candidates) {
        const lower = item.word.trim().toLowerCase();
        if (!lower || map.has(lower)) continue;
        map.set(lower, {
          word: item.word.trim(),
          arabicMeaning: item.arabicMeaning.trim(),
          source: 'foreign',
        });
      }
      for (const existing of prev) {
        const lower = existing.word.trim().toLowerCase();
        if (!lower || map.has(lower)) continue;
        map.set(lower, existing);
      }
      return Array.from(map.values()).slice(0, 24);
    });
    setLibrarySubTab('podcast');
  }

  function handleSaveForeignWords(candidates: ExtractedWordCandidate[], deckName: string): number {
    if (onSaveExtractedWords) {
      return onSaveExtractedWords(candidates, deckName);
    }
    const now = Date.now();
    const adapted: SharedVocabWord[] = candidates.map((c, idx) => ({
      ...c,
      id: `fp-save-${now}-${idx}`,
      deck: deckName,
      addedBy: 'بودكاست أجنبي',
      saveCount: 1,
      createdAt: now + idx,
      updatedAt: now + idx,
    }));
    return onSaveToPersonalList(adapted);
  }

  async function handleGeneratePodcastEssay() {
    if (combinedPriorityWords.length === 0) {
      setPodcastError('اختر كلمة واحدة على الأقل من كلماتك أو من المكتبة لإنشاء مقال البودكاست.');
      return;
    }

    setPodcastError(null);
    setIsGeneratingPodcast(true);
    try {
      const extraCandidates = personalWords
        .filter(
          (pw) =>
            !combinedPriorityWords.some(
              (c) => c.word.toLowerCase() === pw.word.trim().toLowerCase()
            )
        )
        .slice(0, 6)
        .map((pw) => ({ word: pw.word, arabicMeaning: pw.arabicMeaning }));

      const response = await fetch('/api/podcast/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          selectedWords: combinedPriorityWords.map((w) => ({
            word: w.word,
            arabicMeaning: w.arabicMeaning,
          })),
          extraWords: extraCandidates,
          level: podcastLevel,
          length: podcastLength,
          topic: podcastTopic.trim(),
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        podcast?: PodcastArticle;
        error?: string;
      };

      if (!response.ok || !data.podcast) {
        throw new Error(data.error || 'تعذر إنشاء مقال البودكاست حالياً.');
      }

      const savedItem: PodcastArticle = {
        ...data.podcast,
        id: data.podcast.id || `pod-${Date.now()}`,
        createdAt: data.podcast.createdAt || Date.now(),
      };
      setGeneratedPodcast(savedItem);
      const nextPodcasts = [
        savedItem,
        ...savedPodcastsList.filter((p) => p.id !== savedItem.id && p.titleEn !== savedItem.titleEn),
      ].slice(0, 25);
      persistSavedPodcasts(nextPodcasts);
    } catch (err) {
      setPodcastError(
        err instanceof Error ? err.message : 'حدث خطأ أثناء إنشاء مقال البودكاست.'
      );
    } finally {
      setIsGeneratingPodcast(false);
    }
  }

  function handleDeleteSavedPodcast(id: string) {
    const next = savedPodcastsList.filter((p) => p.id !== id);
    persistSavedPodcasts(next);
    if (generatedPodcast?.id === id) {
      setGeneratedPodcast(next[0] ?? null);
    }
  }

  function handleBuildCustomPodcast() {
    setCustomInputError(null);
    setCustomTranslateError(null);
    const raw = customRawText.trim();
    if (!raw || raw.length < 12) {
      setCustomInputError('يرجى لصق نص إنجليزي مناسب (12 حرفاً على الأقل) لإنشاء البودكاست الخاص.');
      return;
    }

    let chunks = raw
      .split(/\n\s*\n+/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    if (chunks.length === 1 && raw.includes('\n')) {
      const lineChunks = raw
        .split(/\n+/)
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (lineChunks.length > 1) chunks = lineChunks;
    }

    if (chunks.length === 1 && chunks[0].length > 520) {
      const sentences = chunks[0].match(/[^.!?]+(?:[.!?]+["'”’)]*|$)/g) || [chunks[0]];
      const grouped: string[] = [];
      let buf = '';
      for (const s of sentences) {
        if (buf.length + s.length > 420 && buf.length > 0) {
          grouped.push(buf.trim());
          buf = s.trim();
        } else {
          buf = buf ? `${buf} ${s.trim()}` : s.trim();
        }
      }
      if (buf.trim()) grouped.push(buf.trim());
      if (grouped.length > 1) chunks = grouped;
    }

    const createdCustom: SavedCustomPodcastItem = {
      id: `cpod-${Date.now()}`,
      titleEn: customTitleInput.trim() || 'My Custom Podcast',
      paragraphs: chunks.map((en) => ({ en })),
      createdAt: Date.now(),
    };
    setCustomActivePodcast(createdCustom);
    const nextList = [
      createdCustom,
      ...savedCustomPodcastsList.filter(
        (c) => c.titleEn !== createdCustom.titleEn || c.paragraphs.map((p) => p.en).join('\n') !== raw
      ),
    ].slice(0, 25);
    persistSavedCustomPodcasts(nextList);
  }

  function handleDeleteSavedCustomPodcast(id: string) {
    const next = savedCustomPodcastsList.filter((c) => c.id !== id);
    persistSavedCustomPodcasts(next);
    if (customActivePodcast?.id === id) {
      setCustomActivePodcast(next[0] ?? null);
    }
  }

  async function handlePasteFromClipboard() {
    setCustomInputError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        setCustomRawText(text.trim());
      } else {
        setCustomInputError('الحافظة فارغة حالياً.');
      }
    } catch {
      setCustomInputError('يرجى لصق النص مباشرة داخل المربع (Ctrl+V أو مطولاً في الهاتف).');
    }
  }

  async function handleTranslateCustomPodcast() {
    if (!customActivePodcast || customActivePodcast.paragraphs.length === 0) return;
    setIsTranslatingCustom(true);
    setCustomTranslateError(null);
    try {
      const response = await fetch('/api/podcast/translate-paragraphs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paragraphs: customActivePodcast.paragraphs.map((p) => p.en),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        titleAr?: string;
        translations?: string[];
        error?: string;
      };
      if (!response.ok || !Array.isArray(data.translations)) {
        throw new Error(data.error || 'تعذر ترجمة النص للعربية حالياً.');
      }
      const updatedItem: SavedCustomPodcastItem = {
        ...customActivePodcast,
        titleAr: data.titleAr || customActivePodcast.titleAr,
        paragraphs: customActivePodcast.paragraphs.map((p, idx) => ({
          ...p,
          ar: data.translations?.[idx] || p.ar,
        })),
      };
      setCustomActivePodcast(updatedItem);
      const nextSaved = savedCustomPodcastsList.some((c) => c.id === updatedItem.id)
        ? savedCustomPodcastsList.map((c) => (c.id === updatedItem.id ? updatedItem : c))
        : [updatedItem, ...savedCustomPodcastsList].slice(0, 25);
      persistSavedCustomPodcasts(nextSaved);
    } catch (err) {
      setCustomTranslateError(
        err instanceof Error ? err.message : 'تعذر ترجمة الفقرات للعربية.'
      );
    } finally {
      setIsTranslatingCustom(false);
    }
  }

  return (
    <section className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      {/* Header & Sub-Tab Switcher inside المكتبة */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-black dark:text-white">
              المكتبة والبودكاست
            </h1>
            {sharedWords.length > 0 && (
              <span className="text-xs sm:text-sm font-bold text-blue-800 dark:text-sky-300 tabular-nums">
                · {sharedWords.length} كلمة في الرصيد
              </span>
            )}
          </div>
          <p className="mt-1.5 text-sm font-bold text-slate-700 dark:text-slate-300">
            بودكاست أجنبي، بودكاست المقالات المتزامنة، بودكاست النصوص الخاصة، وقصص إنجليزية مثيرة مع الترجمة ونسخ الكلمات والاختبار.
          </p>
        </div>

        {/* 3 Harmonious 3D Sub-tabs inside المكتبة */}
        <div
          role="tablist"
          aria-label="أقسام المكتبة"
          className="inline-flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/95 dark:bg-slate-800/80 p-1.5 self-start lg:self-auto shadow-inner"
        >
          <button
            type="button"
            role="tab"
            aria-selected={librarySubTab === 'foreign-podcast'}
            onClick={() => setLibrarySubTab('foreign-podcast')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl px-3.5 py-2 text-xs sm:text-sm font-extrabold transition-all cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5 ${
              librarySubTab === 'foreign-podcast'
                ? 'bg-rose-600 text-white border border-rose-500 border-b-4 border-b-rose-800 shadow-sm'
                : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 border-b-4 border-b-slate-300 dark:border-b-slate-700 hover:bg-rose-50/70 dark:hover:bg-slate-800'
            }`}
          >
            <Youtube className={`h-4 w-4 ${librarySubTab === 'foreign-podcast' ? 'text-white' : 'text-rose-600 dark:text-rose-400'}`} />
            <span>بودكاست أجنبي</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={librarySubTab === 'podcast'}
            onClick={() => setLibrarySubTab('podcast')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl px-3.5 py-2 text-xs sm:text-sm font-extrabold transition-all cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5 ${
              librarySubTab === 'podcast'
                ? 'bg-blue-600 text-white border border-blue-500 border-b-4 border-b-blue-800 shadow-sm'
                : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 border-b-4 border-b-slate-300 dark:border-b-slate-700 hover:bg-blue-50/70 dark:hover:bg-slate-800'
            }`}
          >
            <Headphones className={`h-4 w-4 ${librarySubTab === 'podcast' ? 'text-white' : 'text-blue-600 dark:text-sky-400'}`} />
            <span>بودكاست</span>
            {combinedPriorityWords.length > 0 && (
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums ${
                  librarySubTab === 'podcast'
                    ? 'bg-white/20 text-white'
                    : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                }`}
              >
                {combinedPriorityWords.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={librarySubTab === 'custom-podcast'}
            onClick={() => setLibrarySubTab('custom-podcast')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl px-3.5 py-2 text-xs sm:text-sm font-extrabold transition-all cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5 ${
              librarySubTab === 'custom-podcast'
                ? 'bg-emerald-600 text-white border border-emerald-500 border-b-4 border-b-emerald-800 shadow-sm'
                : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 border-b-4 border-b-slate-300 dark:border-b-slate-700 hover:bg-emerald-50/70 dark:hover:bg-slate-800'
            }`}
          >
            <Mic className={`h-4 w-4 ${librarySubTab === 'custom-podcast' ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`} />
            <span>بودكاست خاص</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={librarySubTab === 'stories'}
            onClick={() => setLibrarySubTab('stories')}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl px-3.5 py-2 text-xs sm:text-sm font-extrabold transition-all cursor-pointer whitespace-nowrap shrink-0 active:translate-y-0.5 ${
              librarySubTab === 'stories'
                ? 'bg-violet-600 text-white border border-violet-500 border-b-4 border-b-violet-800 shadow-sm'
                : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 border-b-4 border-b-slate-300 dark:border-b-slate-700 hover:bg-violet-50/70 dark:hover:bg-slate-800'
            }`}
          >
            <BookOpen className={`h-4 w-4 ${librarySubTab === 'stories' ? 'text-white' : 'text-violet-600 dark:text-violet-400'}`} />
            <span>قصص</span>
          </button>
        </div>
      </div>

      <SemanticColorLegend compact className="mb-5" />

      {/* TAB 1: بودكاست أجنبي (YouTube Video/Audio Extractor + Video-Synced Word Highlighting) */}
      {librarySubTab === 'foreign-podcast' && (
        <ForeignPodcastView
          selectedVoice={selectedVoice}
          existingWordsLower={existingWordsLower}
          onSaveExtractedWords={handleSaveForeignWords}
          onStudyAsFlashcards={onStudyAsFlashcards}
          onUseWordsInPodcast={handleUseForeignWordsInPodcast}
        />
      )}

      {/* TAB 4: قصص (Exciting English Stories + Word Copy/Translate + Story Translation + Bottom Quiz) */}
      {librarySubTab === 'stories' && (
        <StoriesView
          selectedVoice={selectedVoice}
          existingWordsLower={existingWordsLower}
          onSaveExtractedWords={handleSaveForeignWords}
          accountStorageKey={accountStorageKey}
          syncedSavedStories={savedStories}
          onSavedStoriesChange={onSavedStoriesChange}
        />
      )}

      {/* TAB 2: بودكاست (Large Cohesive Essay prioritizing User's Selected Words + Word-Synced Audio) */}
      {librarySubTab === 'podcast' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-2">
                <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white">
                  بودكاست المقال الذكي من كلماتك المختارة
                </h2>
                <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                  <span className="font-extrabold text-violet-800 dark:text-violet-300">الشرح: </span>
                  تُعطى كلماتك المختارة الأولوية القصوى في إنشاء مقال كبير مترابط من عدة فقرات، مع نطق صوتي متزامن يلوّن كل كلمة أثناء القراءة.
                </div>
              </div>
              <span className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2 text-xs font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums shrink-0 self-start sm:self-auto">
                {combinedPriorityWords.length} كلمة مختارة للأولوية
              </span>
            </div>

            {/* Selected Priority Words Chips */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-extrabold text-black dark:text-white">
                  الكلمات ذات الأولوية في البودكاست:
                </span>
                {combinedPriorityWords.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExtraPriorityWords([])}
                    className="min-h-[36px] px-2 text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    مسح الكلمات المختارة
                  </button>
                )}
              </div>

              {combinedPriorityWords.length === 0 ? (
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  لم تختر كلمات بعد — اختر كلمات من القائمة بالأسفل أو أرسل كلمات من تبويب «بودكاست أجنبي» أو أضف كلمة مخصصة.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2" dir="ltr">
                  {combinedPriorityWords.map((item) => (
                    <span
                      key={item.word.toLowerCase()}
                      className="inline-flex items-center gap-1.5 min-h-[36px] rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 px-3 py-1 text-xs sm:text-sm font-extrabold text-black dark:text-white shadow-2xs"
                    >
                      <span className="font-en">{item.word}</span>
                      {item.arabicMeaning && (
                        <span className="text-xs font-bold text-blue-800 dark:text-sky-300" dir="rtl">
                          ({item.arabicMeaning})
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => togglePriorityCandidate(item)}
                        aria-label={`إزالة ${item.word}`}
                        className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Quick Manual Word Add */}
              <form onSubmit={handleAddManualPriorityWord} className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  dir="ltr"
                  value={manualPriorityWord}
                  onChange={(e) => setManualPriorityWord(e.target.value)}
                  placeholder="Add a priority word (e.g. resilient)..."
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 font-en text-sm font-bold text-black dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/40 px-4 py-2 text-xs sm:text-sm font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/50 cursor-pointer shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  <span>إضافة كلمة</span>
                </button>
              </form>
            </div>

            {/* Word Picker Pool from Personal Words or المكتبة */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start gap-1">
                  <button
                    type="button"
                    onClick={() => setPickerSource('personal')}
                    className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                      pickerSource === 'personal'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-700 dark:text-slate-300 hover:text-black dark:hover:text-white'
                    }`}
                  >
                    من كلماتي الشخصية ({personalWords.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerSource('library')}
                    className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                      pickerSource === 'library'
                        ? 'bg-violet-600 text-white shadow-xs'
                        : 'text-slate-700 dark:text-slate-300 hover:text-black dark:hover:text-white'
                    }`}
                  >
                    من كلمات المكتبة ({sharedWords.length})
                  </button>
                </div>

                <div className="relative sm:w-64">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder="ابحث لاختيار كلمات..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 pe-3 ps-9 text-xs sm:text-sm font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {pickerPool.length > 0 ? (
                <div className="flex flex-wrap gap-2 max-h-44 overflow-y-auto rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 bg-slate-50/40 dark:bg-slate-950/30">
                  {pickerPool.map((cand) => {
                    const isSelected = combinedPriorityWords.some(
                      (c) => c.word.toLowerCase() === cand.word.toLowerCase()
                    );
                    return (
                      <button
                        key={`${cand.source}-${cand.word.toLowerCase()}`}
                        type="button"
                        onClick={() => togglePriorityCandidate(cand)}
                        className={`inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-black dark:text-white hover:border-blue-400'
                        }`}
                      >
                        {isSelected ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Plus className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        )}
                        <span dir="ltr" className="font-en">
                          {cand.word}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  لا توجد كلمات مطابقة في هذا المصدر حالياً.
                </p>
              )}
            </div>

            {/* Essay Size, Level, Topic & Generate Button */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label className="block text-xs font-extrabold text-black dark:text-white mb-1.5">
                  حجم المقال
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                  <button
                    type="button"
                    onClick={() => setPodcastLength('long')}
                    className={`min-h-[40px] rounded-lg py-1.5 text-xs font-extrabold cursor-pointer transition-colors ${
                      podcastLength === 'long'
                        ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-sky-300 shadow-xs'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    كبير (5 فقرات)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPodcastLength('medium')}
                    className={`min-h-[40px] rounded-lg py-1.5 text-xs font-extrabold cursor-pointer transition-colors ${
                      podcastLength === 'medium'
                        ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-sky-300 shadow-xs'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    متوسط (3 فقرات)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-black dark:text-white mb-1.5">
                  مستوى اللغة
                </label>
                <select
                  value={podcastLevel}
                  onChange={(e) => setPodcastLevel(e.target.value as DifficultyLevel)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs sm:text-sm font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none cursor-pointer"
                >
                  {(['beginner', 'intermediate', 'advanced'] as DifficultyLevel[]).map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {LEVEL_ARABIC_LABELS[lvl]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="podcast-topic-input"
                  className="block text-xs font-extrabold text-black dark:text-white mb-1.5"
                >
                  موضوع المقال (اختياري)
                </label>
                <input
                  id="podcast-topic-input"
                  type="text"
                  value={podcastTopic}
                  onChange={(e) => setPodcastTopic(e.target.value)}
                  placeholder="مثال: العمل، التقنية، رحلة..."
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-xs sm:text-sm font-bold text-black dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => void handleGeneratePodcastEssay()}
                  disabled={isGeneratingPodcast || combinedPriorityWords.length === 0}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-xs disabled:opacity-55 transition-colors cursor-pointer"
                >
                  {isGeneratingPodcast ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>جارٍ تأليف المقال...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>إنشاء مقال البودكاست</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {podcastError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs sm:text-sm font-medium text-rose-800 dark:text-rose-200"
              >
                <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>{podcastError}</span>
              </div>
            )}
          </div>

          {savedPodcastsList.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-extrabold text-black dark:text-white flex items-center gap-2">
                  <Clock className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                  <span>حلقات البودكاست المحفوظة للمراجعة لاحقاً ({savedPodcastsList.length})</span>
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {savedPodcastsList.map((pod) => {
                  const isActive = generatedPodcast?.id === pod.id;
                  return (
                    <div
                      key={pod.id}
                      onClick={() => setGeneratedPodcast(pod)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setGeneratedPodcast(pod);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      className={`rounded-xl border p-3 text-right transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                        isActive
                          ? 'border-blue-600 dark:border-sky-500 bg-blue-50/70 dark:bg-sky-950/35 ring-1 ring-blue-500/30'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 hover:border-blue-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p dir="ltr" className="font-en text-left text-xs sm:text-sm font-extrabold text-black dark:text-white truncate">
                            {pod.titleEn}
                          </p>
                          <p className="text-xs font-bold text-blue-800 dark:text-sky-300 truncate">
                            {pod.titleAr}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label={`حذف ${pod.titleEn}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSavedPodcast(pod.id);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        <span>{LEVEL_ARABIC_LABELS[pod.level]} · {pod.paragraphs.length} فقرات</span>
                        <span className={isActive ? 'text-blue-700 dark:text-sky-300 font-extrabold' : ''}>
                          {isActive ? 'مفتوح الآن' : 'فتح للمراجعة'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {generatedPodcast && (
            <PodcastSyncPlayer
              titleEn={generatedPodcast.titleEn}
              titleAr={generatedPodcast.titleAr}
              summaryAr={generatedPodcast.summaryAr}
              paragraphs={generatedPodcast.paragraphs}
              priorityWords={
                generatedPodcast.usedPriorityWords.length > 0
                  ? generatedPodcast.usedPriorityWords
                  : generatedPodcast.priorityWords
              }
              selectedVoice={selectedVoice}
              existingWordsLower={existingWordsLower}
              onSaveWord={(cand) => handleSaveForeignWords([cand], `بودكاست: ${generatedPodcast.titleAr || generatedPodcast.titleEn}`)}
            />
          )}
        </div>
      )}

      {/* TAB 3: بودكاست خاص (User Pastes Any Custom English Text -> Synchronized Word-by-Word Audio) */}
      {librarySubTab === 'custom-podcast' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-2">
                <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white">
                  بودكاست خاص — الصق نصك وحوّله لقراءة صوتية متزامنة
                </h2>
                <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                  <span className="font-extrabold text-violet-800 dark:text-violet-300">طريقة الاستخدام: </span>
                  الصق أي مقال أو قصة أو نص إنجليزي خاص بك وسيتم نطقه بصوت واضح مع تلوين كل كلمة لحظياً أثناء القراءة.
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handlePasteFromClipboard()}
                  className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/40 px-3.5 py-2 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/50 cursor-pointer"
                >
                  <ClipboardPaste className="h-4 w-4" />
                  <span>لصق من الحافظة</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCustomTitleInput('Building Daily Momentum');
                    setCustomRawText(
                      'Consistency is often underestimated when people start learning a new skill. Small daily habits create powerful momentum over weeks and months.\n\nWhen you read English aloud and listen carefully to every word, your brain connects spelling, sound, and meaning naturally. Even ten focused minutes every evening can transform your confidence.'
                    );
                    setCustomInputError(null);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/70 dark:bg-violet-950/30 px-3.5 py-2 text-xs font-extrabold text-violet-800 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/40 cursor-pointer"
                >
                  <FilePenLine className="h-4 w-4" />
                  <span>نص تجريبي</span>
                </button>

                {customRawText.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomRawText('');
                      setCustomActivePodcast(null);
                      setCustomInputError(null);
                      setCustomTranslateError(null);
                    }}
                    className="inline-flex items-center gap-1 min-h-[42px] rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2 text-xs font-extrabold text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>مسح</span>
                  </button>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="custom-podcast-title"
                className="block text-xs font-extrabold text-black dark:text-white mb-1.5"
              >
                عنوان البودكاست الخاص (اختياري)
              </label>
              <input
                id="custom-podcast-title"
                type="text"
                dir="ltr"
                value={customTitleInput}
                onChange={(e) => setCustomTitleInput(e.target.value)}
                placeholder="My Custom Podcast"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 font-en text-sm font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="custom-podcast-textarea"
                className="block text-xs font-extrabold text-black dark:text-white mb-1.5"
              >
                الصق النص الإنجليزي هنا:
              </label>
              <textarea
                id="custom-podcast-textarea"
                dir="ltr"
                rows={7}
                value={customRawText}
                onChange={(e) => {
                  setCustomRawText(e.target.value);
                  setCustomInputError(null);
                }}
                placeholder="Paste any English article, paragraph, story, or study notes here to turn it into a word-by-word synchronized audio podcast..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 font-en text-sm sm:text-base font-semibold leading-relaxed text-black dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-600 dark:text-slate-400">
                <span className="tabular-nums">
                  {customRawText.trim()
                    ? `${customRawText.trim().split(/\s+/).length} كلمة · ${customRawText.length} حرف`
                    : 'جاهز لاستقبال النص الإنجليزي'}
                </span>
                <span>افصل بين الفقرات بسطر فارغ لقراءة منظمة</span>
              </div>
            </div>

            {customInputError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs font-bold text-rose-800 dark:text-rose-200"
              >
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{customInputError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleBuildCustomPodcast}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-sm font-extrabold text-white shadow-xs transition-colors cursor-pointer"
              >
                <Headphones className="h-4 w-4" />
                <span>إنشاء وتشغيل البودكاست الخاص</span>
              </button>
            </div>
          </div>

          {savedCustomPodcastsList.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <h3 className="text-sm sm:text-base font-extrabold text-black dark:text-white flex items-center gap-2">
                <Clock className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>حلقاتي الخاصة المحفوظة للمراجعة لاحقاً ({savedCustomPodcastsList.length})</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {savedCustomPodcastsList.map((cpod) => {
                  const isActive = customActivePodcast?.id === cpod.id;
                  return (
                    <div
                      key={cpod.id}
                      onClick={() => setCustomActivePodcast(cpod)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setCustomActivePodcast(cpod);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      className={`rounded-xl border p-3 text-right transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                        isActive
                          ? 'border-emerald-600 dark:border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/35 ring-1 ring-emerald-500/30'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 hover:border-emerald-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p dir="ltr" className="font-en text-left text-xs sm:text-sm font-extrabold text-black dark:text-white truncate">
                            {cpod.titleEn}
                          </p>
                          {cpod.titleAr && (
                            <p className="text-xs font-bold text-blue-800 dark:text-sky-300 truncate">
                              {cpod.titleAr}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={`حذف ${cpod.titleEn}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSavedCustomPodcast(cpod.id);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        <span>{cpod.paragraphs.length} فقرات</span>
                        <span className={isActive ? 'text-emerald-700 dark:text-emerald-300 font-extrabold' : ''}>
                          {isActive ? 'مفتوح الآن' : 'فتح للمراجعة'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {customActivePodcast && (
            <PodcastSyncPlayer
              titleEn={customActivePodcast.titleEn}
              titleAr={customActivePodcast.titleAr}
              paragraphs={customActivePodcast.paragraphs}
              priorityWords={combinedPriorityWords.map((w) => w.word)}
              selectedVoice={selectedVoice}
              existingWordsLower={existingWordsLower}
              onSaveWord={(cand) => handleSaveForeignWords([cand], `بودكاست خاص: ${customActivePodcast.titleEn}`)}
              onRequestTranslateArabic={handleTranslateCustomPodcast}
              isTranslatingArabic={isTranslatingCustom}
              arabicTranslateError={customTranslateError}
            />
          )}
        </div>
      )}
    </section>
  );
}
