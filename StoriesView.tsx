import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  BookOpen,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Headphones,
  Languages,
  Loader2,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  TextSelect,
  Trash2,
  Trophy,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { CURATED_EXCITING_STORIES, EnglishStory } from '../data/storiesData';
import {
  DifficultyLevel,
  EnglishDialect,
  ExtractedWordCandidate,
  LEVEL_ARABIC_LABELS,
  POS_ARABIC_LABELS,
  VOICE_OPTIONS,
  VoiceName,
} from '../types/vocab';
import {
  SPEECH_RATE_STEPS,
  fetchCloudTtsAudio,
  getSpeechRateLabelAr,
  isCloudTtsInCooldown,
  speakEnglish,
  stopCurrentSpeech,
} from '../utils/audioPlayer';
import {
  ParsedParagraph,
  ParsedSentence,
  findWordIndexAtCharOffset,
  findWordIndexAtProgress,
  parseSentenceTokens,
  splitParagraphIntoPlayableSentences,
} from '../utils/podcastSync';
import {
  lookupWordSynchronously,
  translateAndInspectWord,
} from '../utils/wordTranslator';
import {
  generateStoryWithLocalAi,
  hasReadyLocalAi,
  shouldPreferLocalAiFirst,
} from '../utils/localAi';

interface StoriesViewProps {
  selectedVoice: VoiceName;
  existingWordsLower: Set<string>;
  onSaveExtractedWords: (candidates: ExtractedWordCandidate[], deckName: string) => number;
  accountStorageKey?: string;
  syncedSavedStories?: EnglishStory[];
  onSavedStoriesChange?: (nextStories: EnglishStory[]) => void;
}

interface WordLookupState {
  word: string;
  arabicMeaning: string;
  phonetic?: string;
  exampleEn?: string;
  exampleAr?: string;
  partOfSpeech?: ExtractedWordCandidate['partOfSpeech'];
  level?: DifficultyLevel;
  isLoading: boolean;
  error?: string | null;
}

const CUSTOM_STORIES_KEY = 'mufradat_custom_stories_v1';
const STORY_SCORES_KEY = 'mufradat_story_quiz_scores_v1';

const STORY_GENRES = [
  'غموض وتشويق',
  'خيال علمي وفضاء',
  'مغامرة وبقاء',
  'تحقيق وجريمة',
  'أسرار تاريخية',
];

function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function getStoriesStorageKey(accountStorageKey?: string): string {
  const clean = (accountStorageKey || '').trim().toLowerCase();
  return clean ? `${CUSTOM_STORIES_KEY}:${clean}` : CUSTOM_STORIES_KEY;
}

function loadCustomStories(storageKey: string): EnglishStory[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as EnglishStory[]) : [];
    }
    if (storageKey !== CUSTOM_STORIES_KEY) {
      const legacyRaw = localStorage.getItem(CUSTOM_STORIES_KEY);
      if (legacyRaw) {
        const legacyParsed = JSON.parse(legacyRaw);
        return Array.isArray(legacyParsed) ? (legacyParsed as EnglishStory[]) : [];
      }
    }
    return [];
  } catch {
    return [];
  }
}

function mergeSavedAndCuratedStories(savedStories: EnglishStory[]): EnglishStory[] {
  const map = new Map<string, EnglishStory>();
  for (const s of savedStories) {
    if (s && s.id) {
      map.set(s.id, { ...s, isSavedForLater: true });
    }
  }
  for (const c of CURATED_EXCITING_STORIES) {
    const savedVer = map.get(c.id);
    if (!savedVer) {
      map.set(c.id, c);
    }
  }
  return Array.from(map.values());
}

