import { EnglishDialect, VoiceName } from '../types/vocab';

const clientAudioCache = new Map<string, string>();
const MAX_CLIENT_AUDIO_CACHE = 180;
const inFlightTtsRequests = new Map<string, Promise<string>>();
const TTS_CACHE_STORAGE_NAME = 'vocab-tts-audio-v1';
const TTS_COOLDOWN_STORAGE_KEY = 'vocab_tts_quota_until_v1';

let cloudTtsBlockedUntilMs = 0;
let activeAudio: HTMLAudioElement | null = null;
let activeSequenceToken = 0;

export const SPEECH_RATE_STEPS = [0.6, 0.75, 1.0, 1.25, 1.4] as const;

export function getSpeechRateLabelAr(rate: number): string {
  if (rate <= 0.65) return 'بطيء جداً';
  if (rate <= 0.82) return 'بطيء';
  if (rate < 1.15) return 'عادي';
  if (rate < 1.32) return 'سريع';
  return 'سريع جداً';
}

function setBoundedClientCache(key: string, value: string) {
  if (clientAudioCache.size >= MAX_CLIENT_AUDIO_CACHE) {
    const oldestKey = clientAudioCache.keys().next().value;
    if (oldestKey !== undefined) {
      clientAudioCache.delete(oldestKey);
    }
  }
  clientAudioCache.set(key, value);
}

export function isCloudTtsInCooldown(): boolean {
  const now = Date.now();
  const maxAllowedWindow = now + 15_000;
  if (now < cloudTtsBlockedUntilMs && cloudTtsBlockedUntilMs <= maxAllowedWindow) {
    return true;
  }
  cloudTtsBlockedUntilMs = 0;
  if (typeof window !== 'undefined') {
    try {
      const stored = Number(window.sessionStorage.getItem(TTS_COOLDOWN_STORAGE_KEY) || '0');
      if (Number.isFinite(stored) && now < stored && stored <= maxAllowedWindow) {
        cloudTtsBlockedUntilMs = stored;
        return true;
      }
      if (stored > 0) {
        window.sessionStorage.removeItem(TTS_COOLDOWN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
  return false;
}

export function markCloudTtsCooldown(retryAfterSeconds = 10): void {
  const boundedSeconds = Math.min(Math.max(Math.ceil(retryAfterSeconds || 10), 5), 15);
  const blockedUntil = Date.now() + boundedSeconds * 1000;
  cloudTtsBlockedUntilMs = Math.max(cloudTtsBlockedUntilMs, blockedUntil);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(TTS_COOLDOWN_STORAGE_KEY, String(cloudTtsBlockedUntilMs));
    } catch {
      // Ignore storage errors
    }
  }
}

async function readPersistentTtsCache(cacheKey: string): Promise<string | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await window.caches.open(TTS_CACHE_STORAGE_NAME);
    const reqUrl = `https://tts-cache.local/${encodeURIComponent(cacheKey)}`;
    const match = await cache.match(reqUrl);
    if (!match) return null;
    const text = await match.text();
    return text.startsWith('data:audio/') ? text : null;
  } catch {
    return null;
  }
}

async function writePersistentTtsCache(cacheKey: string, dataUrl: string): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await window.caches.open(TTS_CACHE_STORAGE_NAME);
    const keys = await cache.keys();
    if (keys.length >= MAX_CLIENT_AUDIO_CACHE) {
      await cache.delete(keys[0]);
    }
    const reqUrl = `https://tts-cache.local/${encodeURIComponent(cacheKey)}`;
    await cache.put(
      reqUrl,
      new Response(dataUrl, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    );
  } catch {
    // Non-fatal persistent cache error
  }
}

export interface FetchCloudTtsParams {
  text: string;
  voice?: VoiceName;
  dialect?: EnglishDialect;
  language?: 'en' | 'ar' | 'bilingual';
  slow?: boolean;
}

