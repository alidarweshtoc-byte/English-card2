import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  FileAudio,
  Headphones,
  History,
  Layers,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  Volume2,
  Wifi,
  WifiOff,
  X,
  Youtube,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import {
  DifficultyLevel,
  ExtractedWordCandidate,
  ForeignPodcastEpisode,
  LEVEL_ARABIC_LABELS,
  POS_ARABIC_LABELS,
  VocabWord,
  VoiceName,
} from '../types/vocab';
import { speakEnglish, speakEnglishGraduated, stopCurrentSpeech } from '../utils/audioPlayer';
import { formatFileSize } from '../utils/fileCompressor';
import {
  ParsedSentence,
  findWordIndexAtProgress,
  parseSentenceTokens,
} from '../utils/podcastSync';
import {
  cleanEnglishToken,
  lookupWordSynchronously,
  translateAndInspectWord,
} from '../utils/wordTranslator';
import { PodcastSyncPlayer } from './PodcastSyncPlayer';

interface ForeignPodcastViewProps {
  selectedVoice: VoiceName;
  existingWordsLower: Set<string>;
  onSaveExtractedWords: (candidates: ExtractedWordCandidate[], deckName: string) => number;
  onStudyAsFlashcards: (items: VocabWord[]) => void;
  onUseWordsInPodcast: (candidates: Array<{ word: string; arabicMeaning: string }>) => void;
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getPlayerState: () => number;
  setPlaybackRate: (rate: number) => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: () => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const STORAGE_KEY = 'mufradat_foreign_podcasts_v1';
const MAX_SAVED_EPISODES = 8;
const MAX_MEDIA_UPLOAD_BYTES = 16 * 1024 * 1024;
const SAMPLE_YOUTUBE_URL = 'https://www.youtube.com/watch?v=UF8uR6Z6KLc';

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      ytApiPromise = null;
      reject(new Error('YouTube IFrame API load timeout'));
    }, 12000);

    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeoutId);
      if (typeof prevCallback === 'function') prevCallback();
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('YouTube Player API not ready'));
      }
    };

    const existingScript = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeoutId);
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function readStoredEpisodes(): ForeignPodcastEpisode[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ForeignPodcastEpisode[]) : [];
  } catch {
    return [];
  }
}

function writeStoredEpisodes(list: ForeignPodcastEpisode[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SAVED_EPISODES)));
  } catch {
    // ignore quota errors
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المحدد.'));
    reader.readAsDataURL(file);
  });
}