function loadStoryScores(): Record<string, { score: number; total: number }> {
  try {
    const raw = localStorage.getItem(STORY_SCORES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function StoriesView({
  selectedVoice,
  existingWordsLower,
  onSaveExtractedWords,
  accountStorageKey,
  syncedSavedStories,
  onSavedStoriesChange,
}: StoriesViewProps) {
  const storageKey = useMemo(
    () => getStoriesStorageKey(accountStorageKey),
    [accountStorageKey]
  );

  const [customStories, setCustomStories] = useState<EnglishStory[]>(() => {
    if (syncedSavedStories && syncedSavedStories.length > 0) {
      return syncedSavedStories;
    }
    return loadCustomStories(storageKey);
  });

  useEffect(() => {
    if (syncedSavedStories !== undefined) {
      if (syncedSavedStories.length > 0) {
        setCustomStories(syncedSavedStories);
      } else {
        setCustomStories(loadCustomStories(storageKey));
      }
    } else {
      setCustomStories(loadCustomStories(storageKey));
    }
  }, [storageKey, syncedSavedStories]);

  const persistSavedStories = useCallback(
    (next: EnglishStory[]) => {
      const capped = next.slice(0, 30);
      setCustomStories(capped);
      try {
        localStorage.setItem(storageKey, JSON.stringify(capped));
      } catch {
        // ignore quota
      }
      onSavedStoriesChange?.(capped);
    },
    [onSavedStoriesChange, storageKey]
  );

  const allStories = useMemo<EnglishStory[]>(
    () => mergeSavedAndCuratedStories(customStories),
    [customStories]
  );

  const [levelFilter, setLevelFilter] = useState<'all' | 'saved' | DifficultyLevel>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStoryId, setSelectedStoryId] = useState<string>(
    () => customStories[0]?.id || CURATED_EXCITING_STORIES[0]?.id || ''
  );

  // Story reading, translation & synchronized audio settings
  const [showFullTranslation, setShowFullTranslation] = useState<boolean>(true);
  const [interactionMode, setInteractionMode] = useState<'tap-word' | 'select-text'>('tap-word');
  const [speakOnWordTap, setSpeakOnWordTap] = useState<boolean>(true);
  const [voice, setVoice] = useState<VoiceName>(selectedVoice);
  const [dialect, setDialect] = useState<EnglishDialect>('us');
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [audioEngine, setAudioEngine] = useState<'ai' | 'browser'>('ai');
  const [autoScroll, setAutoScroll] = useState<boolean>(true);

  const [playbackStatus, setPlaybackStatus] = useState<'idle' | 'loading' | 'playing' | 'paused'>('idle');
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number>(0);
  const [activeWordIdx, setActiveWordIdx] = useState<number>(-1);
  const [playbackNotice, setPlaybackNotice] = useState<string | null>(null);

  // Word tap inspector + translation cache
  const [activeWordInfo, setActiveWordInfo] = useState<WordLookupState | null>(null);
  const wordCacheRef = useRef<Map<string, Omit<WordLookupState, 'isLoading'>>>(new Map());

  // Free text selection helper
  const [selectedFragment, setSelectedFragment] = useState<string>('');
  const [fragmentTranslation, setFragmentTranslation] = useState<string | null>(null);
  const [isTranslatingFragment, setIsTranslatingFragment] = useState(false);

  // Copy & Save visual confirmations
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  // Live paragraph translation helper (if needed)
  const [isTranslatingStory, setIsTranslatingStory] = useState(false);
  const [storyTranslateError, setStoryTranslateError] = useState<string | null>(null);

  // Generator modal/drawer state
  const [showGenerator, setShowGenerator] = useState(false);
  const [genTopic, setGenTopic] = useState('');
  const [genGenre, setGenGenre] = useState(STORY_GENRES[0]);
  const [genLevel, setGenLevel] = useState<DifficultyLevel>('intermediate');
  const [isGeneratingStory, setIsGeneratingStory] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  // Quiz state (scoped per story)
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [storyScores, setStoryScores] = useState<Record<string, { score: number; total: number }>>(
    () => loadStoryScores()
  );

  const quizSectionRef = useRef<HTMLDivElement | null>(null);

  // Refs for smooth 60fps word-by-word sync
  const runTokenRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const ttsCacheRef = useRef<Map<string, string>>(new Map());
  const inFlightTtsRef = useRef<Map<string, Promise<string>>>(new Map());
  const sentenceRefs = useRef<Map<number, HTMLSpanElement>>(new Map());
  const speechRateRef = useRef(speechRate);
  const voiceRef = useRef(voice);
  const dialectRef = useRef(dialect);
  const engineRef = useRef(audioEngine);
  const playbackStatusRef = useRef(playbackStatus);

  useEffect(() => {
    setVoice(selectedVoice);
  }, [selectedVoice]);

  useEffect(() => {
    speechRateRef.current = speechRate;
    if (audioRef.current) {
      const isServerSlow = speechRate < 0.7;
      audioRef.current.playbackRate = isServerSlow ? Math.max(0.75, speechRate / 0.8) : speechRate;
    }
  }, [speechRate]);

  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);

  useEffect(() => {
    dialectRef.current = dialect;
  }, [dialect]);

  useEffect(() => {
    engineRef.current = audioEngine;
  }, [audioEngine]);

  useEffect(() => {
    playbackStatusRef.current = playbackStatus;
  }, [playbackStatus]);

  const filteredStories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allStories.filter((story) => {
      if (levelFilter === 'saved') {
        const isSaved =
          story.isCustomGenerated ||
          story.isSavedForLater ||
          customStories.some((cs) => cs.id === story.id);
        if (!isSaved) return false;
      } else if (levelFilter !== 'all' && story.level !== levelFilter) {
        return false;
      }
      if (!q) return true;
      return (
        story.titleEn.toLowerCase().includes(q) ||
        story.titleAr.toLowerCase().includes(q) ||
        story.genreAr.toLowerCase().includes(q)
      );
    });
  }, [allStories, customStories, levelFilter, searchQuery]);

  const activeStory = useMemo<EnglishStory>(
    () =>
      allStories.find((s) => s.id === selectedStoryId) ||
      filteredStories[0] ||
      allStories[0],
    [allStories, filteredStories, selectedStoryId]
  );

  const vocabLookupMap = useMemo(() => {
    const map = new Map<string, ExtractedWordCandidate>();
    if (!activeStory) return map;
    for (const item of activeStory.vocabulary) {
      map.set(item.word.toLowerCase(), item);
    }
    return map;
  }, [activeStory]);

  const prioritySet = useMemo(() => {
    const set = new Set<string>();
    if (!activeStory) return set;
    for (const item of activeStory.vocabulary) {
      for (const part of item.word.toLowerCase().split(/\s+/)) {
        const cleaned = part.replace(/[^a-z0-9'-]/g, '');
        if (cleaned.length >= 2) set.add(cleaned);
      }
    }
    return set;
  }, [activeStory]);

  const { parsedParagraphs, allSentences, totalWordsCount } = useMemo(() => {
    const pList: ParsedParagraph[] = [];
    const sList: ParsedSentence[] = [];
    if (!activeStory) {
      return { parsedParagraphs: pList, allSentences: sList, totalWordsCount: 0 };
    }

    let globalCounter = 0;
    let wordsSum = 0;

    activeStory.paragraphs.forEach((p, pIdx) => {
      const sentenceStrings = splitParagraphIntoPlayableSentences(p.en);
      const parsedSentences = sentenceStrings.map((sText) => {
        const parsed = parseSentenceTokens(sText, prioritySet, globalCounter++, pIdx);
        wordsSum += parsed.wordCount;
        sList.push(parsed);
        return parsed;
      });
      if (parsedSentences.length > 0) {
        pList.push({
          paragraphIndex: pIdx,
          ar: p.ar,
          sentences: parsedSentences,
        });
      }
    });

    return {
      parsedParagraphs: pList,
      allSentences: sList,
      totalWordsCount: wordsSum,
    };
  }, [activeStory, prioritySet]);

  const clearTimersAndAudio = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (fallbackTimerRef.current !== null) {
      window.clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    stopCurrentSpeech();
  }, []);

  const stopStorySync = useCallback(() => {
    runTokenRef.current += 1;
    clearTimersAndAudio();
    setPlaybackStatus('idle');
    setActiveWordIdx(-1);
    setPlaybackNotice(null);
  }, [clearTimersAndAudio]);

  // Reset per-story interactive states when switching story
  useEffect(() => {
    stopStorySync();
    setActiveSentenceIdx(0);
    ttsCacheRef.current.clear();
    setActiveWordInfo(null);
    setSelectedFragment('');
    setFragmentTranslation(null);
    setStoryTranslateError(null);
    setQuizAnswers({});
  }, [activeStory?.id, stopStorySync]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      clearTimersAndAudio();
    };
  }, [clearTimersAndAudio]);

  // Auto-scroll active sentence smoothly into view
  useEffect(() => {
    if (!autoScroll || (playbackStatus !== 'playing' && playbackStatus !== 'loading')) return;
    const el = sentenceRefs.current.get(activeSentenceIdx);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeSentenceIdx, autoScroll, playbackStatus]);

  const fetchSentenceAudio = useCallback(async (sentenceText: string): Promise<string> => {
    const key = `${voiceRef.current}::${dialectRef.current}::${sentenceText}`;
    const cached = ttsCacheRef.current.get(key);
    if (cached) return cached;

    const existingPromise = inFlightTtsRef.current.get(key);
    if (existingPromise) return existingPromise;

    const reqPromise = (async () => {
      const dataUrl = await fetchCloudTtsAudio({
        text: sentenceText,
        voice: voiceRef.current,
        dialect: dialectRef.current,
        language: 'en',
        slow: false,
      });
      ttsCacheRef.current.set(key, dataUrl);
      return dataUrl;
    })();

    inFlightTtsRef.current.set(key, reqPromise);
    try {
      return await reqPromise;
    } finally {
      inFlightTtsRef.current.delete(key);
    }
  }, []);

  const playWithBrowserSpeech = useCallback(
    (sentence: ParsedSentence, token: number): Promise<'completed' | 'aborted'> => {
      return new Promise((resolve) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          resolve('aborted');
          return;
        }

        const utterance = new SpeechSynthesisUtterance(sentence.text);
        const targetLang = dialectRef.current === 'uk' ? 'en-GB' : 'en-US';
        utterance.lang = targetLang;
        const voices = window.speechSynthesis.getVoices?.() || [];
        const scoreVoice = (v: SpeechSynthesisVoice): number => {
          const langLower = v.lang.toLowerCase();
          if (!langLower.startsWith('en')) return -100;
          let s = langLower === targetLang.toLowerCase() ? 30 : 10;
          const n = v.name.toLowerCase();
          if (n.includes('natural') || n.includes('neural')) s += 40;
          if (n.includes('online')) s += 25;
          if (n.includes('google') || n.includes('microsoft') || n.includes('apple') || n.includes('samantha') || n.includes('daniel') || n.includes('serena')) s += 20;
          if (n.includes('espeak') || n.includes('festival')) s -= 60;
          return s;
        };
        const matched = [...voices]
          .filter((v) => v.lang.toLowerCase().startsWith('en'))
          .sort((a, b) => scoreVoice(b) - scoreVoice(a))[0];
        if (matched) utterance.voice = matched;
        utterance.rate = Math.max(0.55, Math.min(1.2, speechRateRef.current * 0.88));

        let settled = false;
        let receivedNativeBoundary = false;
        const startedAtMs = performance.now();
        const estDurationMs = Math.max(
          900,
          (sentence.wordCount / (2.55 * Math.max(0.5, speechRateRef.current))) * 1000
        );

        const cleanup = () => {
          if (fallbackTimerRef.current !== null) {
            window.clearInterval(fallbackTimerRef.current);
            fallbackTimerRef.current = null;
          }
        };

        const finish = (result: 'completed' | 'aborted') => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(result);
        };

        setActiveWordIdx(0);
        fallbackTimerRef.current = window.setInterval(() => {
          if (token !== runTokenRef.current) {
            finish('aborted');
            return;
          }
          if (receivedNativeBoundary || playbackStatusRef.current === 'paused') return;
          const elapsed = performance.now() - startedAtMs;
          const progress = Math.min(0.98, elapsed / estDurationMs);
          const idx = findWordIndexAtProgress(sentence.intervals, progress);
          if (idx >= 0) setActiveWordIdx(idx);
        }, 65);

        utterance.onboundary = (event) => {
          if (token !== runTokenRef.current) return;
          if (event.name === 'word' || typeof event.charIndex === 'number') {
            receivedNativeBoundary = true;
            const idx = findWordIndexAtCharOffset(sentence.tokens, event.charIndex);
            if (idx >= 0) setActiveWordIdx(idx);
          }
        };

        utterance.onend = () => {
          finish(token === runTokenRef.current ? 'completed' : 'aborted');
        };

        utterance.onerror = () => {
          finish(token === runTokenRef.current ? 'completed' : 'aborted');
        };

        setPlaybackStatus('playing');
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        window.speechSynthesis.speak(utterance);
      });
    },
    []
  );

  const playWithAiAudio = useCallback(
    async (
      sentence: ParsedSentence,
      token: number
    ): Promise<'completed' | 'fallback_browser' | 'aborted'> => {
      if (isCloudTtsInCooldown()) {
        return 'fallback_browser';
      }
      setPlaybackStatus('loading');
      let dataUrl: string;
      try {
        dataUrl = await fetchSentenceAudio(sentence.text);
      } catch {
        return token === runTokenRef.current ? 'fallback_browser' : 'aborted';
      }

      if (token !== runTokenRef.current) return 'aborted';

      return await new Promise((resolve) => {
        const audio = new Audio(dataUrl);
        audio.playbackRate = speechRateRef.current;
        audioRef.current = audio;

        let settled = false;
        const stopSyncLoop = () => {
          if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
        };

        const finish = (outcome: 'completed' | 'fallback_browser' | 'aborted') => {
          if (settled) return;
          settled = true;
          stopSyncLoop();
          if (audioRef.current === audio) audioRef.current = null;
          resolve(outcome);
        };

        const syncFrame = () => {
          if (token !== runTokenRef.current || settled) return;
          if (!audio.paused && audio.duration > 0 && Number.isFinite(audio.duration)) {
            const progress = audio.currentTime / audio.duration;
            const idx = findWordIndexAtProgress(sentence.intervals, progress);
            if (idx >= 0) setActiveWordIdx(idx);
          }
          rafRef.current = requestAnimationFrame(syncFrame);
        };

        audio.onended = () => {
          finish(token === runTokenRef.current ? 'completed' : 'aborted');
        };
        audio.onerror = () => {
          finish(token === runTokenRef.current ? 'fallback_browser' : 'aborted');
        };

        audio
          .play()
          .then(() => {
            if (token !== runTokenRef.current) {
              audio.pause();
              finish('aborted');
              return;
            }
            setPlaybackStatus('playing');
            setActiveWordIdx(0);
            rafRef.current = requestAnimationFrame(syncFrame);
          })
          .catch(() => {
            finish(token === runTokenRef.current ? 'fallback_browser' : 'aborted');
          });
      });
    },
    [fetchSentenceAudio]
  );

  const playFromSentence = useCallback(
    async (startIndex: number) => {
      if (allSentences.length === 0) return;
      const safeStart = Math.max(0, Math.min(startIndex, allSentences.length - 1));

      runTokenRef.current += 1;
      const token = runTokenRef.current;
      clearTimersAndAudio();
      setPlaybackNotice(null);

      for (let i = safeStart; i < allSentences.length; i++) {
        if (token !== runTokenRef.current) return;
        const sentence = allSentences[i];
        setActiveSentenceIdx(i);
        setActiveWordIdx(0);

        if (engineRef.current === 'ai') {
          const outcome = await playWithAiAudio(sentence, token);
          if (outcome === 'aborted' || token !== runTokenRef.current) return;
          if (outcome === 'fallback_browser') {
            setPlaybackNotice(
              'تم التحويل تلقائياً لصوت المتصفح المباشر لضمان استمرار التزامن مع الكلمات.'
            );
            const browserOutcome = await playWithBrowserSpeech(sentence, token);
            if (browserOutcome === 'aborted' || token !== runTokenRef.current) return;
          }
        } else {
          const browserOutcome = await playWithBrowserSpeech(sentence, token);
          if (browserOutcome === 'aborted' || token !== runTokenRef.current) return;
        }

        if (i < allSentences.length - 1 && token === runTokenRef.current) {
          await new Promise<void>((r) => window.setTimeout(r, 180));
        }
      }

      if (token === runTokenRef.current) {
        setPlaybackStatus('idle');
        setActiveWordIdx(-1);
        setActiveSentenceIdx(0);
      }
    },
    [allSentences, clearTimersAndAudio, playWithAiAudio, playWithBrowserSpeech]
  );

  const handleTogglePlayPause = () => {
    if (playbackStatus === 'playing') {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setPlaybackStatus('paused');
        return;
      }
      if (
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        window.speechSynthesis.speaking
      ) {
        window.speechSynthesis.pause();
        setPlaybackStatus('paused');
        return;
      }
      setPlaybackStatus('paused');
      return;
    }

    if (playbackStatus === 'paused') {
      if (audioRef.current && audioRef.current.paused && audioRef.current.src) {
        audioRef.current
          .play()
          .then(() => setPlaybackStatus('playing'))
          .catch(() => void playFromSentence(activeSentenceIdx));
        return;
      }
      if (
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        window.speechSynthesis.paused
      ) {
        window.speechSynthesis.resume();
        setPlaybackStatus('playing');
        return;
      }
      void playFromSentence(activeSentenceIdx);
      return;
    }

    void playFromSentence(activeSentenceIdx);
  };

  const triggerCopyFeedback = useCallback(async (text: string, id: string) => {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    }
  }, []);

  const showSavedMessage = useCallback((msg: string) => {
    setSavedToast(msg);
    window.setTimeout(() => {
      setSavedToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  const handleInspectWord = useCallback(
    async (rawToken: string, sentenceIdx?: number, wordIdx?: number) => {
      const cleaned = rawToken.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9'-]+$/g, '').trim();
      if (!cleaned || cleaned.length < 1) return;

      // Gently pause ongoing synchronized story reading so single word pronunciation is crisp
      if (playbackStatus === 'playing' || playbackStatus === 'loading') {
        runTokenRef.current += 1;
        clearTimersAndAudio();
        setPlaybackStatus('idle');
      }
      if (typeof sentenceIdx === 'number') setActiveSentenceIdx(sentenceIdx);
      if (typeof wordIdx === 'number') setActiveWordIdx(wordIdx);

      if (speakOnWordTap) {
        void speakEnglish({
          text: cleaned,
          voice: voiceRef.current,
          dialect: dialectRef.current,
          rate: Math.min(1.0, speechRateRef.current),
        });
      }

      const lower = cleaned.toLowerCase();
      const curated = vocabLookupMap.get(lower);
      if (curated) {
        setActiveWordInfo({
          word: curated.word,
          arabicMeaning: curated.arabicMeaning,
          phonetic: curated.phonetic,
          exampleEn: curated.exampleEn,
          exampleAr: curated.exampleAr,
          partOfSpeech: curated.partOfSpeech,
          level: curated.level,
          isLoading: false,
          error: null,
        });
        return;
      }

      const cached = wordCacheRef.current.get(lower);
      if (cached) {
        setActiveWordInfo({ ...cached, isLoading: false, error: null });
        return;
      }

      const offlineHit = lookupWordSynchronously(cleaned);
      if (offlineHit) {
        const resolvedOffline: Omit<WordLookupState, 'isLoading'> = {
          word: offlineHit.word,
          arabicMeaning: offlineHit.arabicMeaning,
          phonetic: offlineHit.phonetic,
          exampleEn: offlineHit.exampleEn,
          exampleAr: offlineHit.exampleAr,
          partOfSpeech: offlineHit.partOfSpeech,
          level: offlineHit.level,
          error: null,
        };
        wordCacheRef.current.set(lower, resolvedOffline);
        setActiveWordInfo({ ...resolvedOffline, isLoading: false });
        return;
      }

      setActiveWordInfo({
        word: cleaned,
        arabicMeaning: '',
        isLoading: true,
        error: null,
      });

      try {
        const inspected = await translateAndInspectWord(
          cleaned,
          activeStory?.level || 'intermediate'
        );
        const resolved: Omit<WordLookupState, 'isLoading'> = {
          word: inspected.word || cleaned,
          arabicMeaning: inspected.arabicMeaning || '—',
          phonetic: inspected.phonetic,
          exampleEn: inspected.exampleEn,
          exampleAr: inspected.exampleAr,
          partOfSpeech: inspected.partOfSpeech || 'other',
          level: inspected.level || activeStory?.level || 'intermediate',
          error: null,
        };
        wordCacheRef.current.set(lower, resolved);
        setActiveWordInfo((prev) =>
          prev && prev.word.toLowerCase() === lower ? { ...resolved, isLoading: false } : prev
        );
      } catch (err) {
        setActiveWordInfo((prev) =>
          prev && prev.word.toLowerCase() === lower
            ? {
                ...prev,
                isLoading: false,
                error: err instanceof Error ? err.message : 'تعذر ترجمة هذه الكلمة حالياً.',
              }
            : prev
        );
      }
    },
    [activeStory?.level, clearTimersAndAudio, playbackStatus, speakOnWordTap, vocabLookupMap]
  );

  const handleCaptureSelection = useCallback(() => {
    if (interactionMode !== 'select-text' || typeof window === 'undefined') return;
    const sel = window.getSelection()?.toString().replace(/\s+/g, ' ').trim() || '';
    if (sel.length >= 2) {
      setSelectedFragment(sel);
      setFragmentTranslation(null);
    }
  }, [interactionMode]);

  const handleTranslateSelectedFragment = useCallback(async () => {
    if (!selectedFragment.trim()) return;
    setIsTranslatingFragment(true);
    setFragmentTranslation(null);
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: selectedFragment.trim(),
          direction: 'en-ar',
          specialty: 'general',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        translatedText?: string;
        error?: string;
      };
      if (!res.ok || !data.translatedText) {
        throw new Error(data.error || 'تعذر ترجمة النص المحدد.');
      }
      setFragmentTranslation(data.translatedText.trim());
    } catch (err) {
      setFragmentTranslation(
        err instanceof Error ? err.message : 'تعذر ترجمة النص المحدد حالياً.'
      );
    } finally {
      setIsTranslatingFragment(false);
    }
  }, [selectedFragment]);

  const handleToggleFullStoryTranslation = async () => {
    if (!activeStory) return;
    const nextShow = !showFullTranslation;
    setShowFullTranslation(nextShow);

    if (!nextShow) return;
    const missingAnyAr = activeStory.paragraphs.some((p) => !p.ar || !p.ar.trim());
    if (!missingAnyAr) return;

    setIsTranslatingStory(true);
    setStoryTranslateError(null);
    try {
      const res = await fetch('/api/podcast/translate-paragraphs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paragraphs: activeStory.paragraphs.map((p) => p.en),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        translations?: string[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.translations)) {
        throw new Error(data.error || 'تعذر ترجمة القصة حالياً.');
      }
      if (customStories.some((s) => s.id === activeStory.id)) {
        const updated = customStories.map((s) =>
          s.id === activeStory.id
            ? {
                ...s,
                paragraphs: s.paragraphs.map((p, idx) => ({
                  ...p,
                  ar: data.translations?.[idx] || p.ar,
                })),
              }
            : s
        );
        persistSavedStories(updated);
      }
    } catch (err) {
      setStoryTranslateError(
        err instanceof Error ? err.message : 'تعذر ترجمة القصة للعربية.'
      );
    } finally {
      setIsTranslatingStory(false);
    }
  };

  const handleSaveInspectedWord = () => {
    if (!activeWordInfo || activeWordInfo.isLoading) return;
    const candidate: ExtractedWordCandidate = {
      word: activeWordInfo.word,
      arabicMeaning: activeWordInfo.arabicMeaning || 'كلمة من القصة',
      partOfSpeech: activeWordInfo.partOfSpeech || 'other',
      phonetic: activeWordInfo.phonetic || `/${activeWordInfo.word.toLowerCase()}/`,
      exampleEn:
        activeWordInfo.exampleEn ||
        activeStory?.paragraphs[0]?.en ||
        `Word from story: ${activeWordInfo.word}`,
      exampleAr:
        activeWordInfo.exampleAr ||
        activeStory?.paragraphs[0]?.ar ||
        activeWordInfo.arabicMeaning,
      level: activeWordInfo.level || activeStory?.level || 'intermediate',
    };
    const added = onSaveExtractedWords([candidate], `قصص: ${activeStory?.titleAr || 'المكتبة'}`);
    showSavedMessage(
      added > 0
        ? `تم حفظ «${candidate.word}» في قائمتك!`
        : `«${candidate.word}» موجودة بالفعل في قائمتك.`
    );
  };

  const handleSaveAllStoryWords = () => {
    if (!activeStory || activeStory.vocabulary.length === 0) return;
    const added = onSaveExtractedWords(
      activeStory.vocabulary,
      `قصص: ${activeStory.titleAr}`
    );
    showSavedMessage(
      added > 0
        ? `تمت إضافة ${added} كلمة جديدة من القصة إلى قائمتك!`
        : 'جميع كلمات هذه القصة محفوظة بالفعل في قائمتك.'
    );
  };

  const handleGenerateCustomStory = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenError(null);
    setIsGeneratingStory(true);
    try {
      let generatedStory: EnglishStory | null = null;
      const preferLocal =
        shouldPreferLocalAiFirst() || (typeof navigator !== 'undefined' && !navigator.onLine);

      if (preferLocal && hasReadyLocalAi()) {
        try {
          generatedStory = await generateStoryWithLocalAi({
            topic: genTopic.trim(),
            genre: genGenre,
            level: genLevel,
          });
        } catch {
          generatedStory = null;
        }
      }

      if (!generatedStory) {
        try {
          const res = await fetch('/api/stories/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              topic: genTopic.trim(),
              genre: genGenre,
              level: genLevel,
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            story?: EnglishStory;
            error?: string;
          };
          if (!res.ok || !data.story) {
            throw new Error(data.error || 'تعذر إنشاء القصة حالياً.');
          }
          generatedStory = data.story;
        } catch (cloudErr) {
          if (hasReadyLocalAi()) {
            generatedStory = await generateStoryWithLocalAi({
              topic: genTopic.trim(),
              genre: genGenre,
              level: genLevel,
            });
          } else {
            throw cloudErr;
          }
        }
      }

      const storyToSave: EnglishStory = {
        ...generatedStory,
        isCustomGenerated: true,
        isSavedForLater: true,
        createdAt: Date.now(),
      };
      const nextCustom = [
        storyToSave,
        ...customStories.filter((s) => s.id !== storyToSave.id),
      ].slice(0, 30);
      persistSavedStories(nextCustom);
      setSelectedStoryId(storyToSave.id);
      setShowGenerator(false);
      setGenTopic('');
      setShowFullTranslation(true);
      showSavedMessage('تم حفظ القصة الجديدة في «قصصي المحفوظة والمولّدة» للمراجعة لاحقاً!');
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'حدث خطأ أثناء توليد القصة.');
    } finally {
      setIsGeneratingStory(false);
    }
  };

  const handleToggleSaveStoryForReview = (story: EnglishStory) => {
    const exists = customStories.some((s) => s.id === story.id);
    if (exists) {
      const next = customStories.filter((s) => s.id !== story.id);
      persistSavedStories(next);
      showSavedMessage('تمت إزالة القصة من المحفوظات.');
    } else {
      const savedEntry: EnglishStory = {
        ...story,
        isSavedForLater: true,
        createdAt: Date.now(),
      };
      const next = [savedEntry, ...customStories].slice(0, 30);
      persistSavedStories(next);
      showSavedMessage('تم حفظ القصة في «قصصي المحفوظة والمولّدة» للمراجعة لاحقاً!');
    }
  };

  const handleDeleteSavedStory = (storyId: string) => {
    const next = customStories.filter((s) => s.id !== storyId);
    persistSavedStories(next);
    if (selectedStoryId === storyId) {
      setSelectedStoryId(next[0]?.id || CURATED_EXCITING_STORIES[0]?.id || '');
    }
    showSavedMessage('تم حذف القصة من المحفوظات.');
  };

  const handleAnswerQuestion = (questionId: string, optionId: string) => {
    if (!activeStory) return;
    setQuizAnswers((prev) => {
      if (prev[questionId]) return prev;
      const updated = { ...prev, [questionId]: optionId };
      const totalQuestions = activeStory.quiz.length;
      if (Object.keys(updated).length === totalQuestions && totalQuestions > 0) {
        const correctTotal = activeStory.quiz.filter(
          (q) => updated[q.id] === q.correctOptionId
        ).length;
        setStoryScores((prevScores) => {
          const nextScores = {
            ...prevScores,
            [activeStory.id]: { score: correctTotal, total: totalQuestions },
          };
          try {
            localStorage.setItem(STORY_SCORES_KEY, JSON.stringify(nextScores));
          } catch {
            // ignore
          }
          return nextScores;
        });
      }
      return updated;
    });
  };

  const quizStats = useMemo(() => {
    if (!activeStory) return { answered: 0, correct: 0, total: 0, pct: 0 };
    const total = activeStory.quiz.length;
    const answered = activeStory.quiz.filter((q) => Boolean(quizAnswers[q.id])).length;
    const correct = activeStory.quiz.filter(
      (q) => quizAnswers[q.id] === q.correctOptionId
    ).length;
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
    return { answered, correct, total, pct };
  }, [activeStory, quizAnswers]);

  const handleSelectNextStory = () => {
    if (allStories.length === 0) return;
    const idx = allStories.findIndex((s) => s.id === activeStory?.id);
    const next = allStories[(idx + 1) % allStories.length];
    if (next) {
      setSelectedStoryId(next.id);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  if (!activeStory) {
    return null;
  }

  const fullEnglishStoryText = `${activeStory.titleEn}\n\n${activeStory.paragraphs
    .map((p) => p.en)
    .join('\n\n')}`;

  const allVocabCopyText = activeStory.vocabulary
    .map((v) => `${v.word} — ${v.arabicMeaning}`)
    .join('\n');

  const progressPercent =
    allSentences.length > 0
      ? Math.round(
          ((activeSentenceIdx + (playbackStatus === 'idle' && activeWordIdx === -1 ? 0 : 1)) /
            allSentences.length) *
            100
        )
      : 0;

  return (
    <div className="space-y-6">
      {/* Top Story Library Bar: Filter + Search + AI Story Generator Toggle */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-violet-700 dark:text-violet-400 shrink-0" />
              <span>قصص إنجليزية مثيرة — قراءة صوتية متزامنة ونسخ وترجمة واختبار</span>
            </h2>
            <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
              <span className="font-extrabold text-violet-800 dark:text-violet-300">طريقة الاستخدام: </span>
              شغّل القراءة الصوتية المتزامنة لمتابعة تلوين كل كلمة لحظياً أثناء النطق، أو اضغط على أي كلمة لنسخها وترجمتها وحفظها، ثم حل الاختبار بالأسفل.
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowGenerator((prev) => !prev)}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-700 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-xs transition-colors cursor-pointer shrink-0 self-start lg:self-auto"
          >
            <Sparkles className="h-4 w-4" />
            <span>{showGenerator ? 'إغلاق مولّد القصص' : 'توليد قصة مثيرة جديدة'}</span>
          </button>
        </div>

        {/* Optional Custom Exciting Story Generator */}
        {showGenerator && (
          <form
            onSubmit={(e) => void handleGenerateCustomStory(e)}
            className="rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/55 dark:bg-violet-950/25 p-4 space-y-3"
          >
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-extrabold text-black dark:text-white mb-1.5">
                  نوع الإثارة
                </label>
                <select
                  value={genGenre}
                  onChange={(e) => setGenGenre(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-bold text-black dark:text-white focus:border-violet-600 focus:outline-none cursor-pointer"
                >
                  {STORY_GENRES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-black dark:text-white mb-1.5">
                  مستوى اللغة
                </label>
                <select
                  value={genLevel}
                  onChange={(e) => setGenLevel(e.target.value as DifficultyLevel)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-bold text-black dark:text-white focus:border-violet-600 focus:outline-none cursor-pointer"
                >
                  {(['beginner', 'intermediate', 'advanced'] as DifficultyLevel[]).map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {LEVEL_ARABIC_LABELS[lvl]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-black dark:text-white mb-1.5">
                  فكرة أو موضوع القصة (اختياري)
                </label>
                <input
                  type="text"
                  value={genTopic}
                  onChange={(e) => setGenTopic(e.target.value)}
                  placeholder="مثال: رسالة غامضة في مطار لندن..."
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-bold text-black dark:text-white placeholder:text-slate-400 focus:border-violet-600 focus:outline-none"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={isGeneratingStory}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs sm:text-sm font-extrabold text-white disabled:opacity-60 cursor-pointer"
                >
                  {isGeneratingStory ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>جارٍ كتابة القصة...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>أنشئ القصة والاختبار</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {genError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-400"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{genError}</span>
              </div>
            )}
          </form>
        )}

        {/* Filter & Search Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start">
            {(
              [
                {
                  id: 'all',
                  label: 'كل المستويات',
                  activeCls: 'bg-slate-900 dark:bg-white text-white dark:text-slate-950',
                },
                {
                  id: 'saved',
                  label: `قصصي المحفوظة (${customStories.length})`,
                  activeCls: 'bg-amber-600 text-white',
                },
                { id: 'beginner', label: 'مبتدئ', activeCls: 'bg-emerald-600 text-white' },
                { id: 'intermediate', label: 'متوسط', activeCls: 'bg-blue-600 text-white' },
                { id: 'advanced', label: 'متقدم', activeCls: 'bg-violet-600 text-white' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setLevelFilter(btn.id)}
                className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                  levelFilter === btn.id
                    ? `${btn.activeCls} shadow-xs`
                    : 'text-slate-700 dark:text-slate-300 hover:text-black dark:hover:text-white'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="relative sm:w-72">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن قصة أو نوع تشويق..."
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 pe-3 ps-9 text-xs sm:text-sm font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        {/* Stories Grid Selector */}
        {filteredStories.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-6 text-center text-sm font-bold text-slate-600 dark:text-slate-400">
            {levelFilter === 'saved'
              ? 'لا توجد قصص محفوظة أو مولّدة بعد — اضغط «توليد قصة مثيرة جديدة» أو احفظ أي قصة للمراجعة لاحقاً.'
              : 'لا توجد قصص مطابقة للبحث الحالي.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredStories.map((story) => {
              const isSelected = story.id === activeStory.id;
              const isInSavedList = customStories.some((cs) => cs.id === story.id);
              const pastScore = storyScores[story.id];
              return (
                <div
                  key={story.id}
                  onClick={() => setSelectedStoryId(story.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedStoryId(story.id);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  className={`text-right rounded-2xl border p-4 transition-all cursor-pointer flex flex-col justify-between gap-2.5 min-h-[120px] ${
                    isSelected
                      ? 'border-blue-600 dark:border-sky-500 bg-blue-50/55 dark:bg-sky-950/35 shadow-sm ring-1 ring-blue-500/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-300 dark:hover:border-sky-700'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-400">
                        <span className="text-violet-800 dark:text-violet-300">{story.genreAr}</span>
                        <span aria-hidden="true">·</span>
                        <span>{LEVEL_ARABIC_LABELS[story.level]}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{story.quiz.length} أسئلة</span>
                        {(story.isCustomGenerated || isInSavedList) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 dark:text-emerald-300">
                              {story.isCustomGenerated ? 'مولدة ومحفوظة' : 'محفوظة للمراجعة'}
                            </span>
                          </>
                        )}
                      </div>

                      {isInSavedList && (
                        <button
                          type="button"
                          aria-label={`حذف قصة ${story.titleAr}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSavedStory(story.id);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <h3
                      dir="ltr"
                      className="font-en text-left text-sm sm:text-base font-extrabold text-black dark:text-white leading-snug"
                    >
                      {story.titleEn}
                    </h3>
                    <p className="text-xs sm:text-sm font-extrabold text-blue-800 dark:text-sky-300">
                      {story.titleAr}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 text-xs font-bold border-t border-slate-100 dark:border-slate-800/80">
                    {pastScore ? (
                      <span className="text-emerald-700 dark:text-emerald-300 tabular-nums">
                        أفضل نتيجة: {pastScore.score}/{pastScore.total}
                      </span>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">
                        {story.vocabulary.length} كلمات مميزة
                      </span>
                    )}
                    <span
                      className={
                        isSelected
                          ? 'text-blue-700 dark:text-sky-300 font-extrabold'
                          : 'text-slate-600 dark:text-slate-400'
                      }
                    >
                      {isSelected ? 'قيد القراءة' : 'اقرأ القصة'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Active Story Reader Card */}
      <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-5 shadow-xs">
        {/* Story Title & Metadata */}
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1 text-blue-800 dark:text-sky-300 font-extrabold">
                <Headphones className="h-3.5 w-3.5" />
                <span>قراءة متزامنة كلمة بكلمة</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-violet-800 dark:text-violet-300 font-extrabold">
                {activeStory.genreAr}
              </span>
              <span aria-hidden="true">·</span>
              <span>المستوى: {LEVEL_ARABIC_LABELS[activeStory.level]}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {parsedParagraphs.length} فقرات · {totalWordsCount} كلمة
              </span>
            </div>

            <h2
              dir="ltr"
              className="font-en text-left text-xl sm:text-2xl font-extrabold text-black dark:text-white"
            >
              {activeStory.titleEn}
            </h2>
            <p className="text-base sm:text-lg font-extrabold text-blue-800 dark:text-sky-300">
              {activeStory.titleAr}
            </p>

            <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
              <span className="font-extrabold text-violet-800 dark:text-violet-300">ملخص القصة: </span>
              {activeStory.summaryAr}
            </div>
          </div>

          {/* Primary Story Action Controls */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleToggleSaveStoryForReview(activeStory)}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer ${
                customStories.some((cs) => cs.id === activeStory.id)
                  ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-black dark:text-white hover:bg-amber-50/70'
              }`}
            >
              <Bookmark className="h-4 w-4" />
              <span>
                {customStories.some((cs) => cs.id === activeStory.id)
                  ? 'محفوظة للمراجعة'
                  : 'حفظ للمراجعة لاحقاً'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleFullStoryTranslation()}
              disabled={isTranslatingStory}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer ${
                showFullTranslation
                  ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                  : 'border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/40 text-blue-800 dark:text-sky-300 hover:bg-blue-100'
              }`}
            >
              {isTranslatingStory ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : showFullTranslation ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Languages className="h-4 w-4" />
              )}
              <span>{showFullTranslation ? 'إخفاء ترجمة القصة' : 'ترجمة القصة كاملة'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoScroll((prev) => !prev)}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer ${
                autoScroll
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{autoScroll ? 'تتبع تلقائي مفعل' : 'تتبع تلقائي متوقف'}</span>
            </button>

            <button
              type="button"
              onClick={() => void triggerCopyFeedback(fullEnglishStoryText, 'full-story')}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              {copiedId === 'full-story' ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-700 dark:text-emerald-300">تم نسخ القصة</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>نسخ نص القصة</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                quizSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/80 dark:bg-violet-950/40 px-3.5 py-2 text-xs font-extrabold text-violet-800 dark:text-violet-300 hover:bg-violet-100 cursor-pointer"
            >
              <ArrowDown className="h-4 w-4" />
              <span>اذهب للاختبار</span>
            </button>
          </div>
        </div>

        {/* Synchronized Word-by-Word Audio Transport & Speed Controls */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Primary Audio Transport Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlayPause}
                disabled={allSentences.length === 0}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-xs disabled:opacity-50 transition-colors cursor-pointer"
              >
                {playbackStatus === 'loading' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : playbackStatus === 'playing' ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                <span>
                  {playbackStatus === 'loading'
                    ? 'جارٍ تحضير الصوت...'
                    : playbackStatus === 'playing'
                      ? 'إيقاف مؤقت'
                      : playbackStatus === 'paused'
                        ? 'استئناف القصة'
                        : 'تشغيل متزامن مع الكلمات'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void playFromSentence(Math.max(0, activeSentenceIdx - 1))}
                disabled={allSentences.length === 0 || activeSentenceIdx <= 0}
                aria-label="الجملة السابقة"
                className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
                <span>السابق</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  void playFromSentence(Math.min(allSentences.length - 1, activeSentenceIdx + 1))
                }
                disabled={allSentences.length === 0 || activeSentenceIdx >= allSentences.length - 1}
                aria-label="الجملة التالية"
                className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
              >
                <span>التالي</span>
                <ChevronLeft className="h-4 w-4" />
              </button>

              {(playbackStatus !== 'idle' || activeSentenceIdx > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    stopStorySync();
                    setActiveSentenceIdx(0);
                  }}
                  aria-label="إيقاف وإعادة للبداية"
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-extrabold text-rose-700 dark:text-rose-400 hover:bg-rose-100 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>إيقاف</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void playFromSentence(0)}
                disabled={allSentences.length === 0}
                className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>من البداية</span>
              </button>
            </div>

            {/* Dialect, Voice & Engine Switcher */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs font-extrabold">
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

              <select
                aria-label="اختيار نبرة الصوت"
                value={voice}
                onChange={(e) => setVoice(e.target.value as VoiceName)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-extrabold text-black dark:text-white focus:border-blue-600 focus:outline-none cursor-pointer"
              >
                {VOICE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.id}
                  </option>
                ))}
              </select>

              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs font-extrabold">
                <button
                  type="button"
                  onClick={() => setAudioEngine('ai')}
                  className={`min-h-[38px] rounded-lg px-2.5 py-1 cursor-pointer transition-colors ${
                    audioEngine === 'ai'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  صوت ذكي (AI)
                </button>
                <button
                  type="button"
                  onClick={() => setAudioEngine('browser')}
                  className={`min-h-[38px] rounded-lg px-2.5 py-1 cursor-pointer transition-colors ${
                    audioEngine === 'browser'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  صوت المتصفح
                </button>
              </div>
            </div>
          </div>

          {/* Speed Selector + Progress Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                سرعة النطق:
              </span>
              {SPEECH_RATE_STEPS.map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => setSpeechRate(step)}
                  className={`min-h-[38px] rounded-lg border px-2.5 py-1 text-xs font-extrabold transition-colors cursor-pointer tabular-nums ${
                    speechRate === step
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-black dark:text-white hover:border-blue-400'
                  }`}
                >
                  {step}x ({getSpeechRateLabelAr(step)})
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2.5 min-w-[180px]">
              <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 dark:bg-sky-500 transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                جملة {Math.min(activeSentenceIdx + 1, Math.max(1, allSentences.length))} /{' '}
                {allSentences.length}
              </span>
            </div>
          </div>

          {playbackNotice && (
            <p className="text-xs font-bold text-blue-700 dark:text-sky-300">{playbackNotice}</p>
          )}
        </div>

        {storyTranslateError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-400"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{storyTranslateError}</span>
          </div>
        )}

        {/* Word Interaction Mode & Auto-pronounce Strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setInteractionMode('tap-word');
                setSelectedFragment('');
                setFragmentTranslation(null);
              }}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                interactionMode === 'tap-word'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
              }`}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              <span>نقرة لنسخ وترجمة الكلمة</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setInteractionMode('select-text');
                setActiveWordInfo(null);
              }}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                interactionMode === 'select-text'
                  ? 'bg-violet-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
              }`}
            >
              <TextSelect className="h-3.5 w-3.5" />
              <span>تحديد حر لنسخ جملة</span>
            </button>
          </div>

          {interactionMode === 'tap-word' && (
            <button
              type="button"
              onClick={() => setSpeakOnWordTap((prev) => !prev)}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer self-start sm:self-auto ${
                speakOnWordTap
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span>{speakOnWordTap ? 'نطق الكلمة عند الضغط: مفعل' : 'نطق الكلمة عند الضغط: متوقف'}</span>
            </button>
          )}
        </div>

        {/* Inline Word Inspector when tapping ANY word */}
        {activeWordInfo && (
          <div className="rounded-2xl border border-blue-200 dark:border-sky-800 bg-blue-50/75 dark:bg-sky-950/35 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    dir="ltr"
                    className="font-en text-lg sm:text-xl font-extrabold text-black dark:text-white"
                  >
                    {activeWordInfo.word}
                  </span>
                  {activeWordInfo.phonetic && (
                    <span
                      dir="ltr"
                      className="font-mono text-xs font-bold text-slate-600 dark:text-slate-300"
                    >
                      {activeWordInfo.phonetic}
                    </span>
                  )}
                  {activeWordInfo.partOfSpeech && (
                    <span className="text-xs font-bold text-violet-800 dark:text-violet-300">
                      · {POS_ARABIC_LABELS[activeWordInfo.partOfSpeech]}
                    </span>
                  )}
                </div>

                {activeWordInfo.isLoading ? (
                  <p className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-800 dark:text-sky-300">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>جارٍ ترجمة الكلمة...</span>
                  </p>
                ) : activeWordInfo.error ? (
                  <p className="text-xs font-bold text-rose-700 dark:text-rose-400">
                    {activeWordInfo.error}
                  </p>
                ) : (
                  <p className="text-sm sm:text-base font-extrabold text-blue-800 dark:text-sky-300">
                    المعنى: {activeWordInfo.arabicMeaning}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void triggerCopyFeedback(activeWordInfo.word, 'inspected-word')}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 cursor-pointer"
                >
                  {copiedId === 'inspected-word' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-700 dark:text-emerald-300">تم نسخ الكلمة</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>نسخ الكلمة</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    void speakEnglish({
                      text: activeWordInfo.word,
                      voice,
                      dialect,
                      rate: Math.min(1.0, speechRate),
                    })
                  }
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-sky-800 px-3.5 py-2 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-100 cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>نطق</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveInspectedWord}
                  disabled={activeWordInfo.isLoading}
                  className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer ${
                    existingWordsLower.has(activeWordInfo.word.toLowerCase())
                      ? 'border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  {existingWordsLower.has(activeWordInfo.word.toLowerCase()) ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>محفوظة</span>
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      <span>حفظ في كلماتي</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  aria-label="إغلاق بطاقة الكلمة"
                  onClick={() => setActiveWordInfo(null)}
                  className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-black cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Free Selection Toolbar when user highlights phrase/sentence */}
        {interactionMode === 'select-text' && (
          <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-violet-900 dark:text-violet-200">
                {selectedFragment
                  ? `النص المحدد: "${selectedFragment.slice(0, 70)}${selectedFragment.length > 70 ? '...' : ''}"`
                  : 'ظلّل أي كلمة أو جملة داخل القصة لنسخها أو ترجمتها فوراً.'}
              </p>
              {selectedFragment && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void triggerCopyFeedback(selectedFragment, 'selected-frag')}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-extrabold text-black dark:text-white cursor-pointer"
                  >
                    {copiedId === 'selected-frag' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>نسخ المحدد</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleTranslateSelectedFragment()}
                    disabled={isTranslatingFragment}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-extrabold text-white cursor-pointer"
                  >
                    {isTranslatingFragment ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Languages className="h-3.5 w-3.5" />
                    )}
                    <span>ترجمة المحدد</span>
                  </button>
                </div>
              )}
            </div>

            {fragmentTranslation && (
              <div className="rounded-lg border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/90 dark:bg-sky-950/40 px-3 py-2 text-xs sm:text-sm font-extrabold text-blue-800 dark:text-sky-300">
                الترجمة: {fragmentTranslation}
              </div>
            )}
          </div>
        )}

        {savedToast && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{savedToast}</span>
          </div>
        )}

        {/* Interactive Synchronized Story Paragraphs */}
        <div
          className="space-y-4"
          onMouseUp={handleCaptureSelection}
          onTouchEnd={handleCaptureSelection}
        >
          {parsedParagraphs.map((para) => {
            const firstSentenceGlobal = para.sentences[0]?.globalIndex ?? 0;
            const rawParaText = activeStory.paragraphs[para.paragraphIndex]?.en || '';
            const isActiveParagraph = para.sentences.some(
              (s) => s.globalIndex === activeSentenceIdx && playbackStatus !== 'idle'
            );
            const isParaPlaying =
              isActiveParagraph && (playbackStatus === 'playing' || playbackStatus === 'loading');
            const isParaPaused = isActiveParagraph && playbackStatus === 'paused';

            return (
              <div
                key={`${activeStory.id}-p-${para.paragraphIndex}`}
                className={`rounded-2xl border p-4 sm:p-5 transition-colors space-y-3 ${
                  isActiveParagraph
                    ? 'border-blue-400 dark:border-sky-600 bg-blue-50/35 dark:bg-sky-950/20 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-600 dark:text-slate-400 tabular-nums">
                    الفقرة {para.paragraphIndex + 1}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void triggerCopyFeedback(rawParaText, `para-${para.paragraphIndex}`)
                      }
                      className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 cursor-pointer"
                    >
                      {copiedId === `para-${para.paragraphIndex}` ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>نسخ الفقرة</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (isParaPlaying || isParaPaused) {
                          handleTogglePlayPause();
                        } else {
                          void playFromSentence(firstSentenceGlobal);
                        }
                      }}
                      className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                        isParaPlaying
                          ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/45 text-amber-800 dark:text-amber-300 hover:bg-amber-100'
                          : isParaPaused
                            ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/45 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100'
                            : 'border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/40 text-blue-800 dark:text-sky-300 hover:bg-blue-100'
                      }`}
                    >
                      {isParaPlaying ? (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          <span>إيقاف مؤقت</span>
                        </>
                      ) : isParaPaused ? (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          <span>استئناف</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          <span>تشغيل الفقرة</span>
                        </>
                      )}
                    </button>

                    {playbackStatus !== 'idle' && (
                      <button
                        type="button"
                        onClick={() => {
                          stopStorySync();
                          setActiveSentenceIdx(0);
                        }}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/35 px-3 py-1.5 text-xs font-extrabold text-rose-700 dark:text-rose-400 hover:bg-rose-100 transition-colors cursor-pointer"
                      >
                        <Square className="h-3.5 w-3.5" />
                        <span>إيقاف</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* English Paragraph — Word-by-Word Sync Highlight + Tap/Select */}
                {interactionMode === 'select-text' ? (
                  <div
                    dir="ltr"
                    className="font-en text-left text-base sm:text-lg font-semibold leading-[2.05] text-black dark:text-white select-text"
                  >
                    {para.sentences.map((sentence) => {
                      const isSentenceActive =
                        sentence.globalIndex === activeSentenceIdx &&
                        (playbackStatus === 'playing' ||
                          playbackStatus === 'paused' ||
                          playbackStatus === 'loading');

                      return (
                        <span
                          key={sentence.globalIndex}
                          ref={(el) => {
                            if (el) sentenceRefs.current.set(sentence.globalIndex, el);
                            else sentenceRefs.current.delete(sentence.globalIndex);
                          }}
                          className={`inline rounded-lg transition-colors ${
                            isSentenceActive
                              ? 'bg-blue-100/55 dark:bg-sky-900/35 box-decoration-clone py-0.5 px-1'
                              : ''
                          }`}
                        >
                          {sentence.tokens.map((tok, tokIdx) => {
                            if (!tok.isWord) {
                              return <React.Fragment key={tokIdx}>{tok.text}</React.Fragment>;
                            }
                            const isCurrentWord =
                              sentence.globalIndex === activeSentenceIdx &&
                              tok.wordIndex === activeWordIdx &&
                              (playbackStatus === 'playing' || playbackStatus === 'paused');

                            const isAlreadySpokenWord =
                              isSentenceActive &&
                              activeWordIdx > 0 &&
                              tok.wordIndex < activeWordIdx;

                            let spanStyle = '';
                            if (isCurrentWord) {
                              spanStyle =
                                'bg-amber-300 text-slate-950 dark:bg-amber-400 dark:text-slate-950 font-extrabold ring-2 ring-amber-500/70 rounded-md px-1 mx-0.5';
                            } else if (isAlreadySpokenWord) {
                              spanStyle = 'text-blue-700 dark:text-sky-300 font-bold';
                            } else if (tok.isPriority) {
                              spanStyle =
                                'bg-emerald-50 dark:bg-emerald-950/45 text-emerald-900 dark:text-emerald-200 border-b-2 border-emerald-500/80 rounded px-0.5';
                            }

                            return (
                              <span key={tokIdx} className={spanStyle}>
                                {tok.text}
                              </span>
                            );
                          })}{' '}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    dir="ltr"
                    className="font-en text-left text-base sm:text-lg font-semibold leading-[2.1] text-black dark:text-white select-text"
                  >
                    {para.sentences.map((sentence) => {
                      const isSentenceActive =
                        sentence.globalIndex === activeSentenceIdx &&
                        (playbackStatus === 'playing' ||
                          playbackStatus === 'paused' ||
                          playbackStatus === 'loading');

                      return (
                        <span
                          key={sentence.globalIndex}
                          ref={(el) => {
                            if (el) sentenceRefs.current.set(sentence.globalIndex, el);
                            else sentenceRefs.current.delete(sentence.globalIndex);
                          }}
                          className={`inline rounded-lg transition-colors ${
                            isSentenceActive
                              ? 'bg-blue-100/55 dark:bg-sky-900/35 box-decoration-clone py-0.5 px-1'
                              : ''
                          }`}
                        >
                          {sentence.tokens.map((tok, tokIdx) => {
                            if (!tok.isWord) {
                              return <React.Fragment key={tokIdx}>{tok.text}</React.Fragment>;
                            }

                            const isCurrentWord =
                              sentence.globalIndex === activeSentenceIdx &&
                              tok.wordIndex === activeWordIdx &&
                              (playbackStatus === 'playing' ||
                                playbackStatus === 'paused' ||
                                activeWordInfo?.word.toLowerCase() === tok.cleanLower);

                            const isAlreadySpokenWord =
                              isSentenceActive &&
                              activeWordIdx > 0 &&
                              tok.wordIndex < activeWordIdx;

                            const isInspected =
                              activeWordInfo?.word.toLowerCase() === tok.cleanLower &&
                              playbackStatus === 'idle';

                            let tokenStyle =
                              'hover:bg-blue-100/70 dark:hover:bg-sky-900/40 rounded px-0.5 transition-all duration-100 cursor-pointer inline-block';

                            if (isCurrentWord) {
                              tokenStyle =
                                'bg-amber-300 text-slate-950 dark:bg-amber-400 dark:text-slate-950 font-extrabold ring-2 ring-amber-500/70 rounded-md px-1.5 py-0.5 mx-0.5 shadow-xs scale-[1.03] transition-all duration-75 cursor-pointer inline-block leading-snug';
                            } else if (isInspected) {
                              tokenStyle =
                                'bg-blue-600 text-white font-extrabold rounded-md px-1.5 py-0.5 mx-0.5 shadow-xs cursor-pointer inline-block leading-snug';
                            } else if (tok.isPriority) {
                              tokenStyle = isAlreadySpokenWord
                                ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-900 dark:text-emerald-200 border-b-2 border-emerald-500 font-bold rounded px-1 transition-colors cursor-pointer inline-block'
                                : 'bg-emerald-50/90 dark:bg-emerald-950/45 text-emerald-900 dark:text-emerald-200 border-b-2 border-emerald-500/80 font-bold rounded px-1 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer inline-block';
                            } else if (isAlreadySpokenWord) {
                              tokenStyle =
                                'text-blue-700 dark:text-sky-300 font-bold rounded px-0.5 transition-colors cursor-pointer inline-block';
                            }

                            return (
                              <button
                                key={tokIdx}
                                type="button"
                                onClick={() =>
                                  void handleInspectWord(
                                    tok.text,
                                    sentence.globalIndex,
                                    tok.wordIndex
                                  )
                                }
                                title="اضغط لنسخ الكلمة وترجمتها ونطقها"
                                className={tokenStyle}
                              >
                                {tok.text}
                              </button>
                            );
                          })}{' '}
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Arabic Translation of Paragraph */}
                {showFullTranslation && para.ar && (
                  <div className="rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-3.5 py-2.5 text-sm font-bold text-blue-900 dark:text-sky-200 leading-relaxed">
                    <span className="font-extrabold text-blue-800 dark:text-sky-300">الترجمة: </span>
                    {para.ar}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </article>

      {/* Story Vocabulary Section: Copy & Save Key Words */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-black dark:text-white">
              أهم كلمات القصة ({activeStory.vocabulary.length}) — جاهزة للنسخ والحفظ
            </h3>
            <p className="text-xs sm:text-sm font-bold text-violet-800 dark:text-violet-300 mt-0.5">
              انسخ أي كلمة بضغطة زر أو احفظها في قائمة كلماتك للمراجعة لاحقاً.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void triggerCopyFeedback(allVocabCopyText, 'all-vocab')}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 cursor-pointer"
            >
              {copiedId === 'all-vocab' ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" />
                  <span className="text-emerald-700 dark:text-emerald-300">تم نسخ كل الكلمات</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>نسخ كل الكلمات</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleSaveAllStoryWords}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-extrabold text-white shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>حفظ الكل في قاموسي</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {activeStory.vocabulary.map((item) => {
            const isSaved = existingWordsLower.has(item.word.toLowerCase());
            return (
              <div
                key={item.word}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-3.5 space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div dir="ltr" className="text-left">
                      <span className="font-en text-base sm:text-lg font-extrabold text-black dark:text-white">
                        {item.word}
                      </span>
                      <span className="ms-2 font-mono text-xs font-bold text-slate-500 dark:text-slate-400">
                        {item.phonetic}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-violet-800 dark:text-violet-300 shrink-0">
                      {POS_ARABIC_LABELS[item.partOfSpeech]}
                    </span>
                  </div>

                  <p className="text-sm font-extrabold text-blue-800 dark:text-sky-300">
                    {item.arabicMeaning}
                  </p>

                  <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2 space-y-1">
                    <p dir="ltr" className="font-en text-left text-xs font-bold text-black dark:text-white">
                      {item.exampleEn}
                    </p>
                    <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      <span className="font-extrabold">المثال: </span>
                      {item.exampleAr}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void triggerCopyFeedback(item.word, `word-${item.word}`)}
                    className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 cursor-pointer"
                  >
                    {copiedId === `word-${item.word}` ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>نسخ</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void speakEnglish({
                        text: item.word,
                        voice,
                        dialect,
                        rate: Math.min(1.0, speechRate),
                      })
                    }
                    className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-sky-800 bg-blue-50/75 dark:bg-sky-950/40 px-3 py-1.5 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-100 cursor-pointer"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>نطق</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const added = onSaveExtractedWords(
                        [item],
                        `قصص: ${activeStory.titleAr}`
                      );
                      showSavedMessage(
                        added > 0
                          ? `تم حفظ «${item.word}» في قائمتك!`
                          : `«${item.word}» موجودة بالفعل في قائمتك.`
                      );
                    }}
                    className={`min-h-[38px] inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                      isSaved
                        ? 'border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                        : 'border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50'
                    }`}
                  >
                    {isSaved ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                    <span>{isSaved ? 'محفوظة' : 'إضافة لكلماتي'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bottom Interactive Comprehension & Vocabulary Quiz */}
      <section
        id="story-quiz-section"
        ref={quizSectionRef}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-5 shadow-xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="space-y-1">
            <h3 className="text-lg sm:text-xl font-extrabold text-black dark:text-white flex items-center gap-2">
              <Trophy className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>اختبار فهم القصة والمفردات</span>
            </h3>
            <p className="text-xs sm:text-sm font-bold text-violet-800 dark:text-violet-300">
              أجب عن الأسئلة التالية للتأكد من فهمك لأحداث القصة ومفرداتها المهمة.
            </p>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto">
            <span className="text-xs sm:text-sm font-extrabold text-blue-800 dark:text-sky-300 tabular-nums">
              {quizStats.answered} / {quizStats.total} مجاب · {quizStats.correct} صحيحة
            </span>
            {quizStats.answered > 0 && (
              <button
                type="button"
                onClick={() => setQuizAnswers({})}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>إعادة</span>
              </button>
            )}
          </div>
        </div>

        <div className="space-y-5">
          {activeStory.quiz.map((q, qIdx) => {
            const chosenId = quizAnswers[q.id];
            const isAnswered = Boolean(chosenId);
            const isRight = chosenId === q.correctOptionId;

            return (
              <div
                key={q.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4 sm:p-5 space-y-3.5"
              >
                <div className="space-y-1.5">
                  <span className="text-xs font-extrabold text-violet-800 dark:text-violet-300 tabular-nums">
                    السؤال {qIdx + 1} من {activeStory.quiz.length}
                  </span>
                  <h4
                    dir="ltr"
                    className="font-en text-left text-base sm:text-lg font-extrabold text-black dark:text-white"
                  >
                    {q.questionEn}
                  </h4>
                  <p className="text-sm font-extrabold text-blue-800 dark:text-sky-300">
                    {q.questionAr}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {q.options.map((opt) => {
                    const isThisChosen = chosenId === opt.id;
                    const isThisCorrect = opt.id === q.correctOptionId;

                    let optionStyle =
                      'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-black dark:text-white hover:border-blue-400 dark:hover:border-sky-600';

                    if (isAnswered) {
                      if (isThisCorrect) {
                        optionStyle =
                          'border-emerald-500 dark:border-emerald-600 bg-emerald-50 dark:bg-emerald-950/45 text-emerald-950 dark:text-emerald-100';
                      } else if (isThisChosen) {
                        optionStyle =
                          'border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/45 text-rose-900 dark:text-rose-200';
                      } else {
                        optionStyle =
                          'border-slate-200/70 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 opacity-75';
                      }
                    }

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isAnswered}
                        onClick={() => handleAnswerQuestion(q.id, opt.id)}
                        className={`min-h-[54px] w-full rounded-xl border px-3.5 py-2.5 text-right transition-all flex items-center justify-between gap-2.5 ${
                          isAnswered ? 'cursor-default' : 'cursor-pointer'
                        } ${optionStyle}`}
                      >
                        <div className="space-y-0.5 text-left flex-1" dir="ltr">
                          <div className="font-en text-sm font-extrabold text-black dark:text-white">
                            {opt.textEn}
                          </div>
                          {opt.textAr && (
                            <div
                              dir="rtl"
                              className="text-right text-xs font-bold text-blue-800 dark:text-sky-300"
                            >
                              {opt.textAr}
                            </div>
                          )}
                        </div>

                        {isAnswered && isThisCorrect && (
                          <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )}
                        {isAnswered && isThisChosen && !isThisCorrect && (
                          <XCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Semantic Feedback after Answering */}
                {isAnswered && (
                  <div className="space-y-2.5 pt-1">
                    <div
                      className={`rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-extrabold flex items-center gap-2 ${
                        isRight
                          ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                          : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {isRight ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>إجابة صحيحة! أحسنت.</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 shrink-0" />
                          <span>إجابة غير صحيحة — راجع الشرح والدليل من القصة أدناه.</span>
                        </>
                      )}
                    </div>

                    <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                      <span className="font-extrabold text-violet-800 dark:text-violet-300">الشرح: </span>
                      {q.explanationAr}
                    </div>

                    <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 px-3.5 py-2.5 space-y-1">
                      <p dir="ltr" className="font-en text-left text-xs sm:text-sm font-bold text-black dark:text-white">
                        “{q.evidenceEn}”
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300">
                        <span className="font-extrabold">الدليل من القصة: </span>
                        {q.evidenceAr}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Final Quiz Summary Card */}
        {quizStats.total > 0 && quizStats.answered === quizStats.total && (
          <div className="rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-lg font-extrabold text-black dark:text-white">
                <Trophy className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <span className="tabular-nums">
                  نتيجتك في اختبار القصة: {quizStats.correct} من {quizStats.total} ({quizStats.pct}%)
                </span>
              </div>
              <p className="text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300">
                {quizStats.pct === 100
                  ? 'ممتاز جداً! استيعاب كامل لأحداث القصة ومفرداتها.'
                  : quizStats.pct >= 70
                    ? 'أداء رائع! يمكنك إعادة الاختبار أو الانتقال للقصة التالية.'
                    : 'محاولة جيدة! راجع ترجمة القصة وكلماتها ثم أعد الاختبار.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setQuizAnswers({})}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs sm:text-sm font-extrabold text-black dark:text-white hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>إعادة الاختبار</span>
              </button>

              <button
                type="button"
                onClick={handleSelectNextStory}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs sm:text-sm font-extrabold text-white shadow-xs cursor-pointer"
              >
                <span>القصة التالية</span>
                <ArrowLeft className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