export async function fetchCloudTtsAudio({
  text,
  voice = 'Kore',
  dialect = 'us',
  language = 'en',
  slow = false,
}: FetchCloudTtsParams): Promise<string> {
  const cleanText = cleanTextForSpeech(text);
  if (!cleanText) {
    throw new Error('النص المطلوب نطقه فارغ.');
  }

  // Single-language audio reuses normal clip and uses HTMLAudioElement.playbackRate for speed control
  const requestSlowVoice = language === 'bilingual' ? Boolean(slow) : false;
  const cacheKey = `${voice}::${dialect}::${language}::${requestSlowVoice ? 'slow' : 'normal'}::${cleanText.toLowerCase()}`;

  const memoryCached = clientAudioCache.get(cacheKey);
  if (memoryCached) return memoryCached;

  const persistedCached = await readPersistentTtsCache(cacheKey);
  if (persistedCached) {
    setBoundedClientCache(cacheKey, persistedCached);
    return persistedCached;
  }

  if (isCloudTtsInCooldown()) {
    throw new Error('TTS_QUOTA_COOLDOWN');
  }

  const inFlight = inFlightTtsRequests.get(cacheKey);
  if (inFlight) return inFlight;

  const requestPromise = (async () => {
    const response = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: cleanText,
        voice,
        dialect,
        language,
        slow: requestSlowVoice,
      }),
    });

    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        retryAfterSeconds?: number;
      };
      if (response.status === 429 || errBody.code === 'TTS_QUOTA_EXHAUSTED') {
        const headerRetry = Number(response.headers.get('Retry-After') || '0');
        const retrySec = errBody.retryAfterSeconds || (Number.isFinite(headerRetry) ? headerRetry : 300);
        markCloudTtsCooldown(retrySec);
      }
      throw new Error(errBody.error || `HTTP ${response.status}`);
    }

    const data = (await response.json()) as { audioBase64?: string; mimeType?: string };
    if (!data.audioBase64) {
      throw new Error('لم يتم استلام الصوت.');
    }

    const dataUrl = `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
    setBoundedClientCache(cacheKey, dataUrl);
    void writePersistentTtsCache(cacheKey, dataUrl);
    return dataUrl;
  })();

  inFlightTtsRequests.set(cacheKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (inFlightTtsRequests.get(cacheKey) === requestPromise) {
      inFlightTtsRequests.delete(cacheKey);
    }
  }
}

export function stopCurrentSpeech() {
  activeSequenceToken += 1;
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export interface SpeakOptions {
  text: string;
  voice?: VoiceName;
  dialect?: EnglishDialect;
  language?: 'en' | 'ar' | 'bilingual';
  slow?: boolean;
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (errMessage: string) => void;
}

export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_~`#>]+/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

async function speakWithBrowserSpeech(
  cleanText: string,
  options: {
    dialect: EnglishDialect;
    language: 'en' | 'ar' | 'bilingual';
    targetRate: number;
    sequenceToken?: number;
    onEnd?: () => void;
    onError?: (errMessage: string) => void;
  },
  fallbackErrMessage: string
): Promise<boolean> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }

  const { dialect, language, targetRate, sequenceToken, onEnd, onError } = options;

  try {
    await new Promise<void>((resolve) => {
      const utterance = new SpeechSynthesisUtterance(cleanText);
      const hasArabicChars = /[\u0600-\u06FF]/.test(cleanText);
      const targetLang =
        language === 'ar' ||
        (language === 'bilingual' && hasArabicChars && !/[A-Za-z]{4,}/.test(cleanText))
          ? 'ar-SA'
          : dialect === 'uk'
            ? 'en-GB'
            : 'en-US';
      utterance.lang = targetLang;

      const voices = window.speechSynthesis.getVoices?.() || [];
      const langPrefix = targetLang.toLowerCase().slice(0, 2);
      const preferredNames =
        langPrefix === 'ar'
          ? ['zariyah', 'hamed', 'salma', 'maged', 'tarik', 'google']
          : targetLang === 'en-GB'
            ? ['libby', 'ryan', 'sonia', 'serena', 'daniel', 'google uk', 'natural', 'neural']
            : ['aria', 'jenny', 'guy', 'andrew', 'samantha', 'google us', 'natural', 'neural', 'microsoft'];

      const matchingLangVoices = voices.filter((v) =>
        v.lang.toLowerCase().startsWith(langPrefix)
      );
      const exactLangVoices = voices.filter(
        (v) => v.lang.toLowerCase() === targetLang.toLowerCase()
      );
      const scoreVoice = (v: SpeechSynthesisVoice) => {
        const lower = v.name.toLowerCase();
        if (lower.includes('espeak') || lower.includes('festival')) return -10;
        let score = 0;
        if (v.lang.toLowerCase() === targetLang.toLowerCase()) score += 10;
        if (lower.includes('natural') || lower.includes('neural') || lower.includes('online')) score += 20;
        if (lower.includes('google') || lower.includes('microsoft')) score += 8;
        if (preferredNames.some((n) => lower.includes(n))) score += 12;
        return score;
      };
      const matchedVoice =
        [...(exactLangVoices.length > 0 ? exactLangVoices : matchingLangVoices)].sort(
          (a, b) => scoreVoice(b) - scoreVoice(a)
        )[0] || null;
      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }
      utterance.rate = Math.max(0.55, Math.min(1.2, targetRate * 0.88));

      let done = false;
      const estimatedMaxMs = Math.max(4000, Math.min(45000, cleanText.length * 140));
      const guardTimer = window.setTimeout(() => complete(), estimatedMaxMs);

      const complete = (msg?: string) => {
        if (done) return;
        done = true;
        window.clearTimeout(guardTimer);
        onEnd?.();
        if (msg) onError?.(msg);
        resolve();
      };

      utterance.onend = () => complete();
      utterance.onerror = (event) => {
        if (event.error === 'interrupted' || event.error === 'canceled') {
          complete();
          return;
        }
        complete(fallbackErrMessage);
      };

      if (sequenceToken !== undefined && sequenceToken !== activeSequenceToken) {
        complete();
        return;
      }
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.speak(utterance);
    });
    return true;
  } catch {
    return false;
  }
}