function candidateToVocabWord(c: ExtractedWordCandidate, deckName: string, idx: number): VocabWord {
  const now = Date.now();
  return {
    ...c,
    id: `fp-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    deck: deckName,
    status: 'learning',
    reviewCount: 0,
    correctCount: 0,
    createdAt: now + idx,
  };
}

export function ForeignPodcastView({
  selectedVoice,
  existingWordsLower,
  onSaveExtractedWords,
  onStudyAsFlashcards,
  onUseWordsInPodcast,
}: ForeignPodcastViewProps) {
  const isOnline = useOnlineStatus();

  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [episodes, setEpisodes] = useState<ForeignPodcastEpisode[]>(() => readStoredEpisodes());
  const [activeEpisodeId, setActiveEpisodeId] = useState<string | null>(() => {
    const initial = readStoredEpisodes();
    return initial[0]?.id ?? null;
  });

  const [isExtracting, setIsExtracting] = useState(false);
  const [extractStatusText, setExtractStatusText] = useState('');
  const [extractError, setExtractError] = useState<string | null>(null);

  // Playback mode: 'video' plays synced along with YouTube or local clip; 'tts' uses PodcastSyncPlayer (AI / Offline)
  const [playerMode, setPlayerMode] = useState<'video' | 'tts'>('video');
  const [showArabic, setShowArabic] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const [videoSpeed, setVideoSpeed] = useState<number>(1);
  const [ytReady, setYtReady] = useState(false);
  const [ytLoadError, setYtLoadError] = useState<string | null>(null);
  const [isMediaPlaying, setIsMediaPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [activeSegmentIdx, setActiveSegmentIdx] = useState<number>(0);
  const [activeWordIdx, setActiveWordIdx] = useState<number>(-1);
  const [clickedWordPreview, setClickedWordPreview] = useState<string | null>(null);
  const [inspectedWord, setInspectedWord] = useState<{
    word: string;
    arabicMeaning: string;
    phonetic?: string;
    partOfSpeech?: ExtractedWordCandidate['partOfSpeech'];
    exampleEn?: string;
    exampleAr?: string;
    level?: DifficultyLevel;
    isLoading: boolean;
    error?: string | null;
  } | null>(null);
  const [copiedTranscriptWord, setCopiedTranscriptWord] = useState(false);
  const [speakingSegmentIdx, setSpeakingSegmentIdx] = useState<number | null>(null);

  // Local uploaded audio/video clip URL (ephemeral object URL keyed by episode id)
  const [localMediaUrls, setLocalMediaUrls] = useState<
    Record<string, { url: string; isVideo: boolean; fileName: string; sizeBytes: number }>
  >({});

  // Extracted words selection & status
  const [selectedWordKeys, setSelectedWordKeys] = useState<Set<string>>(() => new Set());
  const [speakingWord, setSpeakingWord] = useState<string | null>(null);
  const [graduatedRate, setGraduatedRate] = useState<number | null>(null);
  const [wordBannerMsg, setWordBannerMsg] = useState<string | null>(null);

  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const localMediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const syncRafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const segmentRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const localMediaUrlsRef = useRef(localMediaUrls);

  useEffect(() => {
    localMediaUrlsRef.current = localMediaUrls;
  }, [localMediaUrls]);

  // Revoke any created object URLs on unmount
  useEffect(() => {
    return () => {
      Object.values(localMediaUrlsRef.current).forEach((entry) => {
        URL.revokeObjectURL(entry.url);
      });
    };
  }, []);

  const activeEpisode = useMemo(
    () => episodes.find((ep) => ep.id === activeEpisodeId) ?? episodes[0] ?? null,
    [episodes, activeEpisodeId]
  );

  const activeLocalMedia = activeEpisode ? localMediaUrls[activeEpisode.id] : undefined;

  // Reset per-episode selection & time when switching episodes
  useEffect(() => {
    setCurrentTimeSec(0);
    setActiveSegmentIdx(0);
    setActiveWordIdx(-1);
    setIsMediaPlaying(false);
    setClickedWordPreview(null);
    setInspectedWord(null);
    setWordBannerMsg(null);
    setYtLoadError(null);
    if (activeEpisode) {
      setSelectedWordKeys(
        new Set(activeEpisode.extractedWords.map((w) => w.word.trim().toLowerCase()))
      );
      if (activeEpisode.sourceType === 'youtube' && !isOnline) {
        setPlayerMode('tts');
      } else if (activeEpisode.sourceType === 'file' && !localMediaUrls[activeEpisode.id]) {
        setPlayerMode('tts');
      } else {
        setPlayerMode('video');
      }
    }
  }, [activeEpisode?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Automatically fall back to offline TTS player if connection drops during a YouTube episode
  useEffect(() => {
    if (!isOnline && activeEpisode?.sourceType === 'youtube') {
      setPlayerMode('tts');
      setIsMediaPlaying(false);
    }
  }, [isOnline, activeEpisode?.sourceType]);

  const priorityWordSet = useMemo(() => {
    const set = new Set<string>();
    if (!activeEpisode) return set;
    for (const item of activeEpisode.extractedWords) {
      for (const part of item.word.toLowerCase().split(/\s+/)) {
        const cleaned = part.replace(/[^a-z0-9'-]/g, '');
        if (cleaned.length >= 2) set.add(cleaned);
      }
    }
    return set;
  }, [activeEpisode]);

  const parsedSegments = useMemo<
    Array<{
      index: number;
      startSec: number;
      endSec: number;
      ar: string;
      parsed: ParsedSentence;
    }>
  >(() => {
    if (!activeEpisode) return [];
    return activeEpisode.segments.map((seg, idx) => ({
      index: idx,
      startSec: seg.startSec,
      endSec: seg.endSec,
      ar: seg.ar,
      parsed: parseSentenceTokens(seg.en, priorityWordSet, idx, idx),
    }));
  }, [activeEpisode, priorityWordSet]);

  const syncTimeToWords = useCallback(
    (timeSec: number) => {
      setCurrentTimeSec(timeSec);
      if (parsedSegments.length === 0) return;

      let matchedIdx = -1;
      for (let i = 0; i < parsedSegments.length; i++) {
        const seg = parsedSegments[i];
        if (timeSec >= seg.startSec - 0.15 && timeSec <= seg.endSec + 0.15) {
          matchedIdx = i;
          break;
        }
      }

      if (matchedIdx === -1) {
        // Pick nearest segment before currentTimeSec
        for (let i = parsedSegments.length - 1; i >= 0; i--) {
          if (timeSec >= parsedSegments[i].startSec) {
            matchedIdx = i;
            break;
          }
        }
      }

      if (matchedIdx === -1) matchedIdx = 0;

      const seg = parsedSegments[matchedIdx];
      setActiveSegmentIdx(matchedIdx);

      const duration = Math.max(0.4, seg.endSec - seg.startSec);
      if (timeSec < seg.startSec - 0.1) {
        setActiveWordIdx(-1);
      } else if (timeSec > seg.endSec) {
        setActiveWordIdx(Math.max(0, seg.parsed.wordCount - 1));
      } else {
        const progress = Math.max(0, Math.min(0.999, (timeSec - seg.startSec) / duration));
        const wIdx = findWordIndexAtProgress(seg.parsed.intervals, progress);
        if (wIdx >= 0) setActiveWordIdx(wIdx);
      }
    },
    [parsedSegments]
  );

  // Auto-scroll active segment when video/media is playing
  useEffect(() => {
    if (!autoScroll || !isMediaPlaying || playerMode !== 'video') return;
    const el = segmentRefs.current.get(activeSegmentIdx);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeSegmentIdx, autoScroll, isMediaPlaying, playerMode]);

  // Mount & synchronize YouTube IFrame Player when online + youtube episode + video mode
  useEffect(() => {
    const canEmbedYoutube =
      playerMode === 'video' &&
      isOnline &&
      activeEpisode?.sourceType === 'youtube' &&
      Boolean(activeEpisode.youtubeVideoId);

    const stopSyncLoop = () => {
      if (syncRafRef.current !== null) {
        cancelAnimationFrame(syncRafRef.current);
        syncRafRef.current = null;
      }
    };

    if (!canEmbedYoutube || !activeEpisode?.youtubeVideoId) {
      stopSyncLoop();
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      setYtReady(false);
      return;
    }

    let cancelled = false;
    setYtReady(false);
    setYtLoadError(null);

    const tick = () => {
      if (cancelled) return;
      const p = ytPlayerRef.current;
      if (p) {
        try {
          const state = p.getPlayerState();
          const playingState = window.YT?.PlayerState?.PLAYING ?? 1;
          if (state === playingState) {
            const t = p.getCurrentTime();
            if (Number.isFinite(t)) syncTimeToWords(t);
          }
        } catch {
          // player may still be initializing
        }
      }
      syncRafRef.current = requestAnimationFrame(tick);
    };

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !ytHostRef.current) return;
        ytHostRef.current.innerHTML = '';
        const mountDiv = document.createElement('div');
        ytHostRef.current.appendChild(mountDiv);

        const player = new YT.Player(mountDiv, {
          videoId: activeEpisode.youtubeVideoId!,
          width: '100%',
          height: '100%',
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            hl: 'en',
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              setYtReady(true);
              try {
                ev.target.setPlaybackRate(videoSpeed);
              } catch {
                // ignore unsupported speed
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              const playing = window.YT?.PlayerState?.PLAYING ?? 1;
              const ended = window.YT?.PlayerState?.ENDED ?? 0;
              if (ev.data === playing) {
                setIsMediaPlaying(true);
                stopSyncLoop();
                syncRafRef.current = requestAnimationFrame(tick);
              } else {
                setIsMediaPlaying(false);
                stopSyncLoop();
                try {
                  const t = ev.target.getCurrentTime();
                  if (Number.isFinite(t)) syncTimeToWords(t);
                } catch {
                  // ignore
                }
                if (ev.data === ended) {
                  setActiveWordIdx(-1);
                }
              }
            },
            onError: () => {
              if (cancelled) return;
              setYtLoadError(
                'تعذر تشغيل الفيديو المضمّن من يوتيوب (قد يمنع صاحب الفيديو التضمين)، ويمكنك الاستمرار في الاستماع للنص والكلمات بالصوت الذكي المتزامن.'
              );
              setIsMediaPlaying(false);
              stopSyncLoop();
            },
          },
        });

        ytPlayerRef.current = player;
      })
      .catch(() => {
        if (!cancelled) {
          setYtLoadError(
            'تعذر تحميل مشغل يوتيوب حالياً. يمكنك التبديل إلى «القراءة الصوتية المتزامنة» للاستماع للكلمات فوراً.'
          );
        }
      });

    return () => {
      cancelled = true;
      stopSyncLoop();
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
    };
  }, [activeEpisode?.id, activeEpisode?.youtubeVideoId, activeEpisode?.sourceType, isOnline, playerMode, syncTimeToWords]); // eslint-disable-line react-hooks/exhaustive-deps

  // Update YouTube playback speed when changed
  useEffect(() => {
    if (ytPlayerRef.current && ytReady) {
      try {
        ytPlayerRef.current.setPlaybackRate(videoSpeed);
      } catch {
        // ignore
      }
    }
    if (localMediaRef.current) {
      localMediaRef.current.playbackRate = videoSpeed;
    }
  }, [videoSpeed, ytReady]);

  // Sync local uploaded <video>/<audio> element cleanly via requestAnimationFrame
  useEffect(() => {
    if (playerMode !== 'video' || activeEpisode?.sourceType !== 'file' || !activeLocalMedia) {
      return;
    }
    const mediaEl = localMediaRef.current;
    if (!mediaEl) return;

    let rafId: number | null = null;
    const loop = () => {
      if (mediaEl && !mediaEl.paused) {
        syncTimeToWords(mediaEl.currentTime);
        rafId = requestAnimationFrame(loop);
      }
    };

    const handlePlay = () => {
      setIsMediaPlaying(true);
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(loop);
    };
    const handlePauseOrEnd = () => {
      setIsMediaPlaying(false);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      syncTimeToWords(mediaEl.currentTime);
    };

    mediaEl.addEventListener('play', handlePlay);
    mediaEl.addEventListener('pause', handlePauseOrEnd);
    mediaEl.addEventListener('ended', handlePauseOrEnd);
    mediaEl.addEventListener('seeked', handlePauseOrEnd);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      mediaEl.removeEventListener('play', handlePlay);
      mediaEl.removeEventListener('pause', handlePauseOrEnd);
      mediaEl.removeEventListener('ended', handlePauseOrEnd);
      mediaEl.removeEventListener('seeked', handlePauseOrEnd);
    };
  }, [activeEpisode?.id, activeEpisode?.sourceType, activeLocalMedia, playerMode, syncTimeToWords]);

  function saveNewEpisode(ep: ForeignPodcastEpisode) {
    setEpisodes((prev) => {
      // Replace previous episode with same youtubeVideoId if re-extracted
      const filtered = ep.youtubeVideoId
        ? prev.filter((item) => item.youtubeVideoId !== ep.youtubeVideoId)
        : prev;
      const next = [ep, ...filtered].slice(0, MAX_SAVED_EPISODES);
      writeStoredEpisodes(next);
      return next;
    });
    setActiveEpisodeId(ep.id);
  }

  function handleDeleteEpisode(id: string) {
    setEpisodes((prev) => {
      const next = prev.filter((ep) => ep.id !== id);
      writeStoredEpisodes(next);
      if (activeEpisodeId === id) {
        setActiveEpisodeId(next[0]?.id ?? null);
      }
      return next;
    });
    const media = localMediaUrls[id];
    if (media) {
      URL.revokeObjectURL(media.url);
      setLocalMediaUrls((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    }
  }

  async function handleExtractYoutube(overrideUrl?: string) {
    const targetUrl = (overrideUrl ?? youtubeUrlInput).trim();
    if (!targetUrl) {
      setExtractError('يرجى لصق رابط فيديو أو مقطع صوتي من يوتيوب أولاً.');
      return;
    }
    if (!isOnline) {
      setExtractError('استخراج كلمات فيديو جديد من يوتيوب يتطلب اتصالاً بالإنترنت. يمكنك تشغيل الحلقات المحفوظة مسبقاً بالأسفل بدون إنترنت.');
      return;
    }

    setExtractError(null);
    setIsExtracting(true);
    setExtractStatusText('جارٍ تحليل الفيديو واستخراج النص والكلمات الإنجليزية من يوتيوب...');
    try {
      const response = await fetch('/api/podcast/youtube-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        episode?: ForeignPodcastEpisode;
        error?: string;
      };
      if (!response.ok || !data.episode) {
        throw new Error(data.error || 'تعذر استخراج الكلمات من هذا الرابط حالياً.');
      }
      saveNewEpisode(data.episode);
      setPlayerMode('video');
    } catch (err) {
      setExtractError(
        err instanceof Error ? err.message : 'حدث خطأ أثناء استخراج كلمات الفيديو من يوتيوب.'
      );
    } finally {
      setIsExtracting(false);
      setExtractStatusText('');
    }
  }

  async function handlePasteYoutubeUrl() {
    setExtractError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        setYoutubeUrlInput(text.trim());
      } else {
        setExtractError('الحافظة فارغة حالياً.');
      }
    } catch {
      setExtractError('يرجى لصق الرابط مباشرة في الحقل (Ctrl+V أو لصق في الهاتف).');
    }
  }

  async function handleUploadMediaFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_MEDIA_UPLOAD_BYTES) {
      setExtractError(
        `حجم الملف (${formatFileSize(file.size)}) يتجاوز الحد المباشر (16 MB). جرّب مقطعاً أقصر أو رابط يوتيوب.`
      );
      return;
    }
    if (!isOnline) {
      setExtractError('تفريغ مقطع صوتي جديد يتطلب اتصالاً بالإنترنت لاستخراج الكلمات والنص.');
      return;
    }

    setExtractError(null);
    setIsExtracting(true);
    setExtractStatusText(`جارٍ تفريغ "${file.name}" واستخراج كلماته...`);
    try {
      const base64Data = await fileToBase64(file);
      const response = await fetch('/api/podcast/media-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'audio/mpeg',
          base64Data,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        episode?: ForeignPodcastEpisode;
        error?: string;
      };
      if (!response.ok || !data.episode) {
        throw new Error(data.error || 'تعذر استخراج الكلمات من المقطع المحدد.');
      }

      const objectUrl = URL.createObjectURL(file);
      setLocalMediaUrls((prev) => ({
        ...prev,
        [data.episode!.id]: {
          url: objectUrl,
          isVideo: file.type.startsWith('video/'),
          fileName: file.name,
          sizeBytes: file.size,
        },
      }));
      saveNewEpisode(data.episode);
      setPlayerMode('video');
    } catch (err) {
      setExtractError(
        err instanceof Error ? err.message : 'تعذر تحليل المقطع الصوتي أو الفيديو.'
      );
    } finally {
      setIsExtracting(false);
      setExtractStatusText('');
    }
  }

  function handleVideoTogglePlayPause() {
    if (activeEpisode?.sourceType === 'youtube' && ytPlayerRef.current && ytReady) {
      const state = ytPlayerRef.current.getPlayerState();
      const playingState = window.YT?.PlayerState?.PLAYING ?? 1;
      if (state === playingState) {
        ytPlayerRef.current.pauseVideo();
      } else {
        ytPlayerRef.current.playVideo();
      }
      return;
    }

    if (activeEpisode?.sourceType === 'file' && localMediaRef.current) {
      if (localMediaRef.current.paused) {
        void localMediaRef.current.play();
      } else {
        localMediaRef.current.pause();
      }
    }
  }

  function handleSeekToSegment(segIdx: number, startSec: number) {
    setActiveSegmentIdx(segIdx);
    setActiveWordIdx(0);
    setCurrentTimeSec(startSec);

    if (activeEpisode?.sourceType === 'youtube' && ytPlayerRef.current && ytReady) {
      ytPlayerRef.current.seekTo(startSec, true);
      ytPlayerRef.current.playVideo();
      return;
    }

    if (activeEpisode?.sourceType === 'file' && localMediaRef.current) {
      localMediaRef.current.currentTime = startSec;
      void localMediaRef.current.play();
      return;
    }

    // Fallback when video isn't loaded: read segment aloud cleanly
    const targetSeg = parsedSegments[segIdx];
    if (targetSeg) {
      void speakEnglish({
        text: targetSeg.parsed.text,
        voice: selectedVoice,
      });
    }
  }

  function handleRestartVideo() {
    setActiveSegmentIdx(0);
    setActiveWordIdx(0);
    setCurrentTimeSec(0);
    if (activeEpisode?.sourceType === 'youtube' && ytPlayerRef.current && ytReady) {
      ytPlayerRef.current.seekTo(0, true);
      ytPlayerRef.current.playVideo();
    } else if (activeEpisode?.sourceType === 'file' && localMediaRef.current) {
      localMediaRef.current.currentTime = 0;
      void localMediaRef.current.play();
    }
  }

  async function handleClickTranscriptWord(segIdx: number, wordIdx: number, wordText: string) {
    const clean = cleanEnglishToken(wordText);
    if (!clean) return;
    // Pause video momentarily so the learner hears the isolated pronunciation clearly
    if (ytPlayerRef.current && ytReady && isMediaPlaying) {
      ytPlayerRef.current.pauseVideo();
    } else if (localMediaRef.current && !localMediaRef.current.paused) {
      localMediaRef.current.pause();
    }
    setActiveSegmentIdx(segIdx);
    setActiveWordIdx(wordIdx);
    setClickedWordPreview(clean);
    setCopiedTranscriptWord(false);

    void speakEnglish({
      text: clean,
      voice: selectedVoice,
      rate: 0.9,
      onEnd: () => setClickedWordPreview((prev) => (prev === clean ? null : prev)),
      onError: () => setClickedWordPreview((prev) => (prev === clean ? null : prev)),
    });

    const cleanLower = clean.toLowerCase();
    const extractedMatch = activeEpisode?.extractedWords.find(
      (w) => w.word.trim().toLowerCase() === cleanLower
    );
    if (extractedMatch) {
      setInspectedWord({
        word: extractedMatch.word,
        arabicMeaning: extractedMatch.arabicMeaning,
        phonetic: extractedMatch.phonetic,
        partOfSpeech: extractedMatch.partOfSpeech,
        exampleEn: extractedMatch.exampleEn,
        exampleAr: extractedMatch.exampleAr,
        level: extractedMatch.level,
        isLoading: false,
        error: null,
      });
      return;
    }

    const syncHit = lookupWordSynchronously(clean);
    if (syncHit) {
      setInspectedWord({
        ...syncHit,
        isLoading: false,
        error: null,
      });
      return;
    }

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
  }

  function toggleWordSelection(word: string) {
    const lower = word.trim().toLowerCase();
    setSelectedWordKeys((prev) => {
      const next = new Set(prev);
      if (next.has(lower)) next.delete(lower);
      else next.add(lower);
      return next;
    });
  }

  function getSelectedCandidates(): ExtractedWordCandidate[] {
    if (!activeEpisode) return [];
    const chosen = activeEpisode.extractedWords.filter((w) =>
      selectedWordKeys.has(w.word.trim().toLowerCase())
    );
    return chosen.length > 0 ? chosen : activeEpisode.extractedWords;
  }

  function handleSaveEpisodeWords(singleCandidate?: ExtractedWordCandidate): number {
    if (!activeEpisode) return 0;
    const targets = singleCandidate ? [singleCandidate] : getSelectedCandidates();
    if (targets.length === 0) return 0;
    const deckName = activeEpisode.titleEn.slice(0, 42) || 'بودكاست أجنبي';
    const added = onSaveExtractedWords(targets, deckName);
    setWordBannerMsg(
      added > 0
        ? `تم حفظ ${added} كلمة جديدة من البودكاست الأجنبي في قائمتك الشخصية والمكتبة.`
        : 'الكلمات المحددة موجودة مسبقاً في قائمتك الشخصية.'
    );
    return added;
  }

  function handleStudyEpisodeWords() {
    if (!activeEpisode) return;
    const targets = getSelectedCandidates();
    if (targets.length === 0) return;
    const deckName = activeEpisode.titleEn.slice(0, 42) || 'بودكاست أجنبي';
    onStudyAsFlashcards(targets.map((c, idx) => candidateToVocabWord(c, deckName, idx)));
  }

  function handleSendEpisodeWordsToPodcast() {
    if (!activeEpisode) return;
    const targets = getSelectedCandidates();
    if (targets.length === 0) return;
    onUseWordsInPodcast(
      targets.map((w) => ({ word: w.word, arabicMeaning: w.arabicMeaning }))
    );
  }

  const standaloneParagraphs = useMemo(() => {
    if (!activeEpisode) return [];
    return activeEpisode.segments.map((seg) => ({
      en: seg.en,
      ar: seg.ar,
    }));
  }, [activeEpisode]);

  const canPlayOriginalMedia =
    (activeEpisode?.sourceType === 'youtube' && isOnline && Boolean(activeEpisode.youtubeVideoId)) ||
    (activeEpisode?.sourceType === 'file' && Boolean(activeLocalMedia));

  return (
    <div className="space-y-6">
      {/* Top Input Card: YouTube Link / Audio Clip Upload */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white flex items-center gap-2">
                <Youtube className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>بودكاست أجنبي — استخراج كلمات اليوتيوب وتزامن الفيديو</span>
              </h2>
              <span
                className={`text-xs font-extrabold ${
                  isOnline
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-amber-800 dark:text-amber-300'
                }`}
              >
                · {isOnline ? 'متصل (تشغيل الفيديو متاح)' : 'أوفلاين (تشغيل صوتي للنصوص المحفوظة)'}
              </span>
            </div>
            <p className="mt-1.5 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300">
              ضع رابط فيديو أو مقطع صوتي من يوتيوب لاستخراج النص والكلمات الإنجليزية، وتعلم النطق بتزامن الكلمات مباشرة أثناء تشغيل الفيديو (مع إمكانية حفظ الكلمات وتشغيل الصوت أوفلاين).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handlePasteYoutubeUrl()}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/40 px-3.5 py-2 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/50 cursor-pointer"
            >
              <ClipboardPaste className="h-4 w-4" />
              <span>لصق الرابط</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setYoutubeUrlInput(SAMPLE_YOUTUBE_URL);
                void handleExtractYoutube(SAMPLE_YOUTUBE_URL);
              }}
              disabled={isExtracting || !isOnline}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2 text-xs font-extrabold text-violet-800 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/40 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              <span>فيديو تجريبي</span>
            </button>
          </div>
        </div>

        {/* URL Input + Action Buttons */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleExtractYoutube();
          }}
          className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5"
        >
          <div className="relative flex-1">
            <Youtube className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-rose-500" />
            <input
              type="url"
              dir="ltr"
              value={youtubeUrlInput}
              onChange={(e) => {
                setYoutubeUrlInput(e.target.value);
                setExtractError(null);
              }}
              placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
              className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 py-2.5 pe-4 ps-10 font-en text-xs sm:text-sm font-bold text-black dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={isExtracting}
            className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-xs disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isExtracting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>جارٍ الاستخراج...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>استخراج كلمات الفيديو</span>
              </>
            )}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,video/*"
            onChange={(e) => void handleUploadMediaFile(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={isExtracting}
            onClick={() => fileInputRef.current?.click()}
            title="رفع مقطع صوتي أو فيديو من جهازك (MP3 / MP4 / WAV / M4A)"
            className="min-h-[46px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/75 dark:bg-violet-950/35 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-violet-800 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/50 disabled:opacity-55 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="h-4 w-4" />
            <span>رفع مقطع صوتي/فيديو</span>
          </button>
        </form>

        {isExtracting && extractStatusText && (
          <div className="flex items-center gap-2.5 rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50/70 dark:bg-sky-950/35 px-4 py-3 text-xs sm:text-sm font-medium text-blue-900 dark:text-sky-200">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-sky-400 shrink-0" />
            <span>{extractStatusText}</span>
          </div>
        )}

        {extractError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs sm:text-sm font-medium text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <span>{extractError}</span>
          </div>
        )}

        {/* Saved Foreign Podcast Episodes History Strip */}
        {episodes.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-bold">
                <History className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                <span>المقاطع المستخرجة المحفوظة ({episodes.length}):</span>
              </span>
              <span className="text-[11px]">محفوظة على جهازك لتعمل نصوصها وكلماتها حتى بدون إنترنت</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {episodes.map((ep) => {
                const isActive = activeEpisode?.id === ep.id;
                return (
                  <div
                    key={ep.id}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs transition-colors ${
                      isActive
                        ? 'border-blue-500 bg-blue-50/80 dark:bg-sky-950/50 text-blue-900 dark:text-sky-200 font-bold'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveEpisodeId(ep.id)}
                      className="inline-flex items-center gap-1.5 cursor-pointer max-w-[210px]"
                    >
                      {ep.sourceType === 'youtube' ? (
                        <Youtube className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                      ) : (
                        <FileAudio className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                      )}
                      <span dir="ltr" className="font-en truncate">
                        {ep.titleEn}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEpisode(ep.id)}
                      aria-label={`حذف ${ep.titleEn}`}
                      className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer p-0.5"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Empty State when no episode yet */}
      {!activeEpisode && (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 py-14 px-6 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400">
            <Video className="h-6 w-6" />
          </div>
          <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
            ابدأ بإضافة رابط يوتيوب أو مقطع صوتي إنجليزي
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
            سيقوم النظام بتفريغ الحديث الإنجليزي مع توقيت كل جملة، ترجمتها للعربية، واستخراج أهم الكلمات لتتدرب على نطقها متزامناً مع الفيديو أو عبر الصوت الذكي.
          </p>
        </div>
      )}

      {/* Active Episode Player & Synchronized Transcript */}
      {activeEpisode && (
        <>
          {/* Mode Switcher + Episode Title Card */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-300">
                    {activeEpisode.sourceType === 'youtube' ? (
                      <>
                        <Youtube className="h-3.5 w-3.5" />
                        <span>فيديو يوتيوب</span>
                      </>
                    ) : (
                      <>
                        <FileAudio className="h-3.5 w-3.5" />
                        <span>مقطع مرفوع</span>
                      </>
                    )}
                  </span>
                  {activeEpisode.authorName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>القناة: {activeEpisode.authorName}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {activeEpisode.segments.length} مقطع / {activeEpisode.extractedWords.length} كلمة مستخرجة
                  </span>
                </div>

                <h3
                  dir="ltr"
                  className="font-en text-lg sm:text-xl font-extrabold text-black dark:text-white truncate"
                >
                  {activeEpisode.titleEn}
                </h3>
                <p className="text-sm sm:text-base font-extrabold text-blue-800 dark:text-sky-300">
                  {activeEpisode.titleAr}
                </p>
                {activeEpisode.summaryAr && (
                  <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                    <span className="font-extrabold text-violet-800 dark:text-violet-300">ملخص الحلقة: </span>
                    {activeEpisode.summaryAr}
                  </div>
                )}
              </div>

              {/* Switch between Video Sync Mode and Offline/AI Voice Sync Mode */}
              <div className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-1 self-start lg:self-auto shrink-0">
                <button
                  type="button"
                  disabled={!canPlayOriginalMedia}
                  onClick={() => setPlayerMode('video')}
                  className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    playerMode === 'video' && canPlayOriginalMedia
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Video className="h-4 w-4" />
                  <span>تشغيل مع الفيديو متزامناً</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (ytPlayerRef.current && ytReady && isMediaPlaying) {
                      ytPlayerRef.current.pauseVideo();
                    }
                    if (localMediaRef.current && !localMediaRef.current.paused) {
                      localMediaRef.current.pause();
                    }
                    setPlayerMode('tts');
                  }}
                  className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer ${
                    playerMode === 'tts' || !canPlayOriginalMedia
                      ? 'bg-violet-600 text-white shadow-xs'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Headphones className="h-4 w-4" />
                  <span>القراءة الصوتية المتزامنة</span>
                </button>
              </div>
            </div>

            {!isOnline && activeEpisode.sourceType === 'youtube' && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200">
                <WifiOff className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  لا يوجد اتصال بالإنترنت حالياً لتشغيل فيديو اليوتيوب — تم تحويلك تلقائياً إلى وضع القراءة الصوتية المتزامنة لتتمكن من متابعة الكلمات ونطقها بدون نت.
                </span>
              </div>
            )}
          </div>

          {/* MODE A: Synchronized Video / Audio Clip + Live Word Highlighting */}
          {playerMode === 'video' && canPlayOriginalMedia ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Video / Media Column */}
              <div className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 space-y-3.5 shadow-xs">
                {activeEpisode.sourceType === 'youtube' && activeEpisode.youtubeVideoId ? (
                  <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-950">
                    <div ref={ytHostRef} className="h-full w-full" />
                    {!ytReady && !ytLoadError && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white text-xs">
                        <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                        <span>جارٍ تحميل مشغل اليوتيوب...</span>
                      </div>
                    )}
                  </div>
                ) : activeLocalMedia ? (
                  <div className="overflow-hidden rounded-xl bg-slate-950 p-2">
                    {activeLocalMedia.isVideo ? (
                      <video
                        ref={(el) => {
                          localMediaRef.current = el;
                        }}
                        src={activeLocalMedia.url}
                        controls
                        className="w-full rounded-lg aspect-video bg-black"
                      />
                    ) : (
                      <div className="p-3 space-y-2">
                        <div className="flex items-center gap-2 text-xs text-slate-300">
                          <FileAudio className="h-4 w-4 text-sky-400 shrink-0" />
                          <span className="truncate">{activeLocalMedia.fileName}</span>
                        </div>
                        <audio
                          ref={(el) => {
                            localMediaRef.current = el;
                          }}
                          src={activeLocalMedia.url}
                          controls
                          className="w-full"
                        />
                      </div>
                    )}
                  </div>
                ) : null}

                {ytLoadError && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
                    {ytLoadError}
                  </div>
                )}

                {/* Transport & Speed Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleVideoTogglePlayPause}
                      disabled={activeEpisode.sourceType === 'youtube' && !ytReady}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50 cursor-pointer"
                    >
                      {isMediaPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                      <span>{isMediaPlaying ? 'إيقاف مؤقت' : 'تشغيل متزامن'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleRestartVideo}
                      disabled={activeEpisode.sourceType === 'youtube' && !ytReady}
                      title="إعادة من البداية"
                      className="min-h-[42px] inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>من البداية</span>
                    </button>
                  </div>

                  <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 tabular-nums">
                    {formatSeconds(currentTimeSec)}
                  </span>
                </div>

                {/* Speed + Arabic + Auto-Scroll Toggles */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2.5">
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      السرعة:
                    </span>
                    {[0.75, 1, 1.25].map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setVideoSpeed(spd)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-bold cursor-pointer tabular-nums ${
                          videoSpeed === spd
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowArabic((prev) => !prev)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {showArabic ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      <span>{showArabic ? 'إخفاء العربي' : 'إظهار العربي'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAutoScroll((prev) => !prev)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                        autoScroll
                          ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>تتبع تلقائي</span>
                    </button>
                  </div>
                </div>

                {inspectedWord && (
                  <div className="rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50/85 dark:bg-sky-950/40 p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong dir="ltr" className="font-en text-base font-extrabold text-black dark:text-white">
                            {inspectedWord.word}
                          </strong>
                          {inspectedWord.phonetic && (
                            <span dir="ltr" className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300">
                              {inspectedWord.phonetic}
                            </span>
                          )}
                        </div>
                        {inspectedWord.isLoading ? (
                          <p className="inline-flex items-center gap-1 text-xs font-bold text-blue-800 dark:text-sky-300">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            <span>جارٍ الترجمة...</span>
                          </p>
                        ) : inspectedWord.error ? (
                          <p className="text-xs font-bold text-rose-700 dark:text-rose-400">
                            {inspectedWord.error}
                          </p>
                        ) : (
                          <p className="text-xs sm:text-sm font-extrabold text-blue-800 dark:text-sky-300">
                            المعنى: {inspectedWord.arabicMeaning}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label="إغلاق"
                        onClick={() => {
                          setInspectedWord(null);
                          setClickedWordPreview(null);
                        }}
                        className="p-1 rounded-md text-slate-500 hover:text-black cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(inspectedWord.word).catch(() => undefined);
                          setCopiedTranscriptWord(true);
                          window.setTimeout(() => setCopiedTranscriptWord(false), 1500);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-extrabold text-black dark:text-white cursor-pointer"
                      >
                        {copiedTranscriptWord ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedTranscriptWord ? 'نُسخ' : 'نسخ'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void speakEnglish({ text: inspectedWord.word, voice: selectedVoice, rate: 0.9 })}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-sky-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-extrabold text-blue-800 dark:text-sky-300 cursor-pointer"
                      >
                        <Volume2 className="h-3 w-3" />
                        <span>نطق</span>
                      </button>
                      <button
                        type="button"
                        disabled={inspectedWord.isLoading}
                        onClick={() =>
                          handleSaveEpisodeWords({
                            word: inspectedWord.word,
                            arabicMeaning: inspectedWord.arabicMeaning || 'كلمة من الفيديو',
                            partOfSpeech: inspectedWord.partOfSpeech || 'other',
                            phonetic: inspectedWord.phonetic || `/${inspectedWord.word.toLowerCase()}/`,
                            exampleEn: inspectedWord.exampleEn || '',
                            exampleAr: inspectedWord.exampleAr || '',
                            level: inspectedWord.level || 'intermediate',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-extrabold text-white cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="h-3 w-3" />
                        <span>حفظ الكلمة</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Live Word-by-Word Synchronized Transcript Column */}
              <div className="lg:col-span-7 space-y-3 max-h-[680px] overflow-y-auto pe-1">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
                  <span>اضغط على توقيت أي جملة للقفز إليها في الفيديو، أو اضغط أي كلمة لسماع نطقها منفردة.</span>
                </div>

                {parsedSegments.map((seg) => {
                  const isActiveSeg = seg.index === activeSegmentIdx;
                  return (
                    <div
                      key={seg.index}
                      ref={(el) => {
                        if (el) segmentRefs.current.set(seg.index, el);
                        else segmentRefs.current.delete(seg.index);
                      }}
                      className={`rounded-2xl border p-4 transition-colors ${
                        isActiveSeg
                          ? 'border-blue-400 dark:border-sky-600 bg-blue-50/45 dark:bg-sky-950/25 shadow-xs'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <button
                          type="button"
                          onClick={() => handleSeekToSegment(seg.index, seg.startSec)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer tabular-nums ${
                            isActiveSeg
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                          }`}
                        >
                          <Play className="h-3 w-3" />
                          <span>
                            {formatSeconds(seg.startSec)} – {formatSeconds(seg.endSec)}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (speakingSegmentIdx === seg.index) {
                              stopCurrentSpeech();
                              setSpeakingSegmentIdx(null);
                              return;
                            }
                            setSpeakingSegmentIdx(seg.index);
                            void speakEnglish({
                              text: seg.parsed.text,
                              voice: selectedVoice,
                              rate: 0.95,
                              onEnd: () =>
                                setSpeakingSegmentIdx((prev) =>
                                  prev === seg.index ? null : prev
                                ),
                              onError: () =>
                                setSpeakingSegmentIdx((prev) =>
                                  prev === seg.index ? null : prev
                                ),
                            });
                          }}
                          title={
                            speakingSegmentIdx === seg.index
                              ? 'إيقاف نطق الجملة'
                              : 'تشغيل نطق هذه الجملة'
                          }
                          className={`min-h-[36px] inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                            speakingSegmentIdx === seg.index
                              ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 hover:bg-rose-100'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {speakingSegmentIdx === seg.index ? (
                            <>
                              <Square className="h-3 w-3 shrink-0" />
                              <span>إيقاف النطق</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3 w-3 text-blue-600 dark:text-sky-400 shrink-0" />
                              <span>نطق الجملة</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div
                        dir="ltr"
                        className="font-en text-left text-base sm:text-lg font-semibold leading-[1.95] text-black dark:text-white select-text"
                      >
                        {seg.parsed.tokens.map((tok, tokIdx) => {
                          if (!tok.isWord) {
                            return <React.Fragment key={tokIdx}>{tok.text}</React.Fragment>;
                          }

                          const isCurrentWord =
                            isActiveSeg &&
                            tok.wordIndex === activeWordIdx &&
                            (isMediaPlaying || clickedWordPreview !== null || activeWordIdx >= 0);

                          const isAlreadySpoken =
                            isActiveSeg && activeWordIdx > 0 && tok.wordIndex < activeWordIdx;

                          let tokenClass =
                            'hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded px-0.5 transition-all duration-100 cursor-pointer inline-block';

                          if (isCurrentWord) {
                            tokenClass =
                              'bg-amber-300 text-slate-950 dark:bg-amber-400 dark:text-slate-950 font-extrabold ring-2 ring-amber-500/70 rounded-md px-1.5 py-0.5 mx-0.5 shadow-xs scale-[1.03] transition-all duration-75 cursor-pointer inline-block leading-snug';
                          } else if (tok.isPriority && isAlreadySpoken) {
                            tokenClass =
                              'text-emerald-700 dark:text-emerald-400 font-bold underline decoration-emerald-400/70 decoration-2 underline-offset-4 opacity-85 hover:bg-emerald-100/60 dark:hover:bg-emerald-950/50 rounded px-0.5 cursor-pointer inline-block';
                          } else if (tok.isPriority) {
                            tokenClass =
                              'text-emerald-800 dark:text-emerald-300 font-bold bg-emerald-100/80 dark:bg-emerald-950/60 border-b-2 border-emerald-500/70 rounded px-1 hover:bg-emerald-200/70 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer inline-block';
                          } else if (isAlreadySpoken) {
                            tokenClass =
                              'text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded px-0.5 transition-colors cursor-pointer inline-block';
                          }

                          return (
                            <span
                              key={tokIdx}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleClickTranscriptWord(seg.index, tok.wordIndex, tok.text)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleClickTranscriptWord(seg.index, tok.wordIndex, tok.text);
                                }
                              }}
                              title="اضغط لسماع نطق هذه الكلمة"
                              className={tokenClass}
                            >
                              {tok.text}
                            </span>
                          );
                        })}
                      </div>

                      {showArabic && seg.ar && (
                        <div className="mt-3 rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-3.5 py-2 text-xs sm:text-sm font-bold text-blue-900 dark:text-sky-200 leading-relaxed">
                          {seg.ar}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* MODE B: Standalone Word-Synced Audio Player (Works Online with AI Voice & Offline with Browser Voice) */
            <PodcastSyncPlayer
              titleEn={activeEpisode.titleEn}
              titleAr={activeEpisode.titleAr}
              summaryAr={activeEpisode.summaryAr}
              paragraphs={standaloneParagraphs}
              priorityWords={activeEpisode.extractedWords.map((w) => w.word)}
              selectedVoice={selectedVoice}
              existingWordsLower={existingWordsLower}
              onSaveWord={(cand) => handleSaveEpisodeWords(cand)}
            />
          )}

          {/* Extracted Vocabulary Panel from this Video / Clip */}
          {activeEpisode.extractedWords.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4 shadow-xs">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <BookMarked className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      الكلمات المستخرجة من المقطع ({activeEpisode.extractedWords.length})
                    </span>
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    اختر الكلمات لحفظها في قائمتك، دراستها بالبطاقات، أو تحويلها مباشرة لمقال بودكاست مترابط.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedWordKeys(
                        new Set(activeEpisode.extractedWords.map((w) => w.word.trim().toLowerCase()))
                      )
                    }
                    className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-extrabold text-black dark:text-white hover:bg-slate-100 cursor-pointer"
                  >
                    تحديد الكل
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSaveEpisodeWords()}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs sm:text-sm font-extrabold text-black dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>حفظ لقائمتي ({getSelectedCandidates().length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSendEpisodeWordsToPodcast}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs sm:text-sm font-extrabold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
                  >
                    <Headphones className="h-4 w-4" />
                    <span>تأليف مقال بودكاست بهذه الكلمات</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleStudyEpisodeWords}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs sm:text-sm font-extrabold text-white cursor-pointer"
                  >
                    <Layers className="h-4 w-4" />
                    <span>بطاقات تعليمية</span>
                  </button>
                </div>
              </div>

              {wordBannerMsg && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-200"
                >
                  <span>{wordBannerMsg}</span>
                  <button
                    type="button"
                    onClick={() => setWordBannerMsg(null)}
                    className="text-xs font-extrabold hover:underline cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800">
                {activeEpisode.extractedWords.map((item) => {
                  const lower = item.word.trim().toLowerCase();
                  const isSelected = selectedWordKeys.has(lower);
                  const alreadyInList = existingWordsLower.has(lower);
                  return (
                    <div
                      key={lower}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:px-5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleWordSelection(item.word)}
                          aria-label={`تحديد ${item.word}`}
                          className="mt-1.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span
                              dir="ltr"
                              className="font-en text-lg sm:text-xl font-extrabold text-black dark:text-white"
                            >
                              {item.word}
                            </span>
                            {item.phonetic && (
                              <span dir="ltr" className="font-mono text-xs text-slate-500 dark:text-slate-400">
                                {item.phonetic}
                              </span>
                            )}
                            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                              {POS_ARABIC_LABELS[item.partOfSpeech]} · {LEVEL_ARABIC_LABELS[item.level]}
                            </span>
                          </div>
                          <div className="mt-1.5 inline-block rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-3 py-1 text-sm font-extrabold text-blue-800 dark:text-sky-300">
                            {item.arabicMeaning}
                          </div>
                          {item.exampleEn && (
                            <div className="mt-2 rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2 space-y-1 text-xs sm:text-sm">
                              <p dir="ltr" className="font-en text-left font-bold text-black dark:text-white">
                                <span dir="rtl" className="font-ar text-emerald-800 dark:text-emerald-300 font-extrabold me-1.5">
                                  المثال:
                                </span>
                                {item.exampleEn}
                              </p>
                              {item.exampleAr && (
                                <p className="font-bold text-emerald-800 dark:text-emerald-300">{item.exampleAr}</p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void speakEnglish({
                              text: item.word,
                              voice: selectedVoice,
                              onStart: () => setSpeakingWord(lower),
                              onEnd: () => setSpeakingWord(null),
                              onError: () => setSpeakingWord(null),
                            })
                          }
                          className={`min-h-[40px] inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-extrabold cursor-pointer ${
                            speakingWord === lower
                              ? 'border-blue-600 bg-blue-50 dark:bg-sky-950/50 text-blue-800 dark:text-sky-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-black dark:text-white'
                          }`}
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>نطق</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void speakEnglishGraduated({
                              text: item.word,
                              voice: selectedVoice,
                              onStepChange: (r) => setGraduatedRate(r),
                              onStart: () => setSpeakingWord(lower),
                              onEnd: () => {
                                setSpeakingWord(null);
                                setGraduatedRate(null);
                              },
                              onError: () => {
                                setSpeakingWord(null);
                                setGraduatedRate(null);
                              },
                            })
                          }
                          className="min-h-[40px] rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/75 dark:bg-violet-950/35 px-3 py-1.5 text-xs font-extrabold text-violet-800 dark:text-violet-300 cursor-pointer"
                        >
                          {speakingWord === lower && graduatedRate ? `${graduatedRate}x` : 'تدرج'}
                        </button>

                        {alreadyInList ? (
                          <span className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                            <Check className="h-3.5 w-3.5" />
                            <span>في قائمتك</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSaveEpisodeWords(item)}
                            className="min-h-[40px] rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/40 px-3 py-1.5 text-xs font-extrabold text-blue-800 dark:text-sky-300 hover:bg-blue-100 cursor-pointer"
                          >
                            حفظ
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
