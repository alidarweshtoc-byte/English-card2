import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Headphones,
  Languages,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import {
  DifficultyLevel,
  EnglishDialect,
  ExtractedWordCandidate,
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
  cleanEnglishToken,
  lookupWordSynchronously,
  translateAndInspectWord,
} from '../utils/wordTranslator';

export interface PodcastSyncPlayerProps {
  titleEn: string;
  titleAr?: string;
  summaryAr?: string;
  paragraphs: Array<{ en: string; ar?: string }>;
  priorityWords?: string[];
  selectedVoice: VoiceName;
  existingWordsLower?: Set<string>;
  onSaveWord?: (candidate: ExtractedWordCandidate) => number;
  onRequestTranslateArabic?: () => void;
  isTranslatingArabic?: boolean;
  arabicTranslateError?: string | null;
}

interface InspectedWordCardState {
  word: string;
  arabicMeaning: string;
  phonetic?: string;
  partOfSpeech?: ExtractedWordCandidate['partOfSpeech'];
  exampleEn?: string;
  exampleAr?: string;
  level?: DifficultyLevel;
  isLoading: boolean;
  error?: string | null;
}

export function PodcastSyncPlayer({
  titleEn,
  titleAr,
  summaryAr,
  paragraphs,
  priorityWords = [],
  selectedVoice,
  existingWordsLower,
  onSaveWord,
  onRequestTranslateArabic,
  isTranslatingArabic = false,
  arabicTranslateError = null,
}: PodcastSyncPlayerProps) {
  const [voice, setVoice] = useState<VoiceName>(selectedVoice);
  const [dialect, setDialect] = useState<EnglishDialect>('us');
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [audioEngine, setAudioEngine] = useState<'ai' | 'browser'>('ai');
  const [showArabic, setShowArabic] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);

  const [playbackStatus, setPlaybackStatus] = useState<'idle' | 'loading' | 'playing' | 'paused'>('idle');
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number>(0);
  const [activeWordIdx, setActiveWordIdx] = useState<number>(-1);
  const [clickedWordPreview, setClickedWordPreview] = useState<string | null>(null);
  const [inspectedWord, setInspectedWord] = useState<InspectedWordCardState | null>(null);
  const [copiedWord, setCopiedWord] = useState<boolean>(false);
  const [savedWordFeedback, setSavedWordFeedback] = useState<string | null>(null);
  const [playbackNotice, setPlaybackNotice] = useState<string | null>(null);

  useEffect(() => {
    setVoice(selectedVoice);
  }, [selectedVoice]);

  const prioritySet = useMemo(() => {
    const set = new Set<string>();
    for (const raw of priorityWords) {
      for (const part of raw.toLowerCase().split(/\s+/)) {
        const cleaned = part.replace(/[^a-z0-9'-]/g, '');
        if (cleaned.length >= 2) set.add(cleaned);
      }
    }
    return set;
  }, [priorityWords]);

  const { parsedParagraphs, allSentences, totalWordsCount } = useMemo(() => {
    const pList: ParsedParagraph[] = [];
    const sList: ParsedSentence[] = [];
    let globalCounter = 0;
    let wordsSum = 0;

    paragraphs.forEach((p, pIdx) => {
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
  }, [paragraphs, prioritySet]);

  // Mutable refs for lag-free 60fps audio tracking & safe async cancellation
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

  const stopPodcast = useCallback(() => {
    runTokenRef.current += 1;
    clearTimersAndAudio();
    setPlaybackStatus('idle');
    setActiveWordIdx(-1);
    setPlaybackNotice(null);
  }, [clearTimersAndAudio]);

  // Reset playback when content changes significantly
  useEffect(() => {
    stopPodcast();
    setActiveSentenceIdx(0);
    ttsCacheRef.current.clear();
  }, [paragraphs, stopPodcast]);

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
        const scoredVoices = voices
          .filter((v) => v.lang.toLowerCase().startsWith('en'))
          .map((v) => {
            const nameLower = (v.name || '').toLowerCase();
            let score = 0;
            if (v.lang.toLowerCase() === targetLang.toLowerCase()) score += 40;
            if (nameLower.includes('natural') || nameLower.includes('neural')) score += 60;
            if (nameLower.includes('online')) score += 35;
            if (nameLower.includes('google') || nameLower.includes('samantha') || nameLower.includes('daniel')) score += 25;
            if (nameLower.includes('espeak') || nameLower.includes('compact')) score -= 40;
            return { voice: v, score };
          })
          .sort((a, b) => b.score - a.score);
        if (scoredVoices[0]) utterance.voice = scoredVoices[0].voice;
        utterance.rate = Math.max(0.55, Math.min(1.2, speechRateRef.current * 0.88));

        let settled = false;
        let receivedNativeBoundary = false;
        const startedAtMs = performance.now();
        // ~155 words/minute average base duration scaled by rate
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

        // Start weighted progress estimator; automatically disabled if native onboundary fires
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
          if (token !== runTokenRef.current) {
            finish('aborted');
          } else {
            finish('completed');
          }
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
    async (sentence: ParsedSentence, token: number): Promise<'completed' | 'fallback_browser' | 'aborted'> => {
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
    [allSentences, fetchSentenceAudio]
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
            setPlaybackNotice('تم التحويل تلقائياً لصوت المتصفح المباشر لضمان استمرار القراءة دون انقطاع.');
            const browserOutcome = await playWithBrowserSpeech(sentence, token);
            if (browserOutcome === 'aborted' || token !== runTokenRef.current) return;
          }
        } else {
          const browserOutcome = await playWithBrowserSpeech(sentence, token);
          if (browserOutcome === 'aborted' || token !== runTokenRef.current) return;
        }

        // Brief natural breath pause between sentences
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
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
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
      if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
        setPlaybackStatus('playing');
        return;
      }
      void playFromSentence(activeSentenceIdx);
      return;
    }

    void playFromSentence(activeSentenceIdx);
  };

  const handleWordClick = async (sentenceIdx: number, wordIdx: number, wordText: string) => {
    const clean = cleanEnglishToken(wordText);
    if (!clean) return;
    // Pause ongoing full playback gently so user hears the single word clearly
    if (playbackStatus === 'playing' || playbackStatus === 'loading') {
      runTokenRef.current += 1;
      clearTimersAndAudio();
      setPlaybackStatus('idle');
    }
    setActiveSentenceIdx(sentenceIdx);
    setActiveWordIdx(wordIdx);
    setClickedWordPreview(clean);
    setCopiedWord(false);
    setSavedWordFeedback(null);

    void speakEnglish({
      text: clean,
      voice,
      dialect,
      rate: Math.min(0.95, speechRate),
      onEnd: () => {
        setClickedWordPreview((prev) => (prev === clean ? null : prev));
      },
      onError: () => {
        setClickedWordPreview((prev) => (prev === clean ? null : prev));
      },
    });

    const syncHit = lookupWordSynchronously(clean);
    if (syncHit) {
      setInspectedWord({
        ...syncHit,
        isLoading: false,
        error: null,
      });
      return;
    }

    const cleanLower = clean.toLowerCase();
    setInspectedWord({
      word: clean,
      arabicMeaning: '',
      isLoading: true,
      error: null,
    });

    try {
      const translated = await translateAndInspectWord(clean);
      setInspectedWord((prev) =>
        prev && prev.word.toLowerCase() === cleanLower
          ? { ...translated, isLoading: false, error: null }
          : prev
      );
    } catch (err) {
      setInspectedWord((prev) =>
        prev && prev.word.toLowerCase() === cleanLower
          ? {
              ...prev,
              isLoading: false,
              error: err instanceof Error ? err.message : 'تعذر ترجمة هذه الكلمة حالياً.',
            }
          : prev
      );
    }
  };

  const handleCopyInspectedWord = async () => {
    if (!inspectedWord) return;
    try {
      await navigator.clipboard.writeText(inspectedWord.word);
      setCopiedWord(true);
      window.setTimeout(() => setCopiedWord(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSaveInspectedWord = () => {
    if (!inspectedWord || inspectedWord.isLoading || !onSaveWord) return;
    const candidate: ExtractedWordCandidate = {
      word: inspectedWord.word,
      arabicMeaning: inspectedWord.arabicMeaning || 'كلمة من البودكاست',
      partOfSpeech: inspectedWord.partOfSpeech || 'other',
      phonetic: inspectedWord.phonetic || `/${inspectedWord.word.toLowerCase()}/`,
      exampleEn: inspectedWord.exampleEn || `I heard "${inspectedWord.word}" in the podcast.`,
      exampleAr: inspectedWord.exampleAr || inspectedWord.arabicMeaning || 'كلمة من البودكاست',
      level: inspectedWord.level || 'intermediate',
    };
    const added = onSaveWord(candidate);
    setSavedWordFeedback(
      added > 0
        ? `تم حفظ «${candidate.word}» في قائمتك الشخصية!`
        : `«${candidate.word}» محفوظة بالفعل في قائمتك.`
    );
  };

  const progressPercent =
    allSentences.length > 0
      ? Math.round(
          ((activeSentenceIdx + (playbackStatus === 'idle' && activeWordIdx === -1 ? 0 : 1)) /
            allSentences.length) *
            100
        )
      : 0;

  return (
    <div className="space-y-4">
      {/* Header & Episode Metadata */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
              <span className="inline-flex items-center gap-1.5 text-blue-800 dark:text-sky-300">
                <Headphones className="h-3.5 w-3.5" />
                <span>قراءة صوتية متزامنة كلمة بكلمة</span>
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                {parsedParagraphs.length} فقرات · {totalWordsCount} كلمة
              </span>
            </div>
            <h2
              dir="ltr"
              className="font-en text-xl sm:text-2xl font-extrabold text-black dark:text-white pt-0.5"
            >
              {titleEn}
            </h2>
            {titleAr && (
              <p className="text-sm sm:text-base font-extrabold text-blue-800 dark:text-sky-300">{titleAr}</p>
            )}
            {summaryAr && (
              <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                <span className="font-extrabold text-violet-800 dark:text-violet-300">ملخص المقال: </span>
                {summaryAr}
              </div>
            )}
          </div>

          {/* Arabic Translation + Auto-scroll toggles */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onRequestTranslateArabic && (
              <button
                type="button"
                onClick={onRequestTranslateArabic}
                disabled={isTranslatingArabic}
                className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/80 dark:bg-violet-950/40 px-3.5 py-2 text-xs font-extrabold text-violet-800 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/50 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {isTranslatingArabic ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Languages className="h-3.5 w-3.5" />
                )}
                <span>{isTranslatingArabic ? 'جارٍ الترجمة...' : 'ترجمة الفقرات للعربية'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowArabic((prev) => !prev)}
              className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50/75 dark:bg-sky-950/40 px-3.5 py-2 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/50 transition-colors cursor-pointer"
            >
              {showArabic ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showArabic ? 'إخفاء العربي' : 'إظهار العربي'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoScroll((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer ${
                autoScroll
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{autoScroll ? 'تتبع تلقائي مفعل' : 'تتبع تلقائي متوقف'}</span>
            </button>
          </div>
        </div>

        {arabicTranslateError && (
          <p className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
            {arabicTranslateError}
          </p>
        )}

        {/* Priority Words Coverage Strip */}
        {priorityWords.length > 0 && (
          <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-emerald-900 dark:text-emerald-300">
                الكلمات المختارة المميزة باللون الأخضر داخل المقال ({priorityWords.length}):
              </span>
              <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                اضغط على أي كلمة داخل المقال لسماع نطقها منفردة
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5" dir="ltr">
              {priorityWords.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => handleWordClick(activeSentenceIdx, -1, w)}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 px-2.5 py-1 font-en text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer"
                >
                  <Volume2 className="h-3 w-3 shrink-0" />
                  <span>{w}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Sticky Podcast Transport & Voice Controls */}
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
                        ? 'استئناف البودكاست'
                        : 'تشغيل البودكاست'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void playFromSentence(Math.max(0, activeSentenceIdx - 1))}
                disabled={allSentences.length === 0 || activeSentenceIdx <= 0}
                aria-label="الجملة السابقة"
                title="الجملة السابقة"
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
                title="الجملة التالية"
                className="min-h-[44px] inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
              >
                <span>التالي</span>
                <ChevronLeft className="h-4 w-4" />
              </button>

              {(playbackStatus !== 'idle' || activeSentenceIdx > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    stopPodcast();
                    setActiveSentenceIdx(0);
                  }}
                  aria-label="إيقاف وإعادة للبداية"
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-extrabold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>إيقاف</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void playFromSentence(0)}
                disabled={allSentences.length === 0}
                title="إعادة تشغيل البودكاست من الأول"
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
                      : 'text-slate-700 dark:text-slate-300 hover:text-black dark:hover:text-white'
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
                      : 'text-slate-700 dark:text-slate-300 hover:text-black dark:hover:text-white'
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
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                جملة {Math.min(activeSentenceIdx + 1, Math.max(1, allSentences.length))} /{' '}
                {allSentences.length}
              </span>
            </div>
          </div>

          {inspectedWord && (
            <div className="rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50/85 dark:bg-sky-950/40 p-3.5 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span dir="ltr" className="font-en text-lg font-extrabold text-black dark:text-white">
                      {inspectedWord.word}
                    </span>
                    {inspectedWord.phonetic && (
                      <span dir="ltr" className="font-mono text-xs font-bold text-slate-600 dark:text-slate-300">
                        {inspectedWord.phonetic}
                      </span>
                    )}
                    {inspectedWord.partOfSpeech && (
                      <span className="text-xs font-bold text-violet-800 dark:text-violet-300">
                        · {POS_ARABIC_LABELS[inspectedWord.partOfSpeech]}
                      </span>
                    )}
                  </div>

                  {inspectedWord.isLoading ? (
                    <p className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-800 dark:text-sky-300">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>جارٍ ترجمة الكلمة...</span>
                    </p>
                  ) : inspectedWord.error ? (
                    <p className="text-xs font-bold text-rose-700 dark:text-rose-400">
                      {inspectedWord.error}
                    </p>
                  ) : (
                    <p className="text-sm sm:text-base font-extrabold text-blue-800 dark:text-sky-300">
                      المعنى: {inspectedWord.arabicMeaning}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyInspectedWord()}
                    className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 cursor-pointer"
                  >
                    {copiedWord ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedWord ? 'تم النسخ' : 'نسخ'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void speakEnglish({
                        text: inspectedWord.word,
                        voice,
                        dialect,
                        rate: Math.min(0.95, speechRate),
                      })
                    }
                    className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-sky-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-100 cursor-pointer"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>نطق</span>
                  </button>

                  {onSaveWord && (
                    <button
                      type="button"
                      onClick={handleSaveInspectedWord}
                      disabled={inspectedWord.isLoading}
                      className={`min-h-[38px] inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-extrabold cursor-pointer ${
                        existingWordsLower?.has(inspectedWord.word.toLowerCase())
                          ? 'border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      {existingWordsLower?.has(inspectedWord.word.toLowerCase()) ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>في قائمتك</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" />
                          <span>حفظ الكلمة</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label="إغلاق بطاقة ترجمة الكلمة"
                    onClick={() => {
                      setInspectedWord(null);
                      setClickedWordPreview(null);
                      setSavedWordFeedback(null);
                    }}
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-black cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {savedWordFeedback && (
                <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                  {savedWordFeedback}
                </p>
              )}
            </div>
          )}

          {playbackNotice && (
            <p className="text-[11px] font-medium text-blue-700 dark:text-sky-300">
              {playbackNotice}
            </p>
          )}
        </div>
      </div>

      {/* Interactive Synchronized Essay Paragraphs */}
      <div className="space-y-4">
        {parsedParagraphs.map((para) => {
          const firstSentenceGlobal = para.sentences[0]?.globalIndex ?? 0;
          const isActiveParagraph = para.sentences.some(
            (s) => s.globalIndex === activeSentenceIdx && playbackStatus !== 'idle'
          );
          const isParaPlaying =
            isActiveParagraph && (playbackStatus === 'playing' || playbackStatus === 'loading');
          const isParaPaused = isActiveParagraph && playbackStatus === 'paused';

          return (
            <article
              key={para.paragraphIndex}
              className={`rounded-2xl border p-4 sm:p-6 transition-colors ${
                isActiveParagraph
                  ? 'border-blue-300 dark:border-sky-700 bg-blue-50/35 dark:bg-sky-950/20 shadow-sm'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 tabular-nums">
                  الفقرة {para.paragraphIndex + 1}
                </span>
                <div className="flex flex-wrap items-center gap-2">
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
                          : 'border-blue-200 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/40 text-blue-800 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/50'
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
                        stopPodcast();
                        setActiveSentenceIdx(0);
                      }}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/35 px-3 py-1.5 text-xs font-extrabold text-rose-700 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors cursor-pointer"
                    >
                      <Square className="h-3.5 w-3.5" />
                      <span>إيقاف</span>
                    </button>
                  )}
                </div>
              </div>

              {/* English Interactive Word-Synced Paragraph */}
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
                          (playbackStatus === 'playing' ||
                            playbackStatus === 'paused' ||
                            clickedWordPreview !== null);

                        const isAlreadySpokenWord =
                          isSentenceActive &&
                          activeWordIdx > 0 &&
                          tok.wordIndex < activeWordIdx;

                        let tokenStyle =
                          'hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded px-0.5 transition-all duration-100 cursor-pointer inline-block';

                        if (isCurrentWord) {
                          tokenStyle =
                            'bg-amber-300 text-slate-950 dark:bg-amber-400 dark:text-slate-950 font-extrabold ring-2 ring-amber-500/70 rounded-md px-1.5 py-0.5 mx-0.5 shadow-xs scale-[1.03] transition-all duration-75 cursor-pointer inline-block leading-snug';
                        } else if (tok.isPriority) {
                          tokenStyle = isAlreadySpokenWord
                            ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-900 dark:text-emerald-200 border-b-2 border-emerald-500 font-bold rounded px-1 transition-colors cursor-pointer inline-block'
                            : 'bg-emerald-50/90 dark:bg-emerald-950/45 text-emerald-800 dark:text-emerald-300 border-b-2 border-emerald-500/80 font-bold rounded px-1 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors cursor-pointer inline-block';
                        } else if (isAlreadySpokenWord) {
                          tokenStyle =
                            'text-blue-700 dark:text-sky-300 font-semibold rounded px-0.5 transition-colors cursor-pointer inline-block';
                        }

                        return (
                          <button
                            key={tokIdx}
                            type="button"
                            onClick={() =>
                              void handleWordClick(sentence.globalIndex, tok.wordIndex, tok.text)
                            }
                            title="اضغط لسماع نطق الكلمة ومعرفة ترجمتها"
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

              {/* Arabic Translation of the Paragraph */}
              {showArabic && para.ar && (
                <div className="mt-3.5 rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-3.5 py-2.5 text-sm font-bold text-blue-900 dark:text-sky-200 leading-relaxed">
                  <span className="font-extrabold text-blue-800 dark:text-sky-300">الترجمة العربية: </span>
                  {para.ar}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