async function speakEnglishSingle(
  options: SpeakOptions,
  sequenceToken?: number
): Promise<void> {
  const {
    text,
    voice = 'Kore',
    dialect = 'us',
    language = 'en',
    slow = false,
    rate,
    onStart,
    onEnd,
    onError,
  } = options;

  const cleanText = cleanTextForSpeech(text);
  if (!cleanText) return;

  const targetRate =
    typeof rate === 'number' && Number.isFinite(rate)
      ? Math.min(1.5, Math.max(0.5, rate))
      : slow
        ? 0.72
        : 1.0;

  onStart?.();

  try {
    const dataUrl = await fetchCloudTtsAudio({
      text: cleanText,
      voice,
      dialect,
      language,
      slow,
    });

    if (sequenceToken !== undefined && sequenceToken !== activeSequenceToken) {
      onEnd?.();
      return;
    }

    const audioResult = await new Promise<'ok' | 'fallback'>((resolve) => {
      const audio = new Audio(dataUrl);
      audio.playbackRate = targetRate;
      activeAudio = audio;

      let settled = false;
      const finish = (status: 'ok' | 'fallback') => {
        if (settled) return;
        settled = true;
        if (activeAudio === audio) activeAudio = null;
        if (status === 'ok') onEnd?.();
        resolve(status);
      };

      audio.onended = () => finish('ok');
      audio.onerror = () => finish('fallback');
      audio.onpause = () => {
        if (!audio.ended) finish('ok');
      };

      audio.play().catch(() => {
        finish('fallback');
      });
    });

    if (audioResult === 'fallback') {
      if (sequenceToken !== undefined && sequenceToken !== activeSequenceToken) {
        onEnd?.();
        return;
      }
      const spoke = await speakWithBrowserSpeech(
        cleanText,
        { dialect, language, targetRate, sequenceToken, onEnd, onError },
        'تعذر تشغيل الملف الصوتي.'
      );
      if (!spoke) {
        onEnd?.();
        onError?.('تعذر تشغيل الصوت.');
      }
    }
  } catch (err) {
    if (sequenceToken !== undefined && sequenceToken !== activeSequenceToken) {
      onEnd?.();
      return;
    }

    const fallbackMsg = err instanceof Error ? err.message : 'تعذر نطق الكلمة.';
    const spoke = await speakWithBrowserSpeech(
      cleanText,
      { dialect, language, targetRate, sequenceToken, onEnd, onError },
      fallbackMsg
    );
    if (!spoke) {
      onEnd?.();
      onError?.(fallbackMsg);
    }
  }
}

export async function speakEnglish(options: SpeakOptions): Promise<void> {
  if (!options.text.trim()) return;
  stopCurrentSpeech();
  const token = activeSequenceToken;
  await speakEnglishSingle(options, token);
}

export interface GraduatedSpeakOptions {
  text: string;
  voice?: VoiceName;
  dialect?: EnglishDialect;
  rates?: number[];
  onStepChange?: (stepRate: number | null, stepIndex: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (errMessage: string) => void;
}

/**
 * Graduated stepped playback: speaks slowly first, then medium, then natural/fast pace.
 */
export async function speakEnglishGraduated({
  text,
  voice = 'Kore',
  dialect = 'us',
  rates = [0.65, 0.95, 1.25],
  onStepChange,
  onStart,
  onEnd,
  onError,
}: GraduatedSpeakOptions): Promise<void> {
  const cleanText = text.trim();
  if (!cleanText || rates.length === 0) return;

  stopCurrentSpeech();
  const token = activeSequenceToken;
  onStart?.();

  for (let i = 0; i < rates.length; i++) {
    if (token !== activeSequenceToken) break;
    const stepRate = rates[i];
    onStepChange?.(stepRate, i);

    await speakEnglishSingle(
      {
        text: cleanText,
        voice,
        dialect,
        rate: stepRate,
        onError,
      },
      token
    );

    if (token !== activeSequenceToken) break;
    if (i < rates.length - 1) {
      await new Promise((r) => window.setTimeout(r, 240));
    }
  }

  onStepChange?.(null, -1);
  onEnd?.();
}

export interface BilingualWordSpeakOptions {
  wordText: string;
  arabicMeaning: string;
  voice?: VoiceName;
  dialect?: EnglishDialect;
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (errMessage: string) => void;
}

/**
 * Speaks an English word cleanly, pauses briefly, then speaks its Arabic meaning.
 */
export async function speakWordWithArabicMeaning({
  wordText,
  arabicMeaning,
  voice = 'Kore',
  dialect = 'us',
  rate = 1.0,
  onStart,
  onEnd,
  onError,
}: BilingualWordSpeakOptions): Promise<void> {
  const cleanEn = cleanTextForSpeech(wordText);
  const cleanAr = cleanTextForSpeech(arabicMeaning);
  if (!cleanEn && !cleanAr) return;

  stopCurrentSpeech();
  const token = activeSequenceToken;
  onStart?.();

  if (cleanEn) {
    await speakEnglishSingle(
      {
        text: cleanEn,
        voice,
        dialect,
        language: 'en',
        rate,
        onError,
      },
      token
    );
  }

  if (token !== activeSequenceToken) {
    onEnd?.();
    return;
  }

  if (cleanEn && cleanAr) {
    await new Promise((r) => window.setTimeout(r, 220));
  }

  if (token !== activeSequenceToken) {
    onEnd?.();
    return;
  }

  if (cleanAr) {
    await speakEnglishSingle(
      {
        text: cleanAr,
        voice,
        dialect,
        language: 'ar',
        rate: Math.min(1.15, Math.max(0.85, rate)),
        onError,
      },
      token
    );
  }

  onEnd?.();
}

export interface WordListSpeakItem {
  wordText: string;
  arabicMeaning: string;
}

/**
 * Speaks a group of English words and their Arabic meanings one by one,
 * reporting active index so the UI can highlight the word currently playing.
 */
export async function speakWordsListWithMeanings(params: {
  items: WordListSpeakItem[];
  voice?: VoiceName;
  dialect?: EnglishDialect;
  rate?: number;
  includeArabic?: boolean;
  onItemStart?: (index: number) => void;
  onEnd?: () => void;
  onError?: (errMessage: string) => void;
}): Promise<void> {
  const {
    items,
    voice = 'Kore',
    dialect = 'us',
    rate = 1.0,
    includeArabic = true,
    onItemStart,
    onEnd,
    onError,
  } = params;

  if (items.length === 0) return;

  stopCurrentSpeech();
  const token = activeSequenceToken;

  for (let i = 0; i < items.length; i++) {
    if (token !== activeSequenceToken) break;
    onItemStart?.(i);

    const cleanEn = cleanTextForSpeech(items[i].wordText);
    const cleanAr = cleanTextForSpeech(items[i].arabicMeaning);

    if (cleanEn) {
      await speakEnglishSingle(
        {
          text: cleanEn,
          voice,
          dialect,
          language: 'en',
          rate,
          onError,
        },
        token
      );
    }

    if (token !== activeSequenceToken) break;

    if (includeArabic && cleanAr) {
      await new Promise((r) => window.setTimeout(r, 180));
      if (token !== activeSequenceToken) break;
      await speakEnglishSingle(
        {
          text: cleanAr,
          voice,
          dialect,
          language: 'ar',
          rate: Math.min(1.15, Math.max(0.85, rate)),
          onError,
        },
        token
      );
    }

    if (token !== activeSequenceToken) break;
    if (i < items.length - 1) {
      await new Promise((r) => window.setTimeout(r, 280));
    }
  }

  onEnd?.();
}


