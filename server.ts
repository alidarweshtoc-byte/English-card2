import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import dotenv from 'dotenv';
import mammoth from 'mammoth';
import { GoogleGenAI, Type } from '@google/genai';
import {
  classifyAiError,
  extractRetryAfterSecondsFromError,
  generateJsonWithRouter,
  generateMultimodalWithRouter,
  generateTtsWithRouter,
  getAiPoolStatus,
  getPrimaryGeminiClient,
  hasAnyTextAiConfigured,
  hasConfiguredGeminiKey,
  parseJsonSafe,
  streamChatWithRouter,
  transcribeAudioWithRouter,
  withTimeout,
} from './server/aiRouter.ts';
import {
  buildFallbackDailyChallenge,
  buildFallbackPodcastFromWords,
  buildFallbackSentenceExercises,
  buildFallbackStory,
  buildFallbackTutorReply,
  evaluateUserSentenceLocally,
  translateParagraphsFallback,
} from './server/exerciseFallback.ts';
import {
  deleteUserAccount,
  authenticateUser,
  clearPasswordResetChallenge,
  createPasswordResetChallenge,
  createUserAccount,
  enterOrCreateUserAccount,
  findUserByEmail,
  findUserById,
  getLeaderboard,
  getSubscribersCount,
  listAllRegisteredEmailWords,
  parseCookieHeader,
  signSessionToken,
  syncUserEntryToCloudLeaderboard,
  toPublicUser,
  updateUserPasswordByEmail,
  updateUserProfile,
  updateUserStoredData,
  upsertSyncedLeaderboardEntry,
  validateEmail,
  validatePassword,
  verifyAndConsumePasswordResetCode,
  verifySessionToken,
  type SavedSourceFileRecord,
} from './server/accounts.ts';
import {
  isEmailDeliveryConfigured,
  sendIssueReportEmail,
  sendPasswordResetCodeEmail,
} from './server/mailer.ts';
import {
  createCommunityRoom,
  getCommunityRoomSummary,
  listPublicCommunityRooms,
  setupCommunityWebSocket,
} from './server/community.ts';
import {
  estimateWordStrengthFallback,
  listSharedWords,
  syncMissingSharedWords,
  updateSharedWordLevels,
  upsertSharedWords,
  validateSharedWordCandidate,
  type SharedWordCandidateInput,
} from './server/sharedWords.ts';
import {
  buildDualDialectInfo,
  extractReadableTextFromPdfBuffer,
  extractVocabularyFreeLocal,
  getBuiltInDictionaryEntries,
  lookupBuiltInLocalExact,
  searchBuiltInDictionary,
  translateBilingualFree,
  type BilingualDictionaryEntry,
} from './server/freeLexicon.ts';
import {
  adaptCardContextForSpecialty,
  buildDictionaryCsvString,
  deleteSavedDictionaryFile,
  getSafeDictionaryFilePath,
  getSpecialtyEntries,
  getSpecialtyMeta,
  listSavedDictionaryFiles,
  normalizeSpecialty,
  readSavedDictionaryEntries,
  saveDictionaryFileToAppPath,
} from './server/dictionaryStorage.ts';
import { alignSpokenReading } from './src/utils/readingAlign.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// Bounded LRU-like in-memory caches to minimize free-tier API quota usage
function setBoundedCache<T>(cache: Map<string, T>, key: string, value: T, maxSize: number) {
  if (cache.size >= maxSize) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

interface CachedTtsEntry {
  audioBase64: string;
  mimeType: string;
  model?: string;
}

const ttsCache = new Map<string, CachedTtsEntry>();
const MAX_TTS_CACHE = 250;
const ttsInFlight = new Map<string, Promise<{ audioBase64: string; mimeType: string; model: string }>>();
const TTS_CACHE_DIR = path.resolve(__dirname, 'data', 'tts-cache');
const MAX_DISK_TTS_FILES = 200;

function getSafeTtsCacheFilePath(cacheKey: string, ext: 'wav' | 'mp3'): string | null {
  try {
    if (!fs.existsSync(TTS_CACHE_DIR)) {
      fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
    }
    const hash = crypto.createHash('sha256').update(cacheKey).digest('hex');
    const resolved = path.resolve(TTS_CACHE_DIR, `${hash}.${ext}`);
    if (!resolved.startsWith(TTS_CACHE_DIR + path.sep)) {
      return null;
    }
    return resolved;
  } catch {
    return null;
  }
}

function readDiskTtsCache(cacheKey: string): CachedTtsEntry | null {
  const candidates: Array<{ ext: 'mp3' | 'wav'; mimeType: string }> = [
    { ext: 'mp3', mimeType: 'audio/mpeg' },
    { ext: 'wav', mimeType: 'audio/wav' },
  ];
  for (const item of candidates) {
    const filePath = getSafeTtsCacheFilePath(cacheKey, item.ext);
    if (!filePath) continue;
    try {
      if (!fs.existsSync(filePath)) continue;
      const buf = fs.readFileSync(filePath);
      if (buf.length < 44) continue;
      return {
        audioBase64: buf.toString('base64'),
        mimeType: item.mimeType,
      };
    } catch {
      // continue checking other formats
    }
  }
  return null;
}

function writeDiskTtsCache(cacheKey: string, base64Audio: string, mimeType: string): void {
  const ext: 'mp3' | 'wav' = mimeType.toLowerCase().includes('wav') ? 'wav' : 'mp3';
  const filePath = getSafeTtsCacheFilePath(cacheKey, ext);
  if (!filePath) return;
  try {
    const buf = Buffer.from(base64Audio, 'base64');
    if (buf.length < 44) return;
    const files = fs.readdirSync(TTS_CACHE_DIR);
    if (files.length >= MAX_DISK_TTS_FILES) {
      let oldestFile: string | null = null;
      let oldestMtime = Infinity;
      for (const f of files) {
        if (!f.endsWith('.wav') && !f.endsWith('.mp3')) continue;
        const candidate = path.resolve(TTS_CACHE_DIR, f);
        if (!candidate.startsWith(TTS_CACHE_DIR + path.sep)) continue;
        const stat = fs.statSync(candidate);
        if (stat.mtimeMs < oldestMtime) {
          oldestMtime = stat.mtimeMs;
          oldestFile = candidate;
        }
      }
      if (oldestFile) {
        fs.unlinkSync(oldestFile);
      }
    }
    fs.writeFileSync(filePath, buf);
  } catch {
    // Non-fatal disk cache failure
  }
}

function setTtsCache(key: string, entry: CachedTtsEntry) {
  setBoundedCache(ttsCache, key, entry, MAX_TTS_CACHE);
  writeDiskTtsCache(key, entry.audioBase64, entry.mimeType);
}

const extractCache = new Map<
  string,
  { sourceSummary: string; preservedLayoutText?: string; words: ExtractedItem[] }
>();
const MAX_EXTRACT_CACHE = 80;

const dailyChallengeCache = new Map<string, Record<string, unknown>>();
const MAX_DAILY_CACHE = 60;

function classifyGeminiHttpError(error: unknown) {
  return classifyAiError(error);
}

interface ExtractRequestBody {
  mode: 'text' | 'image' | 'file';
  text?: string;
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  preserveFormatting?: boolean;
  specialty?: string;
}

interface ExtractedItem {
  word: string;
  arabicMeaning: string;
  partOfSpeech: string;
  phonetic: string;
  phoneticUs?: string;
  phoneticUk?: string;
  spellingUk?: string;
  exampleEn: string;
  exampleAr: string;
  level: string;
  usageContext?: {
    synonym: string;
    collocation: string;
    collocationAr: string;
    dailySituationAr: string;
  };
}

const VALID_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '25mb' }));

  // Lightweight gzip compression for JSON API payloads > 1KB (zero dependency overhead)
  app.use('/api', (req, res, next) => {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/i.test(acceptEncoding)) {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return origJson(body);
      }
      const serialized = JSON.stringify(body);
      if (typeof serialized !== 'string' || Buffer.byteLength(serialized, 'utf8') < 1024) {
        return origJson(body);
      }
      zlib.gzip(serialized, { level: 6 }, (err, compressed) => {
        if (err || res.headersSent) {
          origJson(body);
          return;
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.send(compressed);
      });
      return res;
    }) as typeof res.json;
    next();
  });

  const SESSION_COOKIE_NAME = 'mufradat_session';

  function isRequestHttps(req: express.Request): boolean {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(req.secure || forwardedProto === 'https');
  }

  function setSessionCookie(req: express.Request, res: express.Response, token: string) {
    const isHttps = isRequestHttps(req);
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? 'none' : 'lax',
      // Partitioned attribute for cross-site iframe preview compatibility
      ...(isHttps ? { partitioned: true } : {}),
      maxAge: 30 * 24 * 60 * 60 * 1000,
      path: '/',
    });
  }

  function clearSessionCookie(req: express.Request, res: express.Response) {
    const isHttps = isRequestHttps(req);
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? 'none' : 'lax',
      ...(isHttps ? { partitioned: true } : {}),
      path: '/',
    });
  }

  function getAuthenticatedSession(req: express.Request) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const bearerToken = authHeader.slice(7).trim();
      const verified = verifySessionToken(bearerToken);
      if (verified) return { session: verified, token: bearerToken, viaCookie: false };
    }
    const cookies = parseCookieHeader(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken) {
      const verified = verifySessionToken(cookieToken);
      if (verified) return { session: verified, token: cookieToken, viaCookie: true };
    }
    return null;
  }

  function verifySameOriginOrHeader(req: express.Request): boolean {
    if (req.get('X-Requested-With') === 'XMLHttpRequest') return true;
    const origin = req.get('Origin');
    const host = req.get('X-Forwarded-Host') || req.get('Host');
    if (origin && host) {
      try {
        return new URL(origin).host === host;
      } catch {
        return false;
      }
    }
    return false;
  }

  let cachedVersionInfo: { version: string; checkedAt: number } | null = null;

  function collectSourceFileStats(dirPath: string, hash: crypto.Hash, prefix: string): void {
    if (!fs.existsSync(dirPath)) return;
    const entries = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const entry of entries) {
      if (
        entry.name === 'node_modules' ||
        entry.name === 'dist' ||
        entry.name === 'dev-dist' ||
        entry.name === '.git'
      ) {
        continue;
      }
      const fullPath = path.join(dirPath, entry.name);
      const relKey = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        collectSourceFileStats(fullPath, hash, relKey);
      } else if (entry.isFile()) {
        try {
          const stat = fs.statSync(fullPath);
          hash.update(`${relKey}:${stat.size}:${Math.round(stat.mtimeMs)};`);
        } catch {
          // ignore transient file reads
        }
      }
    }
  }

  function computeAppBuildVersion(): string {
    const now = Date.now();
    if (cachedVersionInfo && now - cachedVersionInfo.checkedAt < 1500) {
      return cachedVersionInfo.version;
    }

    const isDevMode = process.env.NODE_ENV !== 'production';
    const hash = crypto.createHash('sha256');
    const distIndex = path.resolve(__dirname, 'dist', 'index.html');
    const distSwFile = path.resolve(__dirname, 'dist', 'sw.js');
    const publicSwPushFile = path.resolve(__dirname, 'public', 'sw-push.js');

    if (!isDevMode && fs.existsSync(distIndex)) {
      hash.update('prod:');
      hash.update(fs.readFileSync(distIndex));
      const distAssetsDir = path.resolve(__dirname, 'dist', 'assets');
      if (fs.existsSync(distAssetsDir)) {
        const assetFiles = fs.readdirSync(distAssetsDir).sort();
        hash.update(assetFiles.join(','));
      }
      if (fs.existsSync(distSwFile)) {
        hash.update(fs.readFileSync(distSwFile));
      }
      if (fs.existsSync(publicSwPushFile)) {
        hash.update(fs.readFileSync(publicSwPushFile));
      }
    } else {
      hash.update('dev:');
      const rootWatchFiles = [
        'package.json',
        'index.html',
        'vite.config.ts',
        'server.ts',
        'firebase-applet-config.json',
      ];
      for (const relName of rootWatchFiles) {
        const filePath = path.resolve(__dirname, relName);
        try {
          const stat = fs.statSync(filePath);
          hash.update(`${relName}:${stat.size}:${Math.round(stat.mtimeMs)};`);
        } catch {
          // ignore missing optional file
        }
      }
      collectSourceFileStats(path.resolve(__dirname, 'src'), hash, 'src');
      collectSourceFileStats(path.resolve(__dirname, 'public'), hash, 'public');
    }

    const version = hash.digest('hex').slice(0, 16);
    cachedVersionInfo = { version, checkedAt: now };
    return version;
  }

  function injectAppVersionMeta(html: string, version: string): string {
    const safeVersion = version.replace(/[^a-zA-Z0-9_-]/g, '');
    const metaTag = `<meta name="english-card-version" content="${safeVersion}" />`;
    if (html.includes('name="english-card-version"')) {
      return html.replace(/<meta\s+name="english-card-version"\s+content="[^"]*"\s*\/?>/i, metaTag);
    }
    if (html.includes('</head>')) {
      return html.replace('</head>', `  ${metaTag}\n  </head>`);
    }
    return `${metaTag}\n${html}`;
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ai: getAiPoolStatus() });
  });

  app.get('/api/ai/status', (_req, res) => {
    res.json(getAiPoolStatus());
  });

  app.get('/api/app-version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Surrogate-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({
      version: computeAppBuildVersion(),
      devMode: process.env.NODE_ENV !== 'production',
      checkedAt: Date.now(),
    });
  });

  // Always prevent browsers & installed PWAs from caching service workers or manifest
  app.get(['/sw.js', '/dev-sw.js', '/sw-push.js', '/manifest.webmanifest'], (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Surrogate-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Lightweight brute-force protection for email/password login
  const loginFailures = new Map<string, { count: number; resetAt: number }>();
  const LOGIN_WINDOW_MS = 5 * 60 * 1000;
  const MAX_LOGIN_FAILURES = 12;

  function getLoginRateKey(req: express.Request, identifier: string): string {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    return `${ip}:${identifier.slice(0, 64)}`;
  }

  function isLoginRateLimited(key: string): boolean {
    const entry = loginFailures.get(key);
    if (!entry) return false;
    if (Date.now() > entry.resetAt) {
      loginFailures.delete(key);
      return false;
    }
    return entry.count >= MAX_LOGIN_FAILURES;
  }

  function recordLoginFailure(key: string) {
    const now = Date.now();
    const existing = loginFailures.get(key);
    if (!existing || now > existing.resetAt) {
      loginFailures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    } else {
      existing.count += 1;
    }
  }

  function syncEmailWordsToSharedLibrary(words: unknown[], contributorName: string) {
    if (!Array.isArray(words) || words.length === 0) return;
    const validCandidates: Array<{
      word: string;
      wordLower: string;
      arabicMeaning: string;
      partOfSpeech: 'noun' | 'verb' | 'adjective' | 'adverb' | 'phrase' | 'other';
      phonetic: string;
      exampleEn: string;
      exampleAr: string;
      level: 'beginner' | 'intermediate' | 'advanced';
      deck: string;
    }> = [];
    for (const raw of words.slice(0, 500)) {
      if (!raw || typeof raw !== 'object') continue;
      const check = validateSharedWordCandidate(raw as SharedWordCandidateInput);
      if (check.valid) {
        validCandidates.push(check.cleaned);
      }
    }
    if (validCandidates.length > 0) {
      syncMissingSharedWords(validCandidates, contributorName);
    }
  }

  // Email + Easy Password Registration
  app.post('/api/auth/register', (req, res) => {
    try {
      const { email, password, initialData } = (req.body || {}) as {
        email?: string;
        password?: string;
        initialData?: {
          words?: unknown[];
          savedFiles?: SavedSourceFileRecord[];
          savedPodcasts?: unknown[];
          savedCustomPodcasts?: unknown[];
          savedStories?: unknown[];
          selectedVoice?: string;
          dailyProgress?: { completedDates: string[]; streak: number; totalCompleted: number };
        };
      };

      const result = createUserAccount({
        email: String(email ?? ''),
        password: String(password ?? ''),
        initialData: initialData
          ? {
              words: Array.isArray(initialData.words) ? initialData.words : [],
              savedFiles: Array.isArray(initialData.savedFiles) ? initialData.savedFiles : [],
              savedPodcasts: Array.isArray(initialData.savedPodcasts)
                ? initialData.savedPodcasts
                : [],
              savedCustomPodcasts: Array.isArray(initialData.savedCustomPodcasts)
                ? initialData.savedCustomPodcasts
                : [],
              savedStories: Array.isArray(initialData.savedStories) ? initialData.savedStories : [],
              selectedVoice: initialData.selectedVoice || 'Kore',
              dailyProgress: initialData.dailyProgress ?? {
                completedDates: [],
                streak: 0,
                totalCompleted: 0,
              },
            }
          : undefined,
      });

      if (!result.ok) {
        const fail = result as { ok: false; status: number; error: string };
        res.status(fail.status).json({ error: fail.error });
        return;
      }

      syncEmailWordsToSharedLibrary(result.user.data.words, result.user.username);

      const token = signSessionToken(result.user);
      setSessionCookie(req, res, token);

      res.status(201).json({
        user: toPublicUser(result.user),
        token,
        data: result.user.data,
        lastSyncAtMs: result.user.data.updatedAtMs ?? Date.now(),
        subscribersCount: getSubscribersCount(),
      });
    } catch (error) {
      console.error('Error in /api/auth/register:', error);
      res.status(500).json({ error: 'تعذر إنشاء الحساب حالياً. حاول مجدداً.' });
    }
  });

  // Email + Password Login (supports legacy username accounts seamlessly)
  app.post('/api/auth/login', (req, res) => {
    try {
      const { email, username, password } = (req.body || {}) as {
        email?: string;
        username?: string;
        password?: string;
      };

      const identifier = String(email ?? username ?? '').trim().toLowerCase();
      const rateKey = getLoginRateKey(req, identifier);
      if (isLoginRateLimited(rateKey)) {
        res.status(429).json({
          error: 'محاولات دخول متكررة. يرجى الانتظار بضع دقائق ثم المحاولة مجدداً.',
        });
        return;
      }

      const result = authenticateUser({
        email: typeof email === 'string' ? email : undefined,
        username: typeof username === 'string' ? username : undefined,
        password: String(password ?? ''),
      });

      if (!result.ok) {
        recordLoginFailure(rateKey);
        const fail = result as { ok: false; status: number; error: string };
        res.status(fail.status).json({ error: fail.error });
        return;
      }

      loginFailures.delete(rateKey);
      syncUserEntryToCloudLeaderboard(result.user, result.user.data);
      const token = signSessionToken(result.user);
      setSessionCookie(req, res, token);

      res.json({
        user: toPublicUser(result.user),
        token,
        data: result.user.data,
        lastSyncAtMs: result.user.data.updatedAtMs ?? Date.now(),
        subscribersCount: getSubscribersCount(),
      });
    } catch (error) {
      console.error('Error in /api/auth/login:', error);
      res.status(500).json({ error: 'تعذر تسجيل الدخول حالياً.' });
    }
  });

  // Unified One-Step Email Entry: Sign in if registered, or automatically create account & email space
  app.post('/api/auth/enter', (req, res) => {
    try {
      const { email, password, initialData } = (req.body || {}) as {
        email?: string;
        password?: string;
        initialData?: {
          words?: unknown[];
          savedFiles?: SavedSourceFileRecord[];
          savedPodcasts?: unknown[];
          savedCustomPodcasts?: unknown[];
          savedStories?: unknown[];
          selectedVoice?: string;
          dailyProgress?: { completedDates: string[]; streak: number; totalCompleted: number };
        };
      };

      const identifier = String(email ?? '').trim().toLowerCase();
      const rateKey = getLoginRateKey(req, identifier);
      if (isLoginRateLimited(rateKey)) {
        res.status(429).json({
          error: 'محاولات دخول متكررة. يرجى الانتظار بضع دقائق ثم المحاولة مجدداً.',
        });
        return;
      }

      const result = enterOrCreateUserAccount({
        email: String(email ?? ''),
        password: String(password ?? ''),
        initialData: initialData
          ? {
              words: Array.isArray(initialData.words) ? initialData.words : [],
              savedFiles: Array.isArray(initialData.savedFiles) ? initialData.savedFiles : [],
              savedPodcasts: Array.isArray(initialData.savedPodcasts)
                ? initialData.savedPodcasts
                : [],
              savedCustomPodcasts: Array.isArray(initialData.savedCustomPodcasts)
                ? initialData.savedCustomPodcasts
                : [],
              savedStories: Array.isArray(initialData.savedStories) ? initialData.savedStories : [],
              selectedVoice: initialData.selectedVoice || 'Kore',
              dailyProgress: initialData.dailyProgress ?? {
                completedDates: [],
                streak: 0,
                totalCompleted: 0,
              },
            }
          : undefined,
      });

      if (!result.ok) {
        if (result.status === 401) {
          recordLoginFailure(rateKey);
        }
        const fail = result as { ok: false; status: number; error: string };
        res.status(fail.status).json({ error: fail.error });
        return;
      }

      loginFailures.delete(rateKey);
      if (result.isNewAccount && result.user.data.words.length > 0) {
        syncEmailWordsToSharedLibrary(result.user.data.words, result.user.username);
      }
      syncUserEntryToCloudLeaderboard(result.user, result.user.data);

      const token = signSessionToken(result.user);
      setSessionCookie(req, res, token);

      res.status(result.isNewAccount ? 201 : 200).json({
        user: toPublicUser(result.user),
        token,
        data: result.user.data,
        isNewAccount: result.isNewAccount,
        lastSyncAtMs: result.user.data.updatedAtMs ?? Date.now(),
        subscribersCount: getSubscribersCount(),
      });
    } catch (error) {
      console.error('Error in /api/auth/enter:', error);
      res.status(500).json({ error: 'تعذر فتح الحساب حالياً. حاول مجدداً.' });
    }
  });

  // Current Authenticated Session
  app.get('/api/auth/me', (req, res) => {
    const auth = getAuthenticatedSession(req);
    if (!auth) {
      res.json({ user: null });
      return;
    }
    const user = findUserById(auth.session.uid);
    if (!user) {
      clearSessionCookie(req, res);
      res.json({ user: null });
      return;
    }
    res.json({
      user: toPublicUser(user),
      token: auth.token,
      data: user.data,
      lastSyncAtMs: user.data.updatedAtMs ?? user.createdAt,
      subscribersCount: getSubscribersCount(),
    });
  });

  // Delete account (required by the app stores)
  app.post('/api/auth/delete-account', (req, res) => {
    if (!verifySameOriginOrHeader(req)) {
      res.status(403).json({ error: 'طلب غير مصرح به.' });
      return;
    }
    const auth = getAuthenticatedSession(req);
    if (!auth) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
      return;
    }
    deleteUserAccount(auth.session.uid);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Logout
  app.post('/api/auth/logout', (req, res) => {
    if (!verifySameOriginOrHeader(req)) {
      res.status(403).json({ error: 'طلب غير مصرح به.' });
      return;
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Forgot Password: Send 6-digit verification code to registered email
  const forgotPasswordIpLimiter = new Map<string, { count: number; resetAt: number }>();

  app.post('/api/auth/forgot-password', async (req, res) => {
    try {
      if (!verifySameOriginOrHeader(req)) {
        res.status(403).json({ error: 'طلب غير مصرح به.' });
        return;
      }

      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      const ipEntry = forgotPasswordIpLimiter.get(ip);
      if (ipEntry && now < ipEntry.resetAt && ipEntry.count >= 12) {
        res.status(429).json({
          error: 'تم إرسال طلبات كثيرة من هذا الجهاز. يرجى الانتظار بضع دقائق.',
        });
        return;
      }
      if (!ipEntry || now >= ipEntry.resetAt) {
        forgotPasswordIpLimiter.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
      } else {
        ipEntry.count += 1;
      }

      const { email } = (req.body || {}) as { email?: string };
      const eCheck = validateEmail(String(email ?? ''));
      if (!eCheck.valid) {
        res.status(400).json({ error: eCheck.error || 'يرجى إدخال بريد إلكتروني صحيح.' });
        return;
      }

      if (!isEmailDeliveryConfigured()) {
        res.status(503).json({
          error:
            'خدمة إرسال أكواد التفعيل غير مهيأة حالياً على الخادم. يرجى إضافة بيانات البريد (RESEND_API_KEY أو إعدادات SMTP) في متغيرات البيئة.',
        });
        return;
      }

      const user = findUserByEmail(eCheck.emailLower);
      if (user && user.email) {
        const challenge = createPasswordResetChallenge(eCheck.emailLower);
        if (!challenge.ok) {
          const fail = challenge as {
            ok: false;
            status: number;
            retryAfterSeconds?: number;
            error: string;
          };
          res.status(fail.status).json({
            error: fail.error,
            retryAfterSeconds: fail.retryAfterSeconds,
          });
          return;
        }

        try {
          await sendPasswordResetCodeEmail({
            toEmail: user.email,
            username: user.username,
            code: challenge.code,
            expiresMinutes: challenge.expiresMinutes,
          });
        } catch (sendErr) {
          clearPasswordResetChallenge(eCheck.emailLower);
          console.error('Failed to send password reset code:', sendErr);
          res.status(500).json({
            error: 'تعذر إرسال كود التفعيل إلى البريد الإلكتروني حالياً. يرجى المحاولة بعد قليل.',
          });
          return;
        }
      }

      res.json({
        ok: true,
        expiresMinutes: 10,
        message:
          'إذا كان هذا البريد مسجلاً في التطبيق، فقد تم إرسال كود التفعيل المكون من 6 أرقام إليه. افحص صندوق الوارد والرسائل غير المرغوب فيها.',
      });
    } catch (error) {
      console.error('Error in /api/auth/forgot-password:', error);
      res.status(500).json({ error: 'تعذر معالجة طلب استرجاع كلمة المرور حالياً.' });
    }
  });

  // Reset Password: Verify 6-digit email code, update password, preserve all email data, and sign in
  app.post('/api/auth/reset-password', (req, res) => {
    try {
      if (!verifySameOriginOrHeader(req)) {
        res.status(403).json({ error: 'طلب غير مصرح به.' });
        return;
      }

      const { email, code, newPassword } = (req.body || {}) as {
        email?: string;
        code?: string;
        newPassword?: string;
      };

      const eCheck = validateEmail(String(email ?? ''));
      if (!eCheck.valid) {
        res.status(400).json({ error: eCheck.error || 'يرجى إدخال بريد إلكتروني صحيح.' });
        return;
      }

      const pCheck = validatePassword(String(newPassword ?? ''));
      if (!pCheck.valid) {
        res.status(400).json({ error: pCheck.error || 'كلمة المرور غير صالحة.' });
        return;
      }

      const codeCheck = verifyAndConsumePasswordResetCode({
        email: eCheck.emailLower,
        code: String(code ?? ''),
      });
      if (!codeCheck.ok) {
        const fail = codeCheck as { ok: false; status: number; error: string };
        res.status(fail.status).json({ error: fail.error });
        return;
      }

      const updated = updateUserPasswordByEmail(eCheck.emailLower, String(newPassword ?? ''));
      if (!updated.ok) {
        const fail = updated as { ok: false; status: number; error: string };
        res.status(fail.status).json({ error: fail.error });
        return;
      }

      const token = signSessionToken(updated.user);
      setSessionCookie(req, res, token);

      res.json({
        user: toPublicUser(updated.user),
        token,
        data: updated.user.data,
        subscribersCount: getSubscribersCount(),
      });
    } catch (error) {
      console.error('Error in /api/auth/reset-password:', error);
      res.status(500).json({ error: 'تعذر تحديث كلمة المرور حالياً.' });
    }
  });

  const ISSUE_REPORT_RECIPIENT = (
    process.env.ISSUE_REPORT_EMAIL || 'engalibaba313@gmail.com'
  ).trim();
  const ISSUE_REPORTS_FILE = path.resolve(process.cwd(), 'data', 'issue-reports.json');
  const issueReportIpLimiter = new Map<string, { count: number; resetAt: number }>();

  function persistIssueReportRecord(record: {
    id: string;
    category: string;
    message: string;
    reporterName: string;
    reporterEmail?: string;
    userAgent?: string;
    deliveredViaEmail: boolean;
    createdAt: number;
  }) {
    try {
      const dir = path.dirname(ISSUE_REPORTS_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      let existing: unknown[] = [];
      if (fs.existsSync(ISSUE_REPORTS_FILE)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(ISSUE_REPORTS_FILE, 'utf-8'));
          if (Array.isArray(parsed)) existing = parsed;
        } catch {
          existing = [];
        }
      }
      const next = [record, ...existing].slice(0, 500);
      fs.writeFileSync(ISSUE_REPORTS_FILE, JSON.stringify(next, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to persist issue report backup:', err);
    }
  }

  // User Problem / Feedback Report Endpoint -> delivers to engalibaba313@gmail.com
  app.post('/api/report-issue', async (req, res) => {
    try {
      if (!verifySameOriginOrHeader(req)) {
        res.status(403).json({ error: 'طلب غير مصرح به.' });
        return;
      }

      const ip = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
      const now = Date.now();
      const entry = issueReportIpLimiter.get(ip);
      if (entry && now < entry.resetAt && entry.count >= 8) {
        res.status(429).json({
          error: 'تم إرسال عدة بلاغات مؤخراً. يرجى الانتظار بضع دقائق قبل الإرسال مجدداً.',
        });
        return;
      }
      if (!entry || now >= entry.resetAt) {
        issueReportIpLimiter.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
      } else {
        entry.count += 1;
      }

      const body = (req.body || {}) as {
        category?: string;
        message?: string;
        reporterEmail?: string;
        reporterName?: string;
      };

      const cleanMessage = String(body.message ?? '').trim().slice(0, 2500);
      if (cleanMessage.length < 5) {
        res.status(400).json({ error: 'يرجى كتابة تفاصيل المشكلة أو الملاحظة (5 أحرف على الأقل).' });
        return;
      }

      const cleanCategory =
        String(body.category ?? 'مشكلة تقنية أو خطأ').trim().slice(0, 80) || 'مشكلة تقنية أو خطأ';

      const auth = getAuthenticatedSession(req);
      const authUser = auth ? findUserById(auth.session.uid) : null;

      let cleanReporterEmail: string | undefined;
      const rawEmail = String(body.reporterEmail ?? '').trim();
      if (rawEmail) {
        const eCheck = validateEmail(rawEmail);
        if (!eCheck.valid) {
          res.status(400).json({ error: eCheck.error || 'البريد الإلكتروني المدخل غير صالح.' });
          return;
        }
        cleanReporterEmail = eCheck.emailLower;
      } else if (authUser?.email) {
        cleanReporterEmail = authUser.email;
      }

      const cleanReporterName =
        String(body.reporterName ?? '').trim().slice(0, 60) ||
        authUser?.username ||
        'مستخدم التطبيق';

      const userAgent = String(req.headers['user-agent'] || '').slice(0, 220);

      let deliveredViaEmail = false;
      if (isEmailDeliveryConfigured()) {
        try {
          await sendIssueReportEmail({
            toEmail: ISSUE_REPORT_RECIPIENT,
            category: cleanCategory,
            message: cleanMessage,
            reporterName: cleanReporterName,
            reporterEmail: cleanReporterEmail,
            userAgent,
          });
          deliveredViaEmail = true;
        } catch (emailErr) {
          console.error('Issue report email delivery failed, falling back to local backup:', emailErr);
        }
      }

      persistIssueReportRecord({
        id: `rep-${now}-${crypto.randomBytes(3).toString('hex')}`,
        category: cleanCategory,
        message: cleanMessage,
        reporterName: cleanReporterName,
        reporterEmail: cleanReporterEmail,
        userAgent,
        deliveredViaEmail,
        createdAt: now,
      });

      const mailSubject = encodeURIComponent(`[English Card] ${cleanCategory}`);
      const mailBody = encodeURIComponent(
        `المرسل: ${cleanReporterName}${cleanReporterEmail ? ` (${cleanReporterEmail})` : ''}\nالتصنيف: ${cleanCategory}\n\nالملاحظة:\n${cleanMessage}`
      );
      const mailtoFallbackUrl = `mailto:${ISSUE_REPORT_RECIPIENT}?subject=${mailSubject}&body=${mailBody}`;

      res.json({
        ok: true,
        deliveredVia: deliveredViaEmail ? 'email' : 'saved_fallback',
        mailtoFallbackUrl,
        message: deliveredViaEmail
          ? `تم إرسال ملاحظتك بنجاح إلى البريد الإلكتروني (${ISSUE_REPORT_RECIPIENT}). شكراً لمساهمتك!`
          : `تم تسجيل بلاغك وحفظه بنجاح، ويمكنك إرساله فوراً بالبريد إلى (${ISSUE_REPORT_RECIPIENT}) عبر الزر أدناه.`,
      });
    } catch (error) {
      console.error('Error in POST /api/report-issue:', error);
      res.status(500).json({ error: 'تعذر إرسال الملاحظة حالياً. حاول مجدداً.' });
    }
  });

  // Sync Authenticated User Data (Words, Saved Files, Voice, Daily Streak)
  app.put('/api/user/data', (req, res) => {
    const auth = getAuthenticatedSession(req);
    if (!auth) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول لحفظ التغييرات في حسابك.' });
      return;
    }
    if (auth.viaCookie && !verifySameOriginOrHeader(req)) {
      res.status(403).json({ error: 'طلب غير مصرح به.' });
      return;
    }

    const body = (req.body || {}) as {
      words?: unknown[];
      savedFiles?: SavedSourceFileRecord[];
      savedPodcasts?: unknown[];
      savedCustomPodcasts?: unknown[];
      savedStories?: unknown[];
      selectedVoice?: string;
      dailyProgress?: { completedDates: string[]; streak: number; totalCompleted: number };
    };

    const wordsList = Array.isArray(body.words) ? body.words : [];
    const updateRes = updateUserStoredData(auth.session.uid, {
      words: wordsList,
      savedFiles: Array.isArray(body.savedFiles) ? body.savedFiles : [],
      savedPodcasts: Array.isArray(body.savedPodcasts) ? body.savedPodcasts : [],
      savedCustomPodcasts: Array.isArray(body.savedCustomPodcasts) ? body.savedCustomPodcasts : [],
      savedStories: Array.isArray(body.savedStories) ? body.savedStories : [],
      selectedVoice: typeof body.selectedVoice === 'string' ? body.selectedVoice : 'Kore',
      dailyProgress: body.dailyProgress ?? {
        completedDates: [],
        streak: 0,
        totalCompleted: 0,
      },
    });

    if (!updateRes.ok) {
      res.status(404).json({ error: 'الحساب غير موجود.' });
      return;
    }

    syncEmailWordsToSharedLibrary(wordsList, auth.session.username || 'مستخدم');
    res.json({
      ok: true,
      lastSyncAtMs: updateRes.updatedAtMs,
      subscribersCount: getSubscribersCount(),
    });
  });

  // Update Authenticated User Profile (Display Name & Avatar)
  app.put('/api/user/profile', (req, res) => {
    const auth = getAuthenticatedSession(req);
    if (!auth) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول لتعديل بيانات الحساب.' });
      return;
    }
    if (auth.viaCookie && !verifySameOriginOrHeader(req)) {
      res.status(403).json({ error: 'طلب غير مصرح به.' });
      return;
    }

    const body = (req.body || {}) as {
      username?: unknown;
      avatarDataUrl?: unknown;
    };

    const result = updateUserProfile(auth.session.uid, {
      username: body.username,
      avatarDataUrl: body.avatarDataUrl,
    });

    if (!result.ok) {
      const fail = result as { ok: false; status: number; error: string };
      res.status(fail.status).json({ error: fail.error });
      return;
    }

    const freshToken = signSessionToken(result.user);
    setSessionCookie(req, res, freshToken);

    res.json({
      user: toPublicUser(result.user),
      token: freshToken,
      lastSyncAtMs: Date.now(),
      subscribersCount: getSubscribersCount(),
    });
  });

  // Sync any signed-in learner (Google or Email) into the unified server Leaderboard
  app.post('/api/leaderboard/sync', (req, res) => {
    try {
      if (!verifySameOriginOrHeader(req)) {
        res.status(403).json({ error: 'طلب غير مصرح به.' });
        return;
      }
      const body = (req.body || {}) as {
        id?: string;
        uid?: string;
        email?: string;
        username?: string;
        avatarDataUrl?: string;
        xp?: number;
        levelNumber?: number;
        levelTitleAr?: string;
        wordsCount?: number;
        masteredCount?: number;
        totalReviews?: number;
        streak?: number;
      };
      const recordId = String(body.uid || body.id || '').trim();
      if (!recordId && !body.email) {
        res.status(400).json({ error: 'بيانات المتعلم غير مكتملة.' });
        return;
      }
      const savedEntry = upsertSyncedLeaderboardEntry({
        id: recordId,
        email: typeof body.email === 'string' ? body.email : undefined,
        username: typeof body.username === 'string' ? body.username : 'متعلم',
        avatarDataUrl: typeof body.avatarDataUrl === 'string' ? body.avatarDataUrl : undefined,
        xp: Number(body.xp) || 0,
        levelNumber: Number(body.levelNumber) || 1,
        levelTitleAr: typeof body.levelTitleAr === 'string' ? body.levelTitleAr : undefined,
        wordsCount: Number(body.wordsCount) || 0,
        masteredCount: Number(body.masteredCount) || 0,
        totalReviews: Number(body.totalReviews) || 0,
        streak: Number(body.streak) || 0,
      });
      res.json({
        ok: Boolean(savedEntry),
        subscribersCount: getSubscribersCount(),
      });
    } catch (error) {
      console.error('Error in POST /api/leaderboard/sync:', error);
      res.status(500).json({ error: 'تعذر مزامنة الترتيب حالياً.' });
    }
  });

  // Public Study & Level Leaderboard (Zero emails exposed)
  app.get('/api/leaderboard', (_req, res) => {
    try {
      const entries = getLeaderboard();
      res.json({
        entries,
        totalUsers: entries.length,
      });
    } catch (error) {
      console.error('Error in GET /api/leaderboard:', error);
      res.status(500).json({ error: 'تعذر تحميل قائمة المتصدرين حالياً.' });
    }
  });

      type ExtractPart =
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
        | { fileData: { fileUri: string; mimeType: string } };

      const EXTRACT_INSTRUCTION_PROMPT = `You are an expert bilingual English-Arabic lexicographer and language teacher.
Analyze the provided input (text, document, or image) and extract the most useful English vocabulary words or key phrasal expressions for an Arabic-speaking learner.

Rules:
1. Extract up to 25 distinct, meaningful English words or short idiomatic phrases from the input. Skip trivial stopwords like "the", "a", "an", "is", "in", "of" unless they are part of a meaningful phrase or the user specifically listed very basic single words.
2. If the user pasted a direct list of words (even basic ones), include ALL of them (up to 35).
3. Normalize each word to clean base/dictionary form where appropriate (keep specific forms if clearly intended as vocabulary items) with clean capitalization (lowercase for common words, capitalized for proper nouns).
4. Provide:
   - word: The English word or short expression.
   - arabicMeaning: Clear, accurate, natural Arabic translation (include 1-2 core meanings separated by " / " if helpful).
   - partOfSpeech: One of "noun", "verb", "adjective", "adverb", "phrase", "other".
   - phonetic: Accurate IPA pronunciation enclosed in slashes, e.g., "/ˈel.ə.kwənt/".
   - exampleEn: A clear, natural, modern English sentence demonstrating the word in context.
   - exampleAr: Accurate Arabic translation of exampleEn.
   - level: Classify strictly by the lexical strength and CEFR difficulty of the word itself:
     * "beginner": High-frequency everyday basic words (A1-A2, e.g., book, water, happy, walk, buy, friend).
     * "intermediate": Practical workplace, study, media, and moderately nuanced words (B1-B2, e.g., collaborate, efficient, deadline, strategy, opportunity).
     * "advanced": Strong academic, literary, formal, technical, or low-frequency expressive words/idioms (C1-C2, e.g., resilient, paradigm, ubiquitous, articulate, mitigate, unprecedented).
5. Also return a short 1-sentence Arabic summary of the extracted source in "sourceSummary".`;

      async function executeVocabExtraction(
        parts: ExtractPart[],
        options?: { timeoutMs?: number; textOnlyPrompt?: string }
      ) {
        const schema = {
          type: Type.OBJECT,
          properties: {
            sourceSummary: {
              type: Type.STRING,
              description: 'A short Arabic summary describing what was extracted.',
            },
            preservedLayoutText: {
              type: Type.STRING,
              description:
                'Optional formatted excerpt of headings, tables, and lists preserving the uploaded document layout.',
            },
            words: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  arabicMeaning: { type: Type.STRING },
                  partOfSpeech: { type: Type.STRING },
                  phonetic: { type: Type.STRING },
                  exampleEn: { type: Type.STRING },
                  exampleAr: { type: Type.STRING },
                  level: { type: Type.STRING },
                },
                required: [
                  'word',
                  'arabicMeaning',
                  'partOfSpeech',
                  'phonetic',
                  'exampleEn',
                  'exampleAr',
                  'level',
                ],
              },
            },
          },
          required: ['sourceSummary', 'words'],
        };

        type ExtractParsed = {
          sourceSummary?: string;
          preservedLayoutText?: string;
          words?: ExtractedItem[];
        };

        let parsed: ExtractParsed;
        if (options?.textOnlyPrompt) {
          const { data } = await generateJsonWithRouter<ExtractParsed>({
            prompt: `${options.textOnlyPrompt}\n\nReturn JSON object with keys "sourceSummary", optional "preservedLayoutText", and "words" array (each item: word, arabicMeaning, partOfSpeech, phonetic, exampleEn, exampleAr, level).`,
            responseSchema: schema,
            timeoutMs: options.timeoutMs ?? 16000,
            label: 'extract-vocab-text',
          });
          parsed = data;
        } else {
          const { text } = await generateMultimodalWithRouter({
            contents: [{ role: 'user', parts }],
            responseSchema: schema,
            jsonMode: true,
            timeoutMs: options?.timeoutMs ?? 25000,
            label: 'extract-vocab-media',
          });
          parsed = parseJsonSafe<ExtractParsed>(text);
        }

        const seen = new Set<string>();
        const cleanedWords: ExtractedItem[] = [];
        for (const item of parsed.words ?? []) {
          const normalized = (item.word ?? '').trim();
          if (!normalized) continue;
          const lower = normalized.toLowerCase();
          if (seen.has(lower)) continue;
          seen.add(lower);

          const pos = ['noun', 'verb', 'adjective', 'adverb', 'phrase', 'other'].includes(
            (item.partOfSpeech ?? '').toLowerCase()
          )
            ? (item.partOfSpeech ?? 'other').toLowerCase()
            : 'other';

          const level = ['beginner', 'intermediate', 'advanced'].includes(
            (item.level ?? '').toLowerCase()
          )
            ? (item.level ?? 'intermediate').toLowerCase()
            : 'intermediate';

          const cleanPhonetic = (item.phonetic ?? '').trim() || `/${lower}/`;
          const dualDialect = buildDualDialectInfo(normalized, cleanPhonetic);
          const cleanArabic = (item.arabicMeaning ?? '').trim();

          cleanedWords.push({
            word: normalized,
            arabicMeaning: cleanArabic,
            partOfSpeech: pos,
            phonetic: dualDialect.phoneticUs,
            phoneticUs: dualDialect.phoneticUs,
            phoneticUk: dualDialect.phoneticUk,
            spellingUk: dualDialect.spellingUk,
            exampleEn: (item.exampleEn ?? '').trim(),
            exampleAr: (item.exampleAr ?? '').trim(),
            level,
          });
        }

        return { parsed, cleanedWords };
      }

      function handleExtractionError(res: express.Response, error: unknown, routeLabel: string) {
        console.error(`Error in ${routeLabel}:`, error);
        const errObj = error as { status?: number; message?: string };
        const message = errObj?.message || (error instanceof Error ? error.message : '');
        const status = errObj?.status;

        if (status === 429 || message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
          res.status(429).json({
            error: 'الخادم مزدحم مؤقتاً. يمكنك لصق النص مباشرة للاستخراج الفوري عبر القاموس المدمج المجاني.',
          });
          return;
        }
        res.status(500).json({
          error: 'تعذر استخراج الكلمات من هذا الملف حالياً. يمكنك لصق النص مباشرة أو رفع ملف نصي/PDF نصي للاستخراج المجاني فوراً.',
        });
      }

      const CHUNK_UPLOAD_DIR = path.resolve(os.tmpdir(), 'mufradat-uploads');
      const MAX_UPLOAD_BYTES = 65 * 1024 * 1024;
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

      function ensureChunkUploadDir() {
        if (!fs.existsSync(CHUNK_UPLOAD_DIR)) {
          fs.mkdirSync(CHUNK_UPLOAD_DIR, { recursive: true });
        }
      }

      function getSafeChunkPath(uploadId: string): string | null {
        if (!UUID_RE.test(uploadId)) return null;
        ensureChunkUploadDir();
        const target = path.resolve(CHUNK_UPLOAD_DIR, `${uploadId}.bin`);
        if (!target.startsWith(CHUNK_UPLOAD_DIR + path.sep)) return null;
        return target;
      }

      // Periodically remove stale temporary chunk uploads (> 10 mins)
      setInterval(() => {
        try {
          if (!fs.existsSync(CHUNK_UPLOAD_DIR)) return;
          const cutoff = Date.now() - 10 * 60 * 1000;
          for (const entry of fs.readdirSync(CHUNK_UPLOAD_DIR)) {
            const full = path.resolve(CHUNK_UPLOAD_DIR, entry);
            if (!full.startsWith(CHUNK_UPLOAD_DIR + path.sep)) continue;
            const stat = fs.statSync(full);
            if (stat.mtimeMs < cutoff) {
              fs.rmSync(full, { force: true });
            }
          }
        } catch {
          // ignore cleanup failure
        }
      }, 5 * 60 * 1000).unref();

      // Chunk receiver for large compressed files (> 10MB, up to 65MB)
      app.post(
        '/api/extract-vocab-chunk',
        express.raw({ type: 'application/octet-stream', limit: '8mb' }),
        (req, res) => {
          try {
            const rawId = String(req.headers['x-upload-id'] || '').trim();
            const uploadId = rawId || crypto.randomUUID();
            const chunkPath = getSafeChunkPath(uploadId);
            if (!chunkPath) {
              res.status(400).json({ error: 'معرف الرفع غير صالح.' });
              return;
            }
            const chunkBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
            if (chunkBuf.length === 0) {
              res.status(400).json({ error: 'الجزء المرفوع فارغ.' });
              return;
            }

            const existingSize = fs.existsSync(chunkPath) ? fs.statSync(chunkPath).size : 0;
            if (existingSize + chunkBuf.length > MAX_UPLOAD_BYTES) {
              fs.rmSync(chunkPath, { force: true });
              res.status(413).json({ error: 'حجم الملف يتجاوز الحد الأقصى المسموح (65 ميجابايت).' });
              return;
            }

            fs.appendFileSync(chunkPath, chunkBuf);
            res.json({ ok: true, uploadId, receivedBytes: existingSize + chunkBuf.length });
          } catch (error) {
            console.error('Error in /api/extract-vocab-chunk:', error);
            res.status(500).json({ error: 'تعذر استلام جزء الملف.' });
          }
        }
      );

      // Binary / chunked / gzipped file extraction (supports up to 60MB files)
      app.post(
        '/api/extract-vocab-file',
        express.raw({ type: 'application/octet-stream', limit: '15mb' }),
        async (req, res) => {
          let tempChunkPath: string | null = null;
          let tempPdfPath: string | null = null;
          let uploadedGeminiFileName: string | null = null;
          let aiClient: GoogleGenAI | null = null;

          try {
            const rawUploadId = String(req.headers['x-upload-id'] || '').trim();
            const rawFileName = String(req.headers['x-file-name'] || 'document');
            let fileName = 'document';
            try {
              fileName = decodeURIComponent(rawFileName).slice(0, 180);
            } catch {
              fileName = rawFileName.slice(0, 180);
            }
            const lowerName = fileName.toLowerCase();
            const mimeType = String(req.headers['x-mime-type'] || 'application/octet-stream').slice(
              0,
              120
            );
            const isGzipped = String(req.headers['x-compressed'] || '').toLowerCase() === 'gzip';
            const keepLayout = String(req.headers['x-preserve-formatting'] || 'true') !== 'false';

            let fileBuffer: Buffer;
            if (rawUploadId) {
              const safePath = getSafeChunkPath(rawUploadId);
              if (!safePath || !fs.existsSync(safePath)) {
                res.status(400).json({ error: 'انتهت جلسة رفع الملف. يرجى إعادة المحاولة.' });
                return;
              }
              tempChunkPath = safePath;
              fileBuffer = fs.readFileSync(safePath);
            } else {
              fileBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
            }

            if (fileBuffer.length === 0) {
              res.status(400).json({ error: 'لم يتم استلام محتوى الملف.' });
              return;
            }

            if (isGzipped) {
              try {
                fileBuffer = zlib.gunzipSync(fileBuffer, { maxOutputLength: MAX_UPLOAD_BYTES });
              } catch {
                res.status(400).json({ error: 'تعذر فك ضغط الملف المرفوع أو أنه يتجاوز الحد المسموح.' });
                return;
              }
            }

            if (fileBuffer.length > MAX_UPLOAD_BYTES) {
              res.status(413).json({ error: 'حجم الملف يتجاوز الحد الأقصى المسموح (65 ميجابايت).' });
              return;
            }

            const parts: ExtractPart[] = [];
            let fallbackReadableText: string | null = null;
            let textOnlyPrompt: string | undefined;
            const useGemini = hasConfiguredGeminiKey();
            const useAnyTextAi = hasAnyTextAiConfigured();

            if (
              lowerName.endsWith('.docx') ||
              mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            ) {
              const result = await mammoth.extractRawText({ buffer: fileBuffer });
              const extractedDocText = (result.value ?? '').trim();
              if (!extractedDocText) {
                res.status(400).json({ error: 'لم يتم العثور على نص مقروء داخل ملف Word.' });
                return;
              }
              fallbackReadableText = extractedDocText;
              textOnlyPrompt = `${EXTRACT_INSTRUCTION_PROMPT}\n\n${
                keepLayout
                  ? 'Preserve the original section headings, lists, and reading order from the DOCX content, and also include a concise "preservedLayoutText" summary preserving headings/lists.'
                  : ''
              }\nExtracted text from DOCX file (${fileName}):\n"""\n${extractedDocText.slice(0, 30000)}\n"""`;
              parts.push({ text: textOnlyPrompt });
            } else if (mimeType === 'application/pdf' || lowerName.endsWith('.pdf')) {
              if (fileBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
                res.status(400).json({ error: 'الملف المرفوع لا يبدو كملف PDF صالح.' });
                return;
              }

              fallbackReadableText = extractReadableTextFromPdfBuffer(fileBuffer);

              if (useGemini) {
                aiClient = getPrimaryGeminiClient();
                const pdfPrompt = `${EXTRACT_INSTRUCTION_PROMPT}

PDF Formatting & Layout Rules:
- Read all pages of the attached PDF carefully${keepLayout ? ' while strictly preserving the document structure (headings, numbered lists, multi-column tables, word-to-meaning rows, and original sequence)' : ''}.
- If the PDF contains an English/Arabic vocabulary table or glossary, preserve each exact English term paired with its listed Arabic translation and context sentence in the original order.
- Also provide "preservedLayoutText": a clean, readable plain-text/Markdown reconstruction (up to 2000 characters) of the key PDF sections, headings, and lists preserving the original formatting.`;

                if (fileBuffer.length <= 14 * 1024 * 1024) {
                  parts.push({
                    inlineData: {
                      mimeType: 'application/pdf',
                      data: fileBuffer.toString('base64'),
                    },
                  });
                } else {
                  // Large PDFs (>14MB) use Gemini Files API cleanly
                  ensureChunkUploadDir();
                  tempPdfPath = path.resolve(CHUNK_UPLOAD_DIR, `${crypto.randomUUID()}.pdf`);
                  fs.writeFileSync(tempPdfPath, fileBuffer);
                  let uploaded = await aiClient.files.upload({
                    file: tempPdfPath,
                    config: { mimeType: 'application/pdf', displayName: fileName },
                  });
                  uploadedGeminiFileName = uploaded.name || null;

                  let attempts = 0;
                  while (uploaded.state === 'PROCESSING' && uploaded.name && attempts < 15) {
                    await new Promise((r) => setTimeout(r, 1000));
                    uploaded = await aiClient.files.get({ name: uploaded.name });
                    attempts += 1;
                  }

                  if (uploaded.uri && uploaded.state !== 'FAILED') {
                    parts.push({
                      fileData: {
                        fileUri: uploaded.uri,
                        mimeType: uploaded.mimeType || 'application/pdf',
                      },
                    });
                  }
                }
                if (parts.length > 0) {
                  parts.push({ text: pdfPrompt });
                }
              }
            } else if (mimeType.startsWith('image/')) {
              parts.push({
                inlineData: {
                  mimeType,
                  data: fileBuffer.toString('base64'),
                },
              });
              parts.push({
                text: `${EXTRACT_INSTRUCTION_PROMPT}\n\nExtract the English vocabulary words from this image.`,
              });
            } else {
              const decodedText = fileBuffer.toString('utf-8').trim();
              if (!decodedText) {
                res.status(400).json({ error: 'الملف فارغ أو لا يحتوي على نص مقروء.' });
                return;
              }
              fallbackReadableText = decodedText;
              textOnlyPrompt = `${EXTRACT_INSTRUCTION_PROMPT}\n\n${
                keepLayout
                  ? 'Preserve headings, columns, and line structure from this file and include a concise formatted preview in "preservedLayoutText".'
                  : ''
              }\nContent from uploaded file (${fileName}):\n"""\n${decodedText.slice(0, 30000)}\n"""`;
              parts.push({ text: textOnlyPrompt });
            }

            const canRunAi = textOnlyPrompt ? useAnyTextAi : useGemini && parts.length > 0;
            if (canRunAi && parts.length > 0) {
              try {
                const { parsed, cleanedWords } = await executeVocabExtraction(parts, {
                  timeoutMs: fallbackReadableText ? 14000 : 28000,
                  textOnlyPrompt,
                });
                if (cleanedWords.length > 0) {
                  res.json({
                    sourceSummary:
                      parsed.sourceSummary || `تم استخراج ${cleanedWords.length} كلمة بنجاح.`,
                    preservedLayoutText:
                      typeof parsed.preservedLayoutText === 'string' &&
                      parsed.preservedLayoutText.trim()
                        ? parsed.preservedLayoutText.trim().slice(0, 3000)
                        : undefined,
                    words: cleanedWords,
                  });
                  return;
                }
              } catch (geminiErr) {
                if (!fallbackReadableText || fallbackReadableText.length < 3) {
                  throw geminiErr;
                }
              }
            }

            if (fallbackReadableText && fallbackReadableText.length >= 2) {
              const freeResult = await extractVocabularyFreeLocal(fallbackReadableText);
              if (freeResult.words.length === 0) {
                res.status(422).json({
                  error: 'لم يتم العثور على كلمات إنجليزية واضحة في الملف المدخل. جرّب ملفاً أوضح.',
                });
                return;
              }
              res.json({
                ...freeResult,
                extractionMode: 'free-dictionary',
              });
              return;
            }

            res.status(422).json({
              error:
                'هذا الملف عبارة عن صورة أو PDF مصوّر لا يحتوي على نص قابل للنسخ. يرجى لصق النص مباشرة أو رفع ملف نصي/Word للاستخراج المجاني الفوري.',
            });
          } catch (error) {
            handleExtractionError(res, error, '/api/extract-vocab-file');
          } finally {
            if (tempChunkPath && fs.existsSync(tempChunkPath)) {
              fs.rmSync(tempChunkPath, { force: true });
            }
            if (tempPdfPath && fs.existsSync(tempPdfPath)) {
              fs.rmSync(tempPdfPath, { force: true });
            }
            if (uploadedGeminiFileName && aiClient) {
              void aiClient.files.delete({ name: uploadedGeminiFileName }).catch(() => {
                // ignore remote cleanup error
              });
            }
          }
        }
      );

      app.post('/api/extract-vocab', async (req, res) => {
        try {
          const body = req.body as ExtractRequestBody;

          if (!body || !body.mode) {
            res.status(400).json({ error: 'يرجى تحديد طريقة الإدخال بشكل صحيح.' });
            return;
          }

          const parts: ExtractPart[] = [];
          let fallbackReadableText: string | null = null;
          let textOnlyPrompt: string | undefined;
          let textCacheKey: string | null = null;
          const useGemini = hasConfiguredGeminiKey();
          const useAnyTextAi = hasAnyTextAiConfigured();

          if (body.mode === 'text') {
            const cleanText = (body.text ?? '').trim();
            if (!cleanText) {
              res.status(400).json({ error: 'يرجى كتابة أو لصق نص أو كلمات إنجليزية أولاً.' });
              return;
            }
            const specialty = normalizeSpecialty(body.specialty);
            const specialtyMeta = getSpecialtyMeta(specialty);
            fallbackReadableText = cleanText;
            if (cleanText.length <= 4000) {
              textCacheKey = crypto
                .createHash('sha256')
                .update(`${specialty}::${cleanText.toLowerCase()}`)
                .digest('hex');
              const cached = extractCache.get(textCacheKey);
              if (cached) {
                res.json(cached);
                return;
              }
            }
            const specialtyHint =
              specialty !== 'general'
                ? `\nProfessional Specialty Context: ${specialtyMeta.englishDomain} (${specialtyMeta.label}). Tailor every "exampleEn" sentence, "exampleAr" translation, and "arabicMeaning" nuance specifically to this professional domain.`
                : '';
            textOnlyPrompt = `${EXTRACT_INSTRUCTION_PROMPT}${specialtyHint}\n\nUser input text:\n"""\n${cleanText.slice(0, 20000)}\n"""`;
            parts.push({ text: textOnlyPrompt });
          } else if (body.mode === 'image') {
            if (!body.base64Data || !body.mimeType) {
              res.status(400).json({ error: 'بيانات الصورة غير مكتملة. يرجى رفع صورة صالحة.' });
              return;
            }
            if (!body.mimeType.startsWith('image/')) {
              res.status(400).json({ error: 'الملف المرفوع ليس صورة صالحة.' });
              return;
            }
            parts.push({
              inlineData: {
                mimeType: body.mimeType,
                data: body.base64Data,
              },
            });
            parts.push({
              text: `${EXTRACT_INSTRUCTION_PROMPT}\n\nRead all visible English text or vocabulary from the attached image carefully and extract the English vocabulary items with their Arabic meanings.`,
            });
          } else if (body.mode === 'file') {
            if (!body.base64Data) {
              res.status(400).json({ error: 'لم يتم استلام محتوى الملف.' });
              return;
            }
            const fileName = (body.fileName ?? '').toLowerCase();
            const mimeType = body.mimeType || 'application/octet-stream';
            const fileBuffer = Buffer.from(body.base64Data, 'base64');
            const keepLayout = body.preserveFormatting !== false;

            if (fileBuffer.length > 20 * 1024 * 1024) {
              res.status(400).json({ error: 'استخدم مسار الرفع المضغوط للملفات الكبيرة.' });
              return;
            }

            if (
              fileName.endsWith('.docx') ||
              mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            ) {
              const result = await mammoth.extractRawText({ buffer: fileBuffer });
              const extractedDocText = (result.value ?? '').trim();
              if (!extractedDocText) {
                res.status(400).json({ error: 'لم يتم العثور على نص مقروء داخل ملف Word.' });
                return;
              }
              fallbackReadableText = extractedDocText;
              textOnlyPrompt = `${EXTRACT_INSTRUCTION_PROMPT}\n\n${
                keepLayout
                  ? 'Preserve the original section headings, lists, and reading order from the DOCX content, and also include a concise "preservedLayoutText" summary preserving headings/lists.'
                  : ''
              }\nExtracted text from DOCX file (${body.fileName}):\n"""\n${extractedDocText.slice(0, 25000)}\n"""`;
              parts.push({ text: textOnlyPrompt });
            } else if (mimeType === 'application/pdf' || fileName.endsWith('.pdf')) {
              if (fileBuffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
                res.status(400).json({ error: 'الملف المرفوع لا يبدو كملف PDF صالح.' });
                return;
              }
              fallbackReadableText = extractReadableTextFromPdfBuffer(fileBuffer);
              parts.push({
                inlineData: {
                  mimeType: 'application/pdf',
                  data: body.base64Data,
                },
              });
              parts.push({
                text: `${EXTRACT_INSTRUCTION_PROMPT}

PDF Formatting & Layout Rules:
- Read all pages of the attached PDF carefully${keepLayout ? ' while strictly preserving the document structure (headings, numbered lists, multi-column tables, word-to-meaning rows, and original sequence)' : ''}.
- If the PDF contains an English/Arabic vocabulary table or glossary, preserve each exact English term paired with its listed Arabic translation and context sentence in the original order.
- Also provide "preservedLayoutText": a clean, readable plain-text/Markdown reconstruction (up to 2000 characters) of the key PDF sections, headings, and lists preserving the original formatting.`,
              });
            } else if (mimeType.startsWith('image/')) {
              parts.push({
                inlineData: {
                  mimeType,
                  data: body.base64Data,
                },
              });
              parts.push({
                text: `${EXTRACT_INSTRUCTION_PROMPT}\n\nExtract the English vocabulary words from this image.`,
              });
            } else {
              const decodedText = fileBuffer.toString('utf-8').trim();
              if (!decodedText) {
                res.status(400).json({ error: 'الملف فارغ أو لا يحتوي على نص مقروء.' });
                return;
              }
              fallbackReadableText = decodedText;
              textOnlyPrompt = `${EXTRACT_INSTRUCTION_PROMPT}\n\n${
                keepLayout
                  ? 'Preserve headings, columns, and line structure from this file and include a concise formatted preview in "preservedLayoutText".'
                  : ''
              }\nContent from uploaded file (${body.fileName || 'document'}):\n"""\n${decodedText.slice(0, 25000)}\n"""`;
              parts.push({ text: textOnlyPrompt });
            }
          } else {
            res.status(400).json({ error: 'وضع استخراج غير مدعوم.' });
            return;
          }

          const canRunAi = textOnlyPrompt ? useAnyTextAi : useGemini;
          if (canRunAi) {
            try {
              const { parsed, cleanedWords } = await executeVocabExtraction(parts, {
                timeoutMs: fallbackReadableText ? 14000 : 28000,
                textOnlyPrompt,
              });

              if (cleanedWords.length > 0) {
                const payload = {
                  sourceSummary:
                    parsed.sourceSummary || `تم استخراج ${cleanedWords.length} كلمة بنجاح.`,
                  preservedLayoutText:
                    typeof parsed.preservedLayoutText === 'string' &&
                    parsed.preservedLayoutText.trim()
                      ? parsed.preservedLayoutText.trim().slice(0, 3000)
                      : undefined,
                  words: cleanedWords,
                };

                if (textCacheKey) {
                  setBoundedCache(extractCache, textCacheKey, payload, MAX_EXTRACT_CACHE);
                }

                res.json(payload);
                return;
              }
            } catch (geminiErr) {
              if (!fallbackReadableText || fallbackReadableText.length < 2) {
                throw geminiErr;
              }
            }
          }

          if (fallbackReadableText && fallbackReadableText.length >= 2) {
            const specialty = normalizeSpecialty(body.specialty);
            const freeResult = await extractVocabularyFreeLocal(fallbackReadableText);
            if (freeResult.words.length === 0) {
              res.status(422).json({
                error: 'لم يتم العثور على كلمات إنجليزية واضحة في المحتوى المدخل. جرّب نصاً أوضح.',
              });
              return;
            }
            const adaptedWords =
              specialty !== 'general'
                ? freeResult.words.map((w) => {
                    const adapted = adaptCardContextForSpecialty(w.word, w.arabicMeaning, specialty);
                    return {
                      ...w,
                      exampleEn: adapted.exampleEn,
                      exampleAr: adapted.exampleAr,
                      usageContext: adapted.usageContext,
                    };
                  })
                : freeResult.words;
            const payload = {
              ...freeResult,
              words: adaptedWords,
              extractionMode: 'free-dictionary',
            };
            if (textCacheKey) {
              setBoundedCache(extractCache, textCacheKey, payload, MAX_EXTRACT_CACHE);
            }
            res.json(payload);
            return;
          }

          res.status(422).json({
            error:
              'لاستخراج الكلمات مجاناً بدون مفتاح، يرجى استخدام تبويب النص أو رفع ملف (TXT, DOCX, PDF نصي) يحتوي على كلمات إنجليزية.',
          });
        } catch (error: unknown) {
          handleExtractionError(res, error, '/api/extract-vocab');
        }
      });

      // Shared Community Vocabulary Library ("كلمات المستخدمين المحفوظة")
      // Aggregates shared words + words stored on every registered email (even after logout)
      app.get('/api/shared-words', (req, res) => {
        const query = typeof req.query.q === 'string' ? req.query.q : undefined;
        const emailWords = listAllRegisteredEmailWords();
        const words = listSharedWords(query, emailWords);
        res.json({ words, totalCount: words.length });
      });

      app.post('/api/shared-words', async (req, res) => {
        try {
          const auth = getAuthenticatedSession(req);
          if (auth?.viaCookie && !verifySameOriginOrHeader(req)) {
            res.status(403).json({ error: 'طلب غير مصرح به.' });
            return;
          }
          const authUser = auth ? findUserById(auth.session.uid) : null;
          const contributorName = authUser ? authUser.username : 'مستخدم';

          const body = (req.body || {}) as {
            words?: SharedWordCandidateInput[];
            validateWithAi?: boolean;
          };

          const rawList = Array.isArray(body.words) ? body.words.slice(0, 40) : [];
          if (rawList.length === 0) {
            res.status(400).json({ error: 'لا توجد كلمات لإضافتها.' });
            return;
          }

          const structurallyValid: Array<{
            word: string;
            wordLower: string;
            arabicMeaning: string;
            partOfSpeech: 'noun' | 'verb' | 'adjective' | 'adverb' | 'phrase' | 'other';
            phonetic: string;
            exampleEn: string;
            exampleAr: string;
            level: 'beginner' | 'intermediate' | 'advanced';
            deck: string;
          }> = [];

          for (const raw of rawList) {
            const check = validateSharedWordCandidate(raw);
            if (check.valid) {
              structurallyValid.push(check.cleaned);
            }
          }

          if (structurallyValid.length === 0) {
            res.json({ ok: true, addedCount: 0, updatedCount: 0, savedWords: [] });
            return;
          }

          let finalWordsToSave = structurallyValid;

          // For manually entered words, verify linguistic correctness & enrich IPA/examples via AI router when available
          if (body.validateWithAi && hasAnyTextAiConfigured()) {
            try {
              const { data: parsed } = await generateJsonWithRouter<{
                items?: Array<{
                  index: number;
                  isValid: boolean;
                  correctedWord?: string;
                  phonetic?: string;
                  exampleEn?: string;
                  exampleAr?: string;
                  level?: string;
                }>;
              }>({
                prompt: `Verify each English-Arabic vocabulary item submitted by a learner and classify its difficulty level strictly by word strength (CEFR).
For each item, check if "word" is a genuine English word or valid English phrase (not gibberish or typos) and if "arabicMeaning" is a valid Arabic translation for it.
Return JSON { items: [{ index, isValid, correctedWord, phonetic, exampleEn, exampleAr, level }] } where level is beginner | intermediate | advanced.

Items:
${JSON.stringify(
  structurallyValid.map((w, idx) => ({
    index: idx,
    word: w.word,
    arabicMeaning: w.arabicMeaning,
    partOfSpeech: w.partOfSpeech,
    exampleEn: w.exampleEn,
  }))
)}`,
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    items: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          index: { type: Type.INTEGER },
                          isValid: { type: Type.BOOLEAN },
                          correctedWord: { type: Type.STRING },
                          phonetic: { type: Type.STRING },
                          exampleEn: { type: Type.STRING },
                          exampleAr: { type: Type.STRING },
                          level: { type: Type.STRING },
                        },
                        required: ['index', 'isValid'],
                      },
                    },
                  },
                  required: ['items'],
                },
                timeoutMs: 10000,
                label: 'shared-words-validate',
              });

              if (Array.isArray(parsed.items)) {
                const verified: typeof structurallyValid = [];
                for (const ev of parsed.items) {
                  const orig = structurallyValid[ev.index];
                  if (!orig || !ev.isValid) continue;
                  const cleanWord =
                    ev.correctedWord && /^[A-Za-z][A-Za-z0-9\s'’.-]{0,79}$/.test(ev.correctedWord.trim())
                      ? ev.correctedWord.trim()
                      : orig.word;
                  verified.push({
                    ...orig,
                    word: cleanWord,
                    wordLower: cleanWord.toLowerCase(),
                    phonetic:
                      orig.phonetic && orig.phonetic !== `/${orig.wordLower}/`
                        ? orig.phonetic
                        : ev.phonetic?.trim() || orig.phonetic,
                    exampleEn: orig.exampleEn || ev.exampleEn?.trim() || '',
                    exampleAr: orig.exampleAr || ev.exampleAr?.trim() || '',
                    level: ['beginner', 'intermediate', 'advanced'].includes(
                      String(ev.level || '').toLowerCase()
                    )
                      ? (String(ev.level).toLowerCase() as 'beginner' | 'intermediate' | 'advanced')
                      : orig.level,
                  });
                }
                finalWordsToSave = verified;
              }
            } catch {
              // Fallback to structural validation if AI verification is transiently unavailable
              finalWordsToSave = structurallyValid;
            }
          }

          if (finalWordsToSave.length === 0) {
            res.json({ ok: true, addedCount: 0, updatedCount: 0, savedWords: [] });
            return;
          }

          const result = upsertSharedWords(finalWordsToSave, contributorName);
          res.status(201).json({
            ok: true,
            addedCount: result.addedCount,
            updatedCount: result.updatedCount,
            savedWords: result.savedWords,
          });
        } catch (error) {
          console.error('Error in POST /api/shared-words:', error);
          res.status(500).json({ error: 'تعذر حفظ الكلمات في المكتبة المشتركة حالياً.' });
        }
      });

      // Classify shared words strictly by lexical strength (Advanced -> Intermediate -> Beginner)
      app.post('/api/shared-words/reclassify', async (_req, res) => {
        try {
          const emailWords = listAllRegisteredEmailWords();
          for (const entry of emailWords) {
            const check = validateSharedWordCandidate(entry.candidate);
            if (check.valid) {
              syncMissingSharedWords([check.cleaned], entry.addedBy);
            }
          }

          const currentWords = listSharedWords(undefined, emailWords);
          if (currentWords.length === 0) {
            res.json({ ok: true, updatedCount: 0, words: [] });
            return;
          }

          let totalUpdated = 0;

          if (hasAnyTextAiConfigured()) {
            try {
              for (let offset = 0; offset < currentWords.length; offset += 40) {
                const batch = currentWords.slice(offset, offset + 40);
                const { data: parsed } = await generateJsonWithRouter<{
                  classifications?: Array<{ id: string; level: string }>;
                }>({
                  prompt: `Classify each English vocabulary word strictly according to its lexical strength and CEFR difficulty:
- "beginner": Basic everyday A1-A2 words (e.g., book, happy, go, water, house, friend).
- "intermediate": Practical B1-B2 words used in work, study, and news (e.g., collaborate, efficient, deadline, strategy, opportunity).
- "advanced": Strong C1-C2 academic, formal, literary, technical, or rare expressive words (e.g., resilient, paradigm, ubiquitous, articulate, mitigate, unprecedented).

Return JSON { classifications: [{ id, level }] }.
Words to classify:
${JSON.stringify(batch.map((w) => ({ id: w.id, word: w.word, arabicMeaning: w.arabicMeaning })))}`,
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      classifications: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            id: { type: Type.STRING },
                            level: { type: Type.STRING },
                          },
                          required: ['id', 'level'],
                        },
                      },
                    },
                    required: ['classifications'],
                  },
                  timeoutMs: 10000,
                  label: 'reclassify',
                });

                const validUpdates = (parsed.classifications ?? [])
                  .filter((c) => ['beginner', 'intermediate', 'advanced'].includes(String(c.level).toLowerCase()))
                  .map((c) => ({
                    id: c.id,
                    level: String(c.level).toLowerCase() as 'beginner' | 'intermediate' | 'advanced',
                  }));

                totalUpdated += updateSharedWordLevels(validUpdates);
              }
            } catch {
              const localUpdates = currentWords.map((w) => ({
                id: w.id,
                level: estimateWordStrengthFallback(w.word),
              }));
              totalUpdated = updateSharedWordLevels(localUpdates);
            }
          } else {
            const localUpdates = currentWords.map((w) => ({
              id: w.id,
              level: estimateWordStrengthFallback(w.word),
            }));
            totalUpdated = updateSharedWordLevels(localUpdates);
          }

          res.json({
            ok: true,
            updatedCount: totalUpdated,
            words: listSharedWords(undefined, listAllRegisteredEmailWords()),
          });
        } catch (error) {
          console.error('Error in POST /api/shared-words/reclassify:', error);
          res.status(500).json({ error: 'تعذر تحديث تصنيف الكلمات حالياً.' });
        }
      });

      // Classify any list of personal words by lexical strength
      app.post('/api/words/classify-strength', async (req, res) => {
        try {
          const body = (req.body || {}) as {
            words?: Array<{ id: string; word: string; arabicMeaning?: string }>;
          };
          const list = Array.isArray(body.words) ? body.words.slice(0, 60) : [];
          if (list.length === 0) {
            res.json({ classifications: [] });
            return;
          }

          if (hasAnyTextAiConfigured()) {
            try {
              const { data: parsed } = await generateJsonWithRouter<{
                classifications?: Array<{ id: string; level: string }>;
              }>({
                prompt: `Classify each English word strictly by lexical strength and CEFR level:
- "beginner": Basic everyday A1-A2 words.
- "intermediate": Practical B1-B2 words used in work, study, and daily discussion.
- "advanced": Strong C1-C2 academic, formal, literary, technical, or rare expressive words.

Return JSON { classifications: [{ id, level }] }.
Words:
${JSON.stringify(list.map((w) => ({ id: w.id, word: w.word, arabicMeaning: w.arabicMeaning || '' })))}`,
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    classifications: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          level: { type: Type.STRING },
                        },
                        required: ['id', 'level'],
                      },
                    },
                  },
                  required: ['classifications'],
                },
                timeoutMs: 10000,
                label: 'classify-strength',
              });

              const classifications = (parsed.classifications ?? [])
                .filter((c) => ['beginner', 'intermediate', 'advanced'].includes(String(c.level).toLowerCase()))
                .map((c) => ({
                  id: c.id,
                  level: String(c.level).toLowerCase() as 'beginner' | 'intermediate' | 'advanced',
                }));

              if (classifications.length > 0) {
                res.json({ classifications });
                return;
              }
            } catch {
              // Fall back cleanly to built-in free lexical strength classifier
            }
          }

          res.json({
            classifications: list.map((w) => ({
              id: w.id,
              level: estimateWordStrengthFallback(w.word),
            })),
          });
        } catch (error) {
          console.error('Error in POST /api/words/classify-strength:', error);
          res.status(500).json({ error: 'تعذر تصنيف قوة الكلمات حالياً.' });
        }
      });

  app.post('/api/tts', async (req, res) => {
    try {
      const {
        text,
        voice = 'Kore',
        slow = false,
        dialect = 'us',
        language = 'en',
      } = req.body as {
        text?: string;
        voice?: string;
        slow?: boolean;
        dialect?: 'us' | 'uk';
        language?: 'en' | 'ar' | 'bilingual';
      };

      const cleanText = (text ?? '').trim();
      if (!cleanText) {
        res.status(400).json({ error: 'النص المطلوب نطقه فارغ.' });
        return;
      }
      if (cleanText.length > 950) {
        res.status(400).json({ error: 'النص طويل جداً للنطق الفوري (الحد الأقصى 950 حرف).' });
        return;
      }

      const selectedVoice = VALID_VOICES.has(voice) ? voice : 'Kore';
      const resolvedDialect: 'us' | 'uk' = dialect === 'uk' ? 'uk' : 'us';
      const resolvedLanguage: 'en' | 'ar' | 'bilingual' =
        language === 'ar' || language === 'bilingual' ? language : 'en';
      const normalizedSlow = resolvedLanguage === 'bilingual' ? Boolean(slow) : false;
      const cacheKey = `${selectedVoice}::${resolvedDialect}::${resolvedLanguage}::${normalizedSlow ? 'slow' : 'normal'}::${cleanText.toLowerCase()}`;

      let cachedAudio = ttsCache.get(cacheKey);
      if (!cachedAudio) {
        const diskAudio = readDiskTtsCache(cacheKey);
        if (diskAudio) {
          setBoundedCache(ttsCache, cacheKey, diskAudio, MAX_TTS_CACHE);
          cachedAudio = diskAudio;
        }
      }
      if (cachedAudio) {
        res.json({
          audioBase64: cachedAudio.audioBase64,
          mimeType: cachedAudio.mimeType,
          model: cachedAudio.model || 'cached-cloud-tts',
          cached: true,
        });
        return;
      }

      let pendingAudio = ttsInFlight.get(cacheKey);
      if (!pendingAudio) {
        const accentDesc =
          resolvedDialect === 'uk'
            ? 'Standard British Received Pronunciation (UK) English'
            : 'General American (US) English';
        const stylePrompt =
          resolvedLanguage === 'bilingual'
            ? normalizedSlow
              ? `Speak warmly and slowly as a friendly bilingual English-Arabic language tutor, pronouncing ${accentDesc} sentences clearly and Arabic explanations naturally.`
              : `Speak warmly and naturally as a friendly bilingual English-Arabic language tutor, pronouncing ${accentDesc} sentences cleanly and Arabic explanations smoothly.`
            : resolvedLanguage === 'ar'
              ? 'Speak warmly and clearly in modern standard Arabic suitable for a language learner.'
              : `Speak in clear, natural, well-paced ${accentDesc} pronunciation for a language learner.`;

        pendingAudio = (async () => {
          const result = await generateTtsWithRouter({
            text: cleanText,
            voice: selectedVoice,
            stylePrompt,
            dialect: resolvedDialect,
            language: resolvedLanguage,
            slow: normalizedSlow,
          });
          setTtsCache(cacheKey, {
            audioBase64: result.audioBase64,
            mimeType: result.mimeType,
            model: result.model,
          });
          return result;
        })();

        ttsInFlight.set(cacheKey, pendingAudio);
      }

      let generatedResult: { audioBase64: string; mimeType: string; model: string };
      try {
        generatedResult = await pendingAudio;
      } finally {
        if (ttsInFlight.get(cacheKey) === pendingAudio) {
          ttsInFlight.delete(cacheKey);
        }
      }
      res.json({
        audioBase64: generatedResult.audioBase64,
        mimeType: generatedResult.mimeType || 'audio/mpeg',
        model: generatedResult.model,
        cached: false,
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'EMPTY_TTS_AUDIO') {
        res.status(502).json({ error: 'لم يتم استلام ملف صوتي من خدمة النطق.' });
        return;
      }
      const classified = classifyGeminiHttpError(error);
      if (classified.isRateLimit) {
        const retryAfterSeconds = extractRetryAfterSecondsFromError(error);
        console.warn(`[TTS] All cloud TTS slots exhausted (cooldown ${retryAfterSeconds}s). Switching client to browser speech.`);
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({
          error:
            'تم استنفاد حصة النطق السحابي المجانية لجميع النماذج حالياً، وتم التبديل لنطق المتصفح تلقائياً.',
          code: 'TTS_QUOTA_EXHAUSTED',
          retryAfterSeconds,
        });
        return;
      }
      console.error('Error in /api/tts:', error);
      res.status(500).json({
        error: 'تعذر توليد النطق الصوتي عبر الخادم حالياً.',
      });
    }
  });

  // 3. Pronunciation Evaluation using multi-engine STT rotation + optional browserTranscript backup
  app.post('/api/pronunciation-check', async (req, res) => {
    try {
      const { targetText, audioBase64, mimeType, browserTranscript } = (req.body || {}) as {
        targetText?: string;
        audioBase64?: string;
        mimeType?: string;
        browserTranscript?: string;
      };

      const cleanTarget = (targetText ?? '').trim();
      if (!cleanTarget || (!audioBase64 && !browserTranscript)) {
        res.status(400).json({ error: 'يرجى تسجيل صوتك أولاً للمقارنة.' });
        return;
      }

      let transcript = '';
      let sttError: unknown = null;

      if (audioBase64) {
        try {
          const sttRes = await transcribeAudioWithRouter({
            audioBase64,
            mimeType: mimeType || 'audio/webm',
            instructionPrompt:
              'Transcribe the spoken English audio accurately. Output only the English words heard, or "(silence)" if no speech was heard.',
            languageHint: 'en',
          });
          transcript = sttRes.transcript;
        } catch (err) {
          sttError = err;
        }
      }

      if (!transcript && browserTranscript && browserTranscript.trim()) {
        transcript = browserTranscript.trim();
      } else if (!transcript && sttError) {
        throw sttError;
      }

      if (!transcript || transcript.toLowerCase().includes('silence')) {
        res.json({
          transcript: '',
          score: 0,
          matched: false,
          feedbackAr: 'لم نتمكن من سماع صوت واضح في التسجيل. قرّب الميكروفون وحاول النطق بصوت واضح.',
        });
        return;
      }

      try {
        const { data: evalParsed } = await generateJsonWithRouter<{
          score?: number;
          matched?: boolean;
          feedbackAr?: string;
        }>({
          prompt: `Compare a language learner's spoken English transcription against the target phrase and return JSON { score, matched, feedbackAr }.
Target English text: "${cleanTarget}"
Transcribed user speech: "${transcript}"

Rules:
- Ignore minor capitalization/punctuation differences.
- If the words match closely or phonetically identically, give 90-100 and matched=true.
- If some words differ or are missing, give proportional score (e.g. 50-80) and explain gently in Arabic which word needs clearer articulation.
- Keep feedbackAr to 1-2 encouraging Arabic sentences.`,
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.INTEGER },
              matched: { type: Type.BOOLEAN },
              feedbackAr: { type: Type.STRING },
            },
            required: ['score', 'matched', 'feedbackAr'],
          },
          timeoutMs: 12000,
          label: 'pronunciation-check-eval',
        });

        res.json({
          transcript,
          score: Math.max(0, Math.min(100, Number(evalParsed.score ?? 0))),
          matched: Boolean(evalParsed.matched),
          feedbackAr: evalParsed.feedbackAr || 'استمع للنطق الصحيح وقارنه بتسجيلك ثم أعد المحاولة.',
        });
        return;
      } catch {
        // Fallback smoothly to deterministic word aligner when LLM feedback engines are cooling down
        const aligned = alignSpokenReading(cleanTarget, transcript);
        const feedbackAr = aligned.matched
          ? 'ممتاز! نطقك مطابق وواضح جداً.'
          : aligned.corrections[0]?.correctionTipAr ||
            'قريب جداً! استمع إلى النطق البطيء للكلمة وحاول تكرارها بوضوح.';
        res.json({
          transcript,
          score: aligned.score,
          matched: aligned.matched,
          feedbackAr,
          fallbackMode: true,
        });
      }
    } catch (error) {
      console.error('Error in /api/pronunciation-check:', error);
      const classified = classifyGeminiHttpError(error);
      if (classified.isRateLimit) {
        res.status(429).json({
          error: 'تم تجاوز حد الطلبات المؤقت المجاني لمحركات التحليل الصوتي. يرجى المحاولة بعد قليل.',
        });
        return;
      }
      res.status(500).json({
        error: 'تعذر تحليل التسجيل الصوتي حالياً. تأكد من صلاحية الميكروفون وحاول مجدداً.',
      });
    }
  });

  // 3b. Reading Practice Passage Generator (Articles & Sentences with curated fallback)
  const FALLBACK_READING_PASSAGES: Array<{
    mode: 'article' | 'sentences';
    level: 'beginner' | 'intermediate' | 'advanced';
    titleEn: string;
    titleAr: string;
    topic: string;
    sentences: Array<{ en: string; ar: string }>;
  }> = [
    {
      mode: 'article',
      level: 'beginner',
      titleEn: 'A Calm Morning Routine',
      titleAr: 'روتين صباحي هادئ',
      topic: 'الحياة اليومية',
      sentences: [
        { en: 'Every morning, I wake up early and open the window for fresh air.', ar: 'كل صباح أستيقظ مبكراً وأفتح النافذة لدخول الهواء النقي.' },
        { en: 'I drink a glass of warm water before eating a healthy breakfast.', ar: 'أشرب كوباً من الماء الدافئ قبل تناول فطور صحي.' },
        { en: 'Then I read ten pages from an English book to improve my vocabulary.', ar: 'بعد ذلك أقرأ عشر صفحات من كتاب إنجليزي لتطوير مفرداتي.' },
        { en: 'This simple habit gives me energy and focus for the whole day.', ar: 'هذه العادة البسيطة تمنحني الطاقة والتركيز طوال اليوم.' },
      ],
    },
    {
      mode: 'article',
      level: 'intermediate',
      titleEn: 'Learning a Language Through Stories',
      titleAr: 'تعلم اللغة من خلال القصص',
      topic: 'التعليم والتطوير',
      sentences: [
        { en: 'Reading short articles aloud is one of the fastest ways to build speaking confidence.', ar: 'قراءة المقالات القصيرة بصوت مسموع من أسرع الطرق لبناء الثقة في التحدث.' },
        { en: 'When you hear your own voice, your brain notices how words connect naturally.', ar: 'عندما تسمع صوتك، يلاحظ عقلك كيف ترتبط الكلمات ببعضها بشكل طبيعي.' },
        { en: 'Do not worry about making small pronunciation mistakes at the beginning.', ar: 'لا تقلق بشأن ارتكاب أخطاء نطق بسيطة في البداية.' },
        { en: 'Each correction helps you speak more clearly in real conversations.', ar: 'كل تصحيح يساعدك على التحدث بوضوح أكبر في المحادثات الحقيقية.' },
      ],
    },
    {
      mode: 'article',
      level: 'advanced',
      titleEn: 'Resilience in a Fast-Changing World',
      titleAr: 'المرونة في عالم سريع التغير',
      topic: 'التقنية والعمل',
      sentences: [
        { en: 'Modern technology continuously reshapes how professionals collaborate across continents.', ar: 'تعيد التقنية الحديثة تشكيل كيفية تعاون المهنيين عبر القارات باستمرار.' },
        { en: 'Adaptability and clear communication have become essential skills for long-term success.', ar: 'أصبحت القدرة على التكيف والتواصل الواضح مهارتين أساسيتين للنجاح طويل الأمد.' },
        { en: 'Those who embrace lifelong learning turn unfamiliar challenges into valuable opportunities.', ar: 'من يتبنون التعلم مدى الحياة يحولون التحديات غير المألوفة إلى فرص قيمة.' },
        { en: 'Consistent daily practice transforms complex ideas into effortless fluency.', ar: 'الممارسة اليومية المستمرة تحول الأفكار المعقدة إلى طلاقة سلسة.' },
      ],
    },
    {
      mode: 'sentences',
      level: 'beginner',
      titleEn: 'Everyday Reading Sentences',
      titleAr: 'جمل يومية للتدرب على القراءة',
      topic: 'الحياة اليومية',
      sentences: [
        { en: 'Could you please speak a little slower?', ar: 'هل يمكنك التحدث ببطء أكثر من فضلك؟' },
        { en: 'I enjoy practicing my English pronunciation every evening.', ar: 'أستمتع بالتدرب على نطقي للإنجليزية كل مساء.' },
        { en: 'The train arrives at the central station at eight o’clock.', ar: 'يصل القطار إلى المحطة المركزية في الساعة الثامنة.' },
        { en: 'Thank you very much for your kind help today.', ar: 'شكراً جزيلاً لك على مساعدتك اللطيفة اليوم.' },
        { en: 'Let us meet tomorrow morning at the coffee shop.', ar: 'دعنا نلتقي صباح الغد في المقهى.' },
      ],
    },
    {
      mode: 'sentences',
      level: 'intermediate',
      titleEn: 'Practical Communication Sentences',
      titleAr: 'جمل عملية للتواصل والطلاقة',
      topic: 'العمل والسفر',
      sentences: [
        { en: 'Consistent practice makes difficult words feel natural over time.', ar: 'الممارسة المستمرة تجعل الكلمات الصعبة تبدو طبيعية مع الوقت.' },
        { en: 'We should review our schedule before the afternoon meeting starts.', ar: 'يجب أن نراجع جدولنا قبل بدء اجتماع بعد الظهر.' },
        { en: 'I noticed a slight improvement in my reading speed this week.', ar: 'لاحظت تحسناً طفيفاً في سرعة قراءتي هذا الأسبوع.' },
        { en: 'Please let me know if you need any further explanation.', ar: 'يرجى إعلامي إذا كنت بحاجة إلى أي توضيح إضافي.' },
        { en: 'Traveling abroad encourages people to use foreign languages bravely.', ar: 'السفر للخارج يشجع الناس على استخدام اللغات الأجنبية بشجاعة.' },
      ],
    },
    {
      mode: 'sentences',
      level: 'advanced',
      titleEn: 'Articulate Expression Sentences',
      titleAr: 'جمل متقدمة لإتقان المخارج والطلاقة',
      topic: 'التعبير المتقدم',
      sentences: [
        { en: 'Clear articulation requires careful attention to vowel length and word stress.', ar: 'يتطلب النطق الواضح انتباهاً دقيقاً لطول حروف العلة ونبر الكلمات.' },
        { en: 'Effective leaders articulate their vision with simplicity and precision.', ar: 'يعبّر القادة الفعّالون عن رؤيتهم ببساطة ودقة.' },
        { en: 'Throughout the conference, speakers emphasized sustainable innovation.', ar: 'خلال المؤتمر، شدد المتحدثون على الابتكار المستدام.' },
        { en: 'Thoughtful feedback accelerates mastery far better than silent repetition.', ar: 'التغذية الراجعة المدروسة تسرّع الإتقان أفضل بكثير من التكرار الصامت.' },
        { en: 'Mastering subtle rhythm patterns makes spoken English sound effortless.', ar: 'إتقان أنماط الإيقاع الدقيقة يجعل الإنجليزية المنطوقة تبدو سلسة.' },
      ],
    },
  ];

  app.post('/api/reading/generate', async (req, res) => {
    try {
      const {
        mode = 'article',
        level = 'intermediate',
        topic = 'الحياة اليومية',
        words = [],
      } = (req.body || {}) as {
        mode?: 'article' | 'sentences';
        level?: 'beginner' | 'intermediate' | 'advanced';
        topic?: string;
        words?: Array<{ word: string; arabicMeaning: string }>;
      };

      const cleanMode = mode === 'sentences' ? 'sentences' : 'article';
      const cleanLevel =
        level === 'beginner' || level === 'advanced' ? level : 'intermediate';
      const cleanTopic = String(topic || 'الحياة اليومية').trim().slice(0, 60);
      const userWordsSample = Array.isArray(words)
        ? words
            .slice(0, 6)
            .map((w) => String(w.word || '').trim())
            .filter(Boolean)
        : [];

      if (hasAnyTextAiConfigured()) {
        try {
          const styleHint =
            cleanMode === 'article'
              ? 'Write a cohesive, engaging short English article of 4 to 5 well-connected sentences (10-16 words per sentence) suitable for reading aloud.'
              : 'Write 5 distinct, natural standalone English sentences (8-14 words each) suitable for pronunciation and reading-aloud practice.';
          const vocabHint =
            userWordsSample.length > 0
              ? `Naturally weave in 2 to 4 of these learner words if appropriate: ${userWordsSample.join(', ')}.`
              : '';

          const prompt = `You are an expert English reading and pronunciation coach for Arabic speakers.
${styleHint}
Difficulty level: ${cleanLevel}
Topic preference: ${cleanTopic}
${vocabHint}
Avoid tricky proper nouns, rare abbreviations, or symbols that are ambiguous when read aloud.
Return JSON with:
- titleEn: concise English title
- titleAr: natural Arabic title
- sentences: array of objects with { en: English sentence, ar: accurate Arabic translation }`;

          const { data: parsed, meta } = await generateJsonWithRouter<{
            titleEn?: string;
            titleAr?: string;
            sentences?: Array<{ en?: string; ar?: string }>;
          }>({
            prompt,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titleEn: { type: Type.STRING },
                titleAr: { type: Type.STRING },
                sentences: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      en: { type: Type.STRING },
                      ar: { type: Type.STRING },
                    },
                    required: ['en', 'ar'],
                  },
                },
              },
              required: ['titleEn', 'titleAr', 'sentences'],
            },
            timeoutMs: 16000,
            label: 'reading-generate',
          });

          const cleanSentences = (parsed.sentences ?? [])
            .map((s) => ({
              en: String(s.en ?? '').trim(),
              ar: String(s.ar ?? '').trim(),
            }))
            .filter((s) => s.en.length > 0 && s.ar.length > 0)
            .slice(0, 6);

          if (cleanSentences.length >= 2) {
            res.json({
              passage: {
                id: `read-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                titleEn: (parsed.titleEn || 'Reading Practice').trim(),
                titleAr: (parsed.titleAr || 'نص تدريبي للقراءة').trim(),
                mode: cleanMode,
                level: cleanLevel,
                topic: cleanTopic,
                sentences: cleanSentences,
              },
              engineUsed: `${meta.provider}:${meta.model}`,
            });
            return;
          }
        } catch (aiErr) {
          console.warn('AI reading generation failed, using curated fallback:', aiErr);
        }
      }

      const candidates = FALLBACK_READING_PASSAGES.filter(
        (p) => p.mode === cleanMode && p.level === cleanLevel
      );
      const chosen =
        candidates[Math.floor(Math.random() * candidates.length)] ||
        FALLBACK_READING_PASSAGES.find((p) => p.mode === cleanMode) ||
        FALLBACK_READING_PASSAGES[0];

      res.json({
        passage: {
          id: `read-fallback-${Date.now()}`,
          titleEn: chosen.titleEn,
          titleAr: chosen.titleAr,
          mode: chosen.mode,
          level: chosen.level,
          topic: chosen.topic,
          sentences: chosen.sentences,
        },
        fallbackMode: true,
        fallbackNoticeAr: 'تم اختيار نص تدريبي من المكتبة المدمجة لاستمرار التمرين دون انقطاع.',
      });
    } catch (error) {
      console.error('Error in POST /api/reading/generate:', error);
      res.status(500).json({ error: 'تعذر تجهيز نص القراءة حالياً.' });
    }
  });

  // 3c. Podcast Essay Generator (prioritizes user's selected words in a rich multi-paragraph article)
  app.post('/api/podcast/generate', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        selectedWords?: Array<{ word?: string; arabicMeaning?: string }>;
        extraWords?: Array<{ word?: string; arabicMeaning?: string }>;
        level?: 'beginner' | 'intermediate' | 'advanced';
        length?: 'medium' | 'long';
        topic?: string;
      };

      const priorityList = Array.isArray(body.selectedWords)
        ? body.selectedWords
            .map((item) => ({
              word: String(item?.word ?? '').trim(),
              arabicMeaning: String(item?.arabicMeaning ?? '').trim(),
            }))
            .filter((item) => item.word.length > 0 && item.word.length <= 60)
            .slice(0, 35)
        : [];

      const extraList = Array.isArray(body.extraWords)
        ? body.extraWords
            .map((item) => ({
              word: String(item?.word ?? '').trim(),
              arabicMeaning: String(item?.arabicMeaning ?? '').trim(),
            }))
            .filter(
              (item) =>
                item.word.length > 0 &&
                item.word.length <= 60 &&
                !priorityList.some((p) => p.word.toLowerCase() === item.word.toLowerCase())
            )
            .slice(0, 12)
        : [];

      if (priorityList.length === 0 && extraList.length === 0) {
        res.status(400).json({ error: 'يرجى اختيار كلمة واحدة على الأقل لإنشاء مقال البودكاست.' });
        return;
      }

      const cleanLevel: 'beginner' | 'intermediate' | 'advanced' =
        body.level === 'beginner' || body.level === 'advanced' ? body.level : 'intermediate';
      const cleanLength: 'medium' | 'long' = body.length === 'medium' ? 'medium' : 'long';
      const cleanTopic = String(body.topic ?? '').trim().slice(0, 100);
      const targetParagraphCount = cleanLength === 'long' ? 5 : 3;
      const targetWordRange = cleanLength === 'long' ? '340-460' : '200-270';

      if (hasAnyTextAiConfigured()) {
        try {
          const priorityWordsText = priorityList
            .map((w) => (w.arabicMeaning ? `${w.word} (${w.arabicMeaning})` : w.word))
            .join(', ');
          const extraWordsText =
            extraList.length > 0
              ? extraList.map((w) => w.word).join(', ')
              : '';

          const prompt = `You are an engaging English podcast host and expert essay writer helping an Arabic learner master vocabulary through listening and reading.

Task:
Write a cohesive, rich, multi-paragraph English essay / podcast script (${targetParagraphCount} well-developed paragraphs, total ${targetWordRange} words).

TOP PRIORITY VOCABULARY (GIVE HIGHEST PRIORITY — weave EVERY ONE of these selected words naturally and meaningfully into the essay, using their exact base spelling whenever natural):
${priorityWordsText || 'None specified'}

${extraWordsText ? `OPTIONAL SUPPLEMENTARY VOCABULARY (use only if helpful without crowding out the top priority words):\n${extraWordsText}\n` : ''}
Difficulty level: ${cleanLevel}
${cleanTopic ? `Theme / Topic: ${cleanTopic}` : 'Choose an engaging, cohesive theme that naturally connects the priority words into a compelling essay/podcast story.'}

Formatting rules:
- Write smooth, natural spoken-essay English with clear sentences (10-20 words per sentence) suitable for synchronized audio reading.
- Do NOT use markdown (*, **, #, backticks), bullet lists, or speaker labels inside paragraph text — pure prose paragraphs only.
- Provide an accurate, natural Arabic translation ("ar") for EVERY paragraph ("en"), plus a concise Arabic title ("titleAr") and 1-2 sentence Arabic episode summary ("summaryAr").
Return ONLY valid JSON with fields: titleEn, titleAr, summaryAr, paragraphs: [{ en, ar }].`;

          const { data: parsed, meta } = await generateJsonWithRouter<{
            titleEn?: string;
            titleAr?: string;
            summaryAr?: string;
            paragraphs?: Array<{ en?: string; ar?: string }>;
          }>({
            prompt,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titleEn: { type: Type.STRING },
                titleAr: { type: Type.STRING },
                summaryAr: { type: Type.STRING },
                paragraphs: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      en: { type: Type.STRING },
                      ar: { type: Type.STRING },
                    },
                    required: ['en', 'ar'],
                  },
                },
              },
              required: ['titleEn', 'titleAr', 'summaryAr', 'paragraphs'],
            },
            timeoutMs: 25000,
            label: 'podcast-generate',
          });

          const cleanParagraphs = (parsed.paragraphs ?? [])
            .map((p) => ({
              en: String(p?.en ?? '')
                .replace(/[*_`#]/g, '')
                .replace(/\s+/g, ' ')
                .trim(),
              ar: String(p?.ar ?? '').trim(),
            }))
            .filter((p) => p.en.length > 20)
            .slice(0, 7);

          if (cleanParagraphs.length > 0) {
            const fullEnglishLower = cleanParagraphs.map((p) => p.en).join(' ').toLowerCase();
            const usedPriorityWords = priorityList
              .map((p) => p.word)
              .filter((word) => {
                const escaped = word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                return new RegExp(`\\b${escaped}`, 'i').test(fullEnglishLower);
              });

            res.json({
              podcast: {
                id: `pod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                titleEn: (parsed.titleEn || 'Vocabulary Podcast Essay').trim(),
                titleAr: (parsed.titleAr || 'مقال بودكاست بمفرداتك المختارة').trim(),
                summaryAr: (parsed.summaryAr || 'مقال صوتي مترابط يضم كلماتك المختارة بأولوية عالية.').trim(),
                level: cleanLevel,
                priorityWords: priorityList.map((p) => p.word),
                usedPriorityWords,
                paragraphs: cleanParagraphs,
                createdAt: Date.now(),
              },
              engineUsed: `${meta.provider}:${meta.model}`,
            });
            return;
          }
        } catch (aiErr) {
          console.warn('AI podcast generation fell back to local builder:', aiErr);
        }
      }

      const fallbackPodcast = await buildFallbackPodcastFromWords({
        selectedWords: priorityList,
        extraWords: extraList,
        level: cleanLevel,
        length: cleanLength,
        topic: cleanTopic,
      });
      res.json({
        podcast: fallbackPodcast,
        fallbackMode: true,
        fallbackNoticeAr: 'تم تجهيز حلقة البودكاست تلقائياً بالنظام البديل باستخدام كلماتك المختارة للاستمرار دون توقف.',
      });
    } catch (error) {
      console.error('Error in POST /api/podcast/generate:', error);
      res.status(500).json({ error: 'تعذر إنشاء مقال البودكاست حالياً.' });
    }
  });

  // 3c-2. Generate an exciting custom English story with Arabic translation, vocabulary & quiz
  app.post('/api/stories/generate', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        topic?: string;
        genre?: string;
        level?: 'beginner' | 'intermediate' | 'advanced';
      };

      const cleanTopic = String(body.topic ?? '').trim().slice(0, 120);
      const cleanGenre = String(body.genre ?? 'غموض وتشويق').trim().slice(0, 60);
      const cleanLevel: 'beginner' | 'intermediate' | 'advanced' =
        body.level === 'beginner' || body.level === 'advanced' ? body.level : 'intermediate';

      if (hasAnyTextAiConfigured()) {
        try {
          const prompt = `You are a master English short-story author writing thrilling, captivating stories for Arabic-speaking learners.

Write a gripping, exciting English short story (4 vivid paragraphs, clear suspense/adventure/twist, ~260-340 words total) tailored to level "${cleanLevel}".
Genre focus: ${cleanGenre}.
${cleanTopic ? `User requested plot/topic: ${cleanTopic}` : 'Invent a suspenseful, memorable plot with an unexpected twist at the end.'}

Requirements:
1. Pure narrative prose in each paragraph ("en") — no markdown, no bullet lists.
2. Provide an accurate, natural Arabic translation ("ar") for EVERY paragraph, plus "titleEn", "titleAr", and a brief 1-sentence "summaryAr".
3. Extract 6 high-value English vocabulary words ("vocabulary") actually used in the story, each with "word", "arabicMeaning", "partOfSpeech" (noun/verb/adjective/adverb/phrase/other), "phonetic", "exampleEn" (from the story), "exampleAr".
4. Create 4 engaging multiple-choice comprehension & vocabulary questions ("quiz") for the bottom of the story. Each question must have 4 options (id: 'a','b','c','d', textEn, textAr), "correctOptionId", "explanationAr", "evidenceEn" (exact quote from the story), and "evidenceAr".
Return ONLY valid JSON.`;

          const { data: parsed, meta } = await generateJsonWithRouter<{
            titleEn?: string;
            titleAr?: string;
            genreAr?: string;
            summaryAr?: string;
            paragraphs?: Array<{ en?: string; ar?: string }>;
            vocabulary?: Array<{
              word?: string;
              arabicMeaning?: string;
              partOfSpeech?: string;
              phonetic?: string;
              exampleEn?: string;
              exampleAr?: string;
            }>;
            quiz?: Array<{
              questionEn?: string;
              questionAr?: string;
              correctOptionId?: string;
              explanationAr?: string;
              evidenceEn?: string;
              evidenceAr?: string;
              options?: Array<{ id?: string; textEn?: string; textAr?: string }>;
            }>;
          }>({
            prompt,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titleEn: { type: Type.STRING },
                titleAr: { type: Type.STRING },
                genreAr: { type: Type.STRING },
                summaryAr: { type: Type.STRING },
                paragraphs: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      en: { type: Type.STRING },
                      ar: { type: Type.STRING },
                    },
                    required: ['en', 'ar'],
                  },
                },
                vocabulary: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      word: { type: Type.STRING },
                      arabicMeaning: { type: Type.STRING },
                      partOfSpeech: { type: Type.STRING },
                      phonetic: { type: Type.STRING },
                      exampleEn: { type: Type.STRING },
                      exampleAr: { type: Type.STRING },
                    },
                    required: ['word', 'arabicMeaning', 'exampleEn', 'exampleAr'],
                  },
                },
                quiz: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      questionEn: { type: Type.STRING },
                      questionAr: { type: Type.STRING },
                      correctOptionId: { type: Type.STRING },
                      explanationAr: { type: Type.STRING },
                      evidenceEn: { type: Type.STRING },
                      evidenceAr: { type: Type.STRING },
                      options: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            id: { type: Type.STRING },
                            textEn: { type: Type.STRING },
                            textAr: { type: Type.STRING },
                          },
                          required: ['id', 'textEn', 'textAr'],
                        },
                      },
                    },
                    required: ['questionEn', 'questionAr', 'options', 'correctOptionId', 'explanationAr', 'evidenceEn', 'evidenceAr'],
                  },
                },
              },
              required: ['titleEn', 'titleAr', 'summaryAr', 'paragraphs', 'vocabulary', 'quiz'],
            },
            timeoutMs: 26000,
            label: 'story-generate',
          });

          const cleanParagraphs = (parsed.paragraphs ?? [])
            .map((p) => ({
              en: String(p?.en ?? '').replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim(),
              ar: String(p?.ar ?? '').trim(),
            }))
            .filter((p) => p.en.length > 20)
            .slice(0, 6);

          if (cleanParagraphs.length > 0) {
            const cleanVocab = (parsed.vocabulary ?? [])
              .map((v) => {
                const word = String(v?.word ?? '').trim();
                const posRaw = String(v?.partOfSpeech ?? 'other').toLowerCase();
                const partOfSpeech = ['noun', 'verb', 'adjective', 'adverb', 'phrase', 'other'].includes(posRaw)
                  ? posRaw
                  : 'other';
                const baseIpa = String(v?.phonetic ?? '').trim() || `/${word.toLowerCase()}/`;
                const dialect = word ? buildDualDialectInfo(word, baseIpa) : undefined;
                return {
                  word,
                  arabicMeaning: String(v?.arabicMeaning ?? '').trim(),
                  partOfSpeech,
                  phonetic: dialect?.phoneticUs || baseIpa,
                  phoneticUs: dialect?.phoneticUs,
                  phoneticUk: dialect?.phoneticUk,
                  spellingUk: dialect?.spellingUk,
                  exampleEn: String(v?.exampleEn ?? '').trim(),
                  exampleAr: String(v?.exampleAr ?? '').trim(),
                  level: cleanLevel,
                };
              })
              .filter((v) => v.word && v.arabicMeaning)
              .slice(0, 8);

            const cleanQuiz = (parsed.quiz ?? [])
              .map((q, qIdx) => {
                const opts = (q?.options ?? [])
                  .map((o, oIdx) => ({
                    id: String(o?.id ?? ['a', 'b', 'c', 'd'][oIdx] ?? `o${oIdx}`).trim().toLowerCase(),
                    textEn: String(o?.textEn ?? '').trim(),
                    textAr: String(o?.textAr ?? '').trim(),
                  }))
                  .filter((o) => o.textEn);
                const correctId = String(q?.correctOptionId ?? '').trim().toLowerCase();
                const validCorrect = opts.some((o) => o.id === correctId) ? correctId : opts[0]?.id || 'a';
                return {
                  id: `gen-q-${Date.now()}-${qIdx}`,
                  questionEn: String(q?.questionEn ?? '').trim(),
                  questionAr: String(q?.questionAr ?? '').trim(),
                  options: opts,
                  correctOptionId: validCorrect,
                  explanationAr: String(q?.explanationAr ?? '').trim(),
                  evidenceEn: String(q?.evidenceEn ?? cleanParagraphs[0]?.en ?? '').trim(),
                  evidenceAr: String(q?.evidenceAr ?? cleanParagraphs[0]?.ar ?? '').trim(),
                };
              })
              .filter((q) => q.questionEn && q.options.length >= 2)
              .slice(0, 5);

            res.json({
              story: {
                id: `story-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                titleEn: (parsed.titleEn || 'Mystery Untold').trim(),
                titleAr: (parsed.titleAr || 'قصة مثيرة جديدة').trim(),
                genreAr: (parsed.genreAr || cleanGenre || 'إثارة وتشويق').trim(),
                level: cleanLevel,
                readTimeMin: Math.max(2, Math.round(cleanParagraphs.length * 0.9)),
                summaryAr: (parsed.summaryAr || 'قصة إنجليزية مثيرة مولدة مع الترجمة واختبار الفهم.').trim(),
                paragraphs: cleanParagraphs,
                vocabulary: cleanVocab,
                quiz: cleanQuiz,
                isCustomGenerated: true,
              },
              engineUsed: `${meta.provider}:${meta.model}`,
            });
            return;
          }
        } catch (aiErr) {
          console.warn('AI story generation fell back cleanly:', aiErr);
        }
      }

      const fallbackStory = buildFallbackStory({
        topic: cleanTopic,
        genre: cleanGenre,
        level: cleanLevel,
      });
      res.json({
        story: fallbackStory,
        fallbackMode: true,
        fallbackNoticeAr: 'تم تقديم قصة كاملة بالنظام البديل مع الترجمة والاختبار لضمان عدم التوقف.',
      });
    } catch (error) {
      console.error('Error in POST /api/stories/generate:', error);
      res.status(500).json({ error: 'تعذر توليد قصة جديدة حالياً.' });
    }
  });

  // 3d. Custom Podcast Paragraph Arabic Translator (for user-pasted English text)
  app.post('/api/podcast/translate-paragraphs', async (req, res) => {
    try {
      const body = (req.body || {}) as { paragraphs?: string[] };
      const paragraphs = Array.isArray(body.paragraphs)
        ? body.paragraphs
            .map((p) => String(p ?? '').trim().slice(0, 1200))
            .filter(Boolean)
            .slice(0, 12)
        : [];

      if (paragraphs.length === 0) {
        res.status(400).json({ error: 'يرجى لصق نص إنجليزي أولاً للترجمة.' });
        return;
      }

      if (hasAnyTextAiConfigured()) {
        try {
          const { data: parsed, meta } = await generateJsonWithRouter<{
            titleAr?: string;
            translations?: string[];
          }>({
            prompt: `Translate each English paragraph accurately into clear, natural Modern Standard Arabic, and provide a short Arabic title for the text.
Return JSON { titleAr, translations } with the exact same number of translations (${paragraphs.length}) in order.

Paragraphs:
${JSON.stringify(paragraphs)}`,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titleAr: { type: Type.STRING },
                translations: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['titleAr', 'translations'],
            },
            timeoutMs: 18000,
            label: 'podcast-translate-paragraphs',
          });

          const translations = paragraphs.map((_, idx) =>
            String(parsed.translations?.[idx] ?? '').trim()
          );

          if (translations.some((t) => t.length > 0)) {
            res.json({
              titleAr: (parsed.titleAr || 'نص بودكاست خاص').trim(),
              translations,
              engineUsed: `${meta.provider}:${meta.model}`,
            });
            return;
          }
        } catch (aiErr) {
          console.warn('AI paragraph translation fell back cleanly:', aiErr);
        }
      }

      const fallbackTranslated = await translateParagraphsFallback(paragraphs);
      res.json({
        ...fallbackTranslated,
        fallbackMode: true,
      });
    } catch (error) {
      console.error('Error in POST /api/podcast/translate-paragraphs:', error);
      res.status(500).json({ error: 'تعذر ترجمة فقرات النص حالياً.' });
    }
  });

  function extractYoutubeVideoId(rawInput: string): string | null {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;
    if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
    try {
      const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const u = new URL(normalized);
      const host = u.hostname.toLowerCase();
      if (host === 'youtu.be' || host === 'www.youtu.be') {
        const seg = u.pathname.split('/').filter(Boolean)[0] || '';
        return /^[A-Za-z0-9_-]{11}$/.test(seg) ? seg : null;
      }
      if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
        const vParam = u.searchParams.get('v');
        if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;
        const parts = u.pathname.split('/').filter(Boolean);
        if (
          parts.length >= 2 &&
          ['shorts', 'embed', 'live', 'v'].includes(parts[0]) &&
          /^[A-Za-z0-9_-]{11}$/.test(parts[1])
        ) {
          return parts[1];
        }
      }
    } catch {
      // fallback regex
    }
    const match = trimmed.match(/(?:v=|youtu\.be\/|\/shorts\/|\/embed\/|\/live\/)([A-Za-z0-9_-]{11})/);
    return match ? match[1] : null;
  }

  function normalizeExtractedPodcastWords(
    rawWords: Array<{
      word?: string;
      arabicMeaning?: string;
      partOfSpeech?: string;
      phonetic?: string;
      exampleEn?: string;
      exampleAr?: string;
      level?: string;
    }>
  ) {
    const seen = new Set<string>();
    const result: Array<{
      word: string;
      arabicMeaning: string;
      partOfSpeech: 'noun' | 'verb' | 'adjective' | 'adverb' | 'phrase' | 'other';
      phonetic: string;
      phoneticUs?: string;
      phoneticUk?: string;
      spellingUk?: string;
      exampleEn: string;
      exampleAr: string;
      level: 'beginner' | 'intermediate' | 'advanced';
    }> = [];

    for (const item of rawWords) {
      const word = String(item?.word ?? '').trim();
      const arabicMeaning = String(item?.arabicMeaning ?? '').trim();
      if (!word || !arabicMeaning || word.length > 60) continue;
      const lower = word.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);

      const posRaw = String(item?.partOfSpeech ?? 'other').toLowerCase();
      const partOfSpeech = ['noun', 'verb', 'adjective', 'adverb', 'phrase', 'other'].includes(posRaw)
        ? (posRaw as 'noun' | 'verb' | 'adjective' | 'adverb' | 'phrase' | 'other')
        : 'other';
      const lvlRaw = String(item?.level ?? 'intermediate').toLowerCase();
      const level = ['beginner', 'intermediate', 'advanced'].includes(lvlRaw)
        ? (lvlRaw as 'beginner' | 'intermediate' | 'advanced')
        : 'intermediate';

      const baseIpa = String(item?.phonetic ?? '').trim() || `/${lower}/`;
      const dual = buildDualDialectInfo(word, baseIpa);

      result.push({
        word,
        arabicMeaning,
        partOfSpeech,
        phonetic: dual.phoneticUs || baseIpa,
        phoneticUs: dual.phoneticUs,
        phoneticUk: dual.phoneticUk,
        spellingUk: dual.spellingUk,
        exampleEn: String(item?.exampleEn ?? '').trim(),
        exampleAr: String(item?.exampleAr ?? '').trim(),
        level,
      });
      if (result.length >= 24) break;
    }
    return result;
  }

  // 3e. Foreign Podcast Extractor from YouTube Video/Audio URL
  app.post('/api/podcast/youtube-extract', async (req, res) => {
    try {
      const body = (req.body || {}) as { url?: string };
      const rawUrl = String(body.url ?? '').trim();
      const videoId = extractYoutubeVideoId(rawUrl);

      if (!videoId) {
        res.status(400).json({
          error: 'يرجى لصق رابط يوتيوب صحيح (فيديو أو مقطع صوتي أو Shorts).',
        });
        return;
      }

      const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

      // Fetch real video metadata via YouTube oEmbed (non-blocking if unavailable)
      let oembedTitle = '';
      let oembedAuthor = '';
      let oembedThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      try {
        const metaRes = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
          { signal: AbortSignal.timeout(4500) }
        );
        if (metaRes.ok) {
          const metaJson = (await metaRes.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
          };
          oembedTitle = String(metaJson.title ?? '').trim();
          oembedAuthor = String(metaJson.author_name ?? '').trim();
          if (metaJson.thumbnail_url) oembedThumb = metaJson.thumbnail_url;
        } else if (metaRes.status === 404 || metaRes.status === 401) {
          res.status(404).json({
            error: 'تعذر الوصول لهذا الفيديو على يوتيوب (قد يكون خاصاً أو محذوفاً أو غير متاح).',
          });
          return;
        }
      } catch {
        // Proceed with videoId even if oEmbed times out
      }

      if (!hasConfiguredGeminiKey()) {
        res.status(503).json({
          error: 'خدمة استخراج نص الفيديو غير متاحة مؤقتاً حالياً. حاول مجدداً بعد قليل.',
        });
        return;
      }

      const prompt = `Analyze this YouTube video/audio (${oembedTitle ? `Title: "${oembedTitle}"` : canonicalUrl}) carefully as an English learning podcast coach for Arabic speakers.

Tasks:
1. Listen to the spoken English narration or dialogue and extract up to 24 sequential, chronological spoken sentences/segments with accurate timestamps in seconds ("startSec" and "endSec", where endSec > startSec).
   - Keep each segment clean (1-2 natural spoken sentences, 8-28 words) so a learner can watch/listen and follow word-by-word.
   - Do NOT include speaker bracket tags or markdown symbols in "en".
2. Provide an accurate, natural Arabic translation ("ar") for every segment.
3. Provide "titleEn", a clear Arabic title "titleAr", and a short 1-2 sentence Arabic summary "summaryAr".
4. Extract 10 to 20 of the most useful English vocabulary words or phrases actually spoken in the video ("extractedWords"), each with:
   - word (base English word or short phrase)
   - arabicMeaning (clear Arabic meaning)
   - partOfSpeech (noun, verb, adjective, adverb, phrase, or other)
   - phonetic (IPA transcription)
   - exampleEn (short sentence using the word, ideally from the video context)
   - exampleAr (Arabic translation of exampleEn)
   - level (beginner, intermediate, or advanced)`;

      const { text: ytRawText } = await generateMultimodalWithRouter({
        contents: [
          {
            role: 'user',
            parts: [
              {
                fileData: {
                  fileUri: canonicalUrl,
                },
              },
              { text: prompt },
            ],
          },
        ],
        jsonMode: true,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            titleEn: { type: Type.STRING },
            titleAr: { type: Type.STRING },
            summaryAr: { type: Type.STRING },
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                  en: { type: Type.STRING },
                  ar: { type: Type.STRING },
                },
                required: ['startSec', 'endSec', 'en', 'ar'],
              },
            },
            extractedWords: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  arabicMeaning: { type: Type.STRING },
                  partOfSpeech: { type: Type.STRING },
                  phonetic: { type: Type.STRING },
                  exampleEn: { type: Type.STRING },
                  exampleAr: { type: Type.STRING },
                  level: { type: Type.STRING },
                },
                required: ['word', 'arabicMeaning', 'partOfSpeech', 'level'],
              },
            },
          },
          required: ['titleEn', 'titleAr', 'summaryAr', 'segments', 'extractedWords'],
        },
        timeoutMs: 45000,
        label: 'youtube-extract',
      });

      const parsed = parseJsonSafe<{
        titleEn?: string;
        titleAr?: string;
        summaryAr?: string;
        segments?: Array<{ startSec?: number; endSec?: number; en?: string; ar?: string }>;
        extractedWords?: Array<{
          word?: string;
          arabicMeaning?: string;
          partOfSpeech?: string;
          phonetic?: string;
          exampleEn?: string;
          exampleAr?: string;
          level?: string;
        }>;
      }>(ytRawText);

      let lastEnd = 0;
      const cleanSegments = (parsed.segments ?? [])
        .map((seg) => {
          const en = String(seg?.en ?? '')
            .replace(/[*_`#[\]]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
          const ar = String(seg?.ar ?? '').trim();
          const rawStart = Number(seg?.startSec ?? lastEnd);
          const rawEnd = Number(seg?.endSec ?? rawStart + 4);
          const startSec = Number.isFinite(rawStart) && rawStart >= 0 ? rawStart : lastEnd;
          const endSec =
            Number.isFinite(rawEnd) && rawEnd > startSec ? rawEnd : startSec + Math.max(2.5, en.split(/\s+/).length * 0.42);
          lastEnd = endSec;
          return { startSec, endSec, en, ar };
        })
        .filter((s) => s.en.length > 0)
        .slice(0, 30);

      if (cleanSegments.length === 0) {
        res.status(422).json({
          error: 'لم يتم العثور على كلام إنجليزي واضح في هذا المقطع لاستخراج كلماته.',
        });
        return;
      }

      const extractedWords = normalizeExtractedPodcastWords(parsed.extractedWords ?? []);

      res.json({
        episode: {
          id: `yt-${videoId}-${Date.now()}`,
          sourceType: 'youtube',
          youtubeVideoId: videoId,
          youtubeUrl: canonicalUrl,
          titleEn: (oembedTitle || parsed.titleEn || 'YouTube English Podcast').trim(),
          titleAr: (parsed.titleAr || 'بودكاست إنجليزي من يوتيوب').trim(),
          authorName: oembedAuthor || undefined,
          thumbnailUrl: oembedThumb,
          summaryAr: (parsed.summaryAr || 'تم استخراج النص والكلمات الإنجليزية من مقطع اليوتيوب مع التزامن.').trim(),
          segments: cleanSegments,
          extractedWords,
          createdAt: Date.now(),
        },
      });
    } catch (error) {
      console.error('Error in POST /api/podcast/youtube-extract:', error);
      const classified = classifyGeminiHttpError(error);
      if (classified.isRateLimit) {
        res.status(429).json({
          error: 'تم تجاوز حد الطلبات المؤقت المجاني. يرجى الانتظار لحظات ثم المحاولة مجدداً.',
        });
        return;
      }
      const msg = error instanceof Error ? error.message : '';
      if (msg.includes('timed out')) {
        res.status(504).json({
          error: 'استغرق تحليل الفيديو وقتاً طويلاً. جرّب مقطع يوتيوب أقصر (أقل من 15 دقيقة).',
        });
        return;
      }
      res.status(500).json({
        error: 'تعذر استخراج الكلمات من رابط اليوتيوب حالياً. تأكد من أن الرابط عام ويحتوي على كلام إنجليزي.',
      });
    }
  });

  // 3f. Foreign Podcast Extractor from Uploaded Audio/Video Clip (MP3/WAV/M4A/MP4/WEBM)
  app.post('/api/podcast/media-extract', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
      };
      const base64Data = String(body.base64Data ?? '').trim();
      const mimeType = String(body.mimeType ?? 'audio/mpeg').split(';')[0].trim();
      const fileName = String(body.fileName ?? 'podcast-clip').trim().slice(0, 120);

      if (!base64Data) {
        res.status(400).json({ error: 'يرجى اختيار ملف صوتي أو فيديو أولاً.' });
        return;
      }
      if (base64Data.length > 24 * 1024 * 1024) {
        res.status(413).json({ error: 'حجم الملف كبير جداً (الحد الأقصى 16 ميجابايت للملف المباشر).' });
        return;
      }
      if (!hasConfiguredGeminiKey()) {
        res.status(503).json({
          error: 'خدمة تحليل الملفات الصوتية غير متاحة مؤقتاً حالياً. حاول مجدداً بعد قليل.',
        });
        return;
      }

      const { text: mediaRawText } = await generateMultimodalWithRouter({
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: base64Data } },
              {
                text: `Transcribe the English speech from this audio/video clip into sequential timestamped segments (up to 25 segments with startSec, endSec, en, ar Arabic translation), provide titleEn, titleAr, summaryAr, and extract 8-18 key English vocabulary words (word, arabicMeaning, partOfSpeech, phonetic, exampleEn, exampleAr, level).`,
              },
            ],
          },
        ],
        jsonMode: true,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            titleEn: { type: Type.STRING },
            titleAr: { type: Type.STRING },
            summaryAr: { type: Type.STRING },
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                  en: { type: Type.STRING },
                  ar: { type: Type.STRING },
                },
                required: ['startSec', 'endSec', 'en', 'ar'],
              },
            },
            extractedWords: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  arabicMeaning: { type: Type.STRING },
                  partOfSpeech: { type: Type.STRING },
                  phonetic: { type: Type.STRING },
                  exampleEn: { type: Type.STRING },
                  exampleAr: { type: Type.STRING },
                  level: { type: Type.STRING },
                },
                required: ['word', 'arabicMeaning', 'partOfSpeech', 'level'],
              },
            },
          },
          required: ['titleEn', 'titleAr', 'summaryAr', 'segments', 'extractedWords'],
        },
        timeoutMs: 45000,
        label: 'media-extract',
      });

      const parsed = parseJsonSafe<{
        titleEn?: string;
        titleAr?: string;
        summaryAr?: string;
        segments?: Array<{ startSec?: number; endSec?: number; en?: string; ar?: string }>;
        extractedWords?: Array<{
          word?: string;
          arabicMeaning?: string;
          partOfSpeech?: string;
          phonetic?: string;
          exampleEn?: string;
          exampleAr?: string;
          level?: string;
        }>;
      }>(mediaRawText);

      let lastEnd = 0;
      const cleanSegments = (parsed.segments ?? [])
        .map((seg) => {
          const en = String(seg?.en ?? '').replace(/[*_`#[\]]/g, '').replace(/\s+/g, ' ').trim();
          const ar = String(seg?.ar ?? '').trim();
          const rawStart = Number(seg?.startSec ?? lastEnd);
          const rawEnd = Number(seg?.endSec ?? rawStart + 4);
          const startSec = Number.isFinite(rawStart) && rawStart >= 0 ? rawStart : lastEnd;
          const endSec =
            Number.isFinite(rawEnd) && rawEnd > startSec ? rawEnd : startSec + Math.max(2.5, en.split(/\s+/).length * 0.42);
          lastEnd = endSec;
          return { startSec, endSec, en, ar };
        })
        .filter((s) => s.en.length > 0)
        .slice(0, 30);

      if (cleanSegments.length === 0) {
        res.status(422).json({ error: 'لم يتم العثور على كلام إنجليزي واضح في هذا الملف.' });
        return;
      }

      const extractedWords = normalizeExtractedPodcastWords(parsed.extractedWords ?? []);

      res.json({
        episode: {
          id: `media-${Date.now()}`,
          sourceType: 'file',
          titleEn: (parsed.titleEn || fileName || 'Uploaded Audio Podcast').trim(),
          titleAr: (parsed.titleAr || 'مقطع صوتي أجنبي مستخرج').trim(),
          summaryAr: (parsed.summaryAr || 'تم تفريغ المقطع الصوتي واستخراج مفرداته مع التزامن.').trim(),
          segments: cleanSegments,
          extractedWords,
          createdAt: Date.now(),
        },
      });
    } catch (error) {
      console.error('Error in POST /api/podcast/media-extract:', error);
      const classified = classifyGeminiHttpError(error);
      if (classified.isRateLimit) {
        res.status(429).json({
          error: 'تم تجاوز حد الطلبات المؤقت المجاني. يرجى الانتظار لحظات ثم المحاولة مجدداً.',
        });
        return;
      }
      res.status(500).json({ error: 'تعذر تحليل الملف الصوتي حالياً.' });
    }
  });

  // 3c. Spoken Reading Evaluation & Red-Highlight Pronunciation Error Correction
  app.post('/api/reading/evaluate', async (req, res) => {
    try {
      const { targetText, audioBase64, mimeType, browserTranscript } = (req.body || {}) as {
        targetText?: string;
        audioBase64?: string;
        mimeType?: string;
        browserTranscript?: string;
      };

      const cleanTarget = String(targetText ?? '').trim().slice(0, 2500);
      const cleanBrowserTranscript = String(browserTranscript ?? '').trim().slice(0, 2500);
      if (!cleanTarget || (!audioBase64 && !cleanBrowserTranscript)) {
        res.status(400).json({ error: 'يرجى تسجيل قراءتك بصوتك أولاً للتصحيح.' });
        return;
      }

      const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim();
      let transcript = '';
      let sttError: unknown = null;
      let usedBrowserStt = false;

      if (audioBase64) {
        try {
          const sttRes = await transcribeAudioWithRouter({
            audioBase64,
            mimeType: cleanMime,
            instructionPrompt:
              'Transcribe the spoken English audio verbatim exactly as heard. Do not auto-correct mispronounced or skipped words; transcribe the closest English words actually spoken. Output only the spoken English words, or "(silence)" if no speech was heard.',
            languageHint: 'en',
          });
          transcript = sttRes.transcript;
        } catch (err) {
          sttError = err;
        }
      }

      if (!transcript && cleanBrowserTranscript) {
        transcript = cleanBrowserTranscript;
        usedBrowserStt = true;
      } else if (!transcript && sttError) {
        throw sttError;
      }

      if (!transcript || transcript.toLowerCase().includes('silence')) {
        const emptyAlign = alignSpokenReading(cleanTarget, '');
        res.json({
          transcript: '',
          score: 0,
          matched: false,
          summaryAr:
            'لم نتمكن من سماع صوت واضح في التسجيل. قرّب الميكروفون واقرأ النص بصوت مسموع وواضح.',
          alignedTokens: emptyAlign.alignedTokens,
          corrections: emptyAlign.corrections,
          extraSpokenWords: [],
        });
        return;
      }

      const aligned = alignSpokenReading(cleanTarget, transcript);
      let summaryAr = aligned.matched
        ? 'ممتاز! قرأت النص بنطق سليم وواضح دون أخطاء لفظية.'
        : `أحسنت المحاولة! نطقت معظم الكلمات بوضوح، وهناك ${aligned.corrections.length} ${
            aligned.corrections.length === 1 ? 'كلمة تحتاج' : 'كلمات تحتاج'
          } تصحيحاً باللون الأحمر أدناه.`;

      const tipsMap = new Map<string, string>();

      // Enrich word-level pronunciation tips via AI router when mistakes exist
      if ((aligned.corrections.length > 0 || aligned.score < 100) && hasAnyTextAiConfigured()) {
        try {
          const errorSummary = aligned.corrections
            .slice(0, 10)
            .map((c) =>
              c.kind === 'missing'
                ? `Missing/skipped: "${c.expectedWord}"`
                : `Expected "${c.expectedWord}", heard "${c.spokenAs}"`
            )
            .join('; ');

          const { data: coachParsed } = await generateJsonWithRouter<{
            summaryAr?: string;
            wordTips?: Array<{ expectedWord?: string; tipAr?: string }>;
          }>({
            prompt: `You are an encouraging English pronunciation coach for Arabic-speaking learners.
Target text: "${cleanTarget}"
Verbatim spoken transcript: "${transcript}"
Detected differences: ${errorSummary || 'Minor pronunciation hesitation'}

Return ONLY valid JSON with:
1. summaryAr: 1-2 encouraging Arabic sentences evaluating the reading clarity.
2. wordTips: array of { expectedWord, tipAr } for up to 8 affected target words giving a short practical Arabic pronunciation tip explaining how to pronounce the word correctly.`,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summaryAr: { type: Type.STRING },
                wordTips: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      expectedWord: { type: Type.STRING },
                      tipAr: { type: Type.STRING },
                    },
                    required: ['expectedWord', 'tipAr'],
                  },
                },
              },
              required: ['summaryAr', 'wordTips'],
            },
            timeoutMs: 12000,
            label: 'reading-evaluate-coach',
          });

          if (coachParsed.summaryAr?.trim()) {
            summaryAr = coachParsed.summaryAr.trim();
          }
          for (const item of coachParsed.wordTips ?? []) {
            const key = String(item.expectedWord ?? '')
              .toLowerCase()
              .replace(/[^a-z0-9']/g, '');
            const tip = String(item.tipAr ?? '').trim();
            if (key && tip) {
              tipsMap.set(key, tip);
            }
          }
        } catch (coachErr) {
          console.warn('AI reading coaching skipped, returning aligned word errors:', coachErr);
        }
      }

      const enrichedTokens = aligned.alignedTokens.map((tok) => {
        if (tok.kind === 'correct') return tok;
        const key = tok.expectedWord.toLowerCase().replace(/[^a-z0-9']/g, '');
        const tipAr = tipsMap.get(key);
        return tipAr ? { ...tok, tipAr } : tok;
      });

      const enrichedCorrections = aligned.corrections.map((c) => {
        const key = c.expectedWord.toLowerCase().replace(/[^a-z0-9']/g, '');
        const tipAr = tipsMap.get(key);
        return tipAr ? { ...c, correctionTipAr: tipAr } : c;
      });

      res.json({
        transcript,
        score: aligned.score,
        matched: aligned.matched,
        summaryAr,
        alignedTokens: enrichedTokens,
        corrections: enrichedCorrections,
        extraSpokenWords: aligned.extraSpokenWords,
        ...(usedBrowserStt
          ? {
              fallbackMode: true,
              fallbackNoticeAr: 'تم التقاط نطقك عبر التعرف الصوتي المدمج واستكمال التصحيح تلقائياً.',
            }
          : {}),
      });
    } catch (error) {
      console.error('Error in POST /api/reading/evaluate:', error);
      const classified = classifyGeminiHttpError(error);
      if (classified.isRateLimit) {
        res.status(429).json({
          error: 'تم تجاوز حد الطلبات المؤقت لمحركات التحليل الصوتي. يرجى المحاولة بعد قليل أو استخدام متصفح يدعم التعرف الصوتي.',
        });
        return;
      }
      res.status(500).json({
        error: 'تعذر تحليل قراءتك الصوتية حالياً. تأكد من صلاحية الميكروفون وحاول مجدداً.',
      });
    }
  });

  // 4. Sentence Ordering Exercise Generator
  app.post('/api/exercises/sentences', async (req, res) => {
    try {
      const { words = [] } = (req.body || {}) as {
        words?: Array<{ word: string; arabicMeaning: string; partOfSpeech?: string }>;
      };

      if (hasAnyTextAiConfigured()) {
        try {
          const focusList = words
            .slice(0, 8)
            .map((w) => `${w.word} (${w.arabicMeaning})`)
            .join(', ');

          const prompt = `Create 6 practical, natural English sentences (5 to 9 words each) for a sentence-reordering exercise for Arabic learners.
${focusList ? `Incorporate these learner words where natural: ${focusList}` : 'Use everyday useful English vocabulary.'}

Return ONLY valid JSON: { "sentences": [{ "id", "sentenceEn", "sentenceAr", "focusWord" }] }.
For each sentence provide:
- id: unique string
- sentenceEn: clean natural English sentence without extra quotes (standard punctuation at end).
- sentenceAr: accurate Arabic translation.
- focusWord: the key vocabulary word highlighted in the sentence.`;

          const { data: parsed, meta } = await generateJsonWithRouter<{
            sentences?: Array<{
              id: string;
              sentenceEn: string;
              sentenceAr: string;
              focusWord: string;
            }>;
          }>({
            prompt,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                sentences: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      sentenceEn: { type: Type.STRING },
                      sentenceAr: { type: Type.STRING },
                      focusWord: { type: Type.STRING },
                    },
                    required: ['id', 'sentenceEn', 'sentenceAr', 'focusWord'],
                  },
                },
              },
              required: ['sentences'],
            },
            timeoutMs: 14000,
            label: 'exercises-sentences',
          });

          const exercises = (parsed.sentences ?? [])
            .filter((s) => s?.sentenceEn && s?.sentenceAr)
            .map((s, idx) => {
              const tokens = String(s.sentenceEn)
                .trim()
                .split(/\s+/)
                .filter(Boolean);
              return {
                id: s.id || `sent-${idx + 1}`,
                sentenceEn: String(s.sentenceEn).trim(),
                sentenceAr: String(s.sentenceAr).trim(),
                focusWord: String(s.focusWord || tokens[0] || '').trim(),
                tokens,
              };
            })
            .filter((ex) => ex.tokens.length >= 3);

          if (exercises.length > 0) {
            res.json({ exercises, engineUsed: `${meta.provider}:${meta.model}` });
            return;
          }
        } catch (aiErr) {
          console.warn('AI sentence generation fell back to local builder:', aiErr);
        }
      }

      const fallbackExercises = buildFallbackSentenceExercises(words);
      res.json({
        exercises: fallbackExercises,
        fallbackMode: true,
        fallbackNoticeAr: 'تم تجهيز جمل التمرين تلقائياً من المحرك التعليمي المدمج لضمان الاستمرار دون انقطاع.',
      });
    } catch (error) {
      console.error('Error in /api/exercises/sentences:', error);
      res.status(500).json({
        error: 'تعذر تجهيز تمارين ترتيب الجمل حالياً.',
      });
    }
  });

  // 5. Daily Challenge Generator
  app.post('/api/daily-challenge/generate', async (req, res) => {
    try {
      const {
        source = 'topic',
        topic = 'travel',
        userWords = [],
        level = 'intermediate',
        dateKey,
      } = (req.body || {}) as {
        source?: 'user_words' | 'topic';
        topic?: 'travel' | 'work' | 'food' | 'daily';
        userWords?: Array<{ word: string; arabicMeaning: string }>;
        level?: string;
        dateKey?: string;
      };

      const todayStr = dateKey || new Date().toISOString().slice(0, 10);
      const dailyCacheKey =
        source === 'topic' ? `${todayStr}::${topic}::${level}` : null;
      if (dailyCacheKey) {
        const cachedDaily = dailyChallengeCache.get(dailyCacheKey);
        if (cachedDaily) {
          res.json(cachedDaily);
          return;
        }
      }

      const topicNames: Record<string, string> = {
        travel: 'Travel & Airports (السفر والمطارات)',
        work: 'Workplace & Meetings (العمل والاجتماعات)',
        food: 'Food & Dining (الطعام والمطاعم)',
        daily: 'Everyday Conversations (المحادثة اليومية)',
      };

      if (hasAnyTextAiConfigured()) {
        try {
          const userWordsText = userWords
            .slice(0, 12)
            .map((w) => `${w.word} = ${w.arabicMeaning}`)
            .join('; ');

          const contextInstruction =
            source === 'user_words' && userWords.length >= 3
              ? `Focus the challenge primarily on reviewing the learner's own saved words: ${userWordsText}. Also introduce 3 related bonus vocabulary words.`
              : `Focus the challenge on the theme: ${topicNames[topic] || topicNames.daily} tailored around ${level} level. Introduce 3 useful themed vocabulary words in "newWords" and build the tasks around this theme.`;

          const prompt = `Create a short, fun, engaging Daily English Challenge for an Arabic-speaking learner.
${contextInstruction}

Return ONLY valid JSON with:
1. titleAr: Engaging short Arabic title for today's challenge.
2. themeLabelAr: Short Arabic theme label.
3. tasks: EXACTLY 5 quick tasks:
   - 2 "choice" tasks (pick correct word/meaning, 4 options)
   - 2 "fill_blank" tasks (sentence with _____, 4 options for fast fun tapping OR clear single-word answer; provide 4 options so mobile/desktop taps feel snappy!)
   - 1 "speak" task (a practical short English phrase to pronounce aloud; promptEn is the phrase to say, correctAnswer is the same phrase).
4. newWords: 3 fresh, useful English vocabulary words (with arabicMeaning, partOfSpeech, phonetic IPA, exampleEn, exampleAr, level) that the learner can save to their deck.`;

          const { data: parsed, meta } = await generateJsonWithRouter<{
            titleAr?: string;
            themeLabelAr?: string;
            tasks?: Array<Record<string, unknown>>;
            newWords?: Array<Record<string, unknown>>;
          }>({
            prompt,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titleAr: { type: Type.STRING },
                themeLabelAr: { type: Type.STRING },
                tasks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      type: { type: Type.STRING },
                      promptAr: { type: Type.STRING },
                      promptEn: { type: Type.STRING },
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      correctAnswer: { type: Type.STRING },
                      tipAr: { type: Type.STRING },
                    },
                    required: [
                      'id',
                      'type',
                      'promptAr',
                      'promptEn',
                      'correctAnswer',
                      'tipAr',
                    ],
                  },
                },
                newWords: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      word: { type: Type.STRING },
                      arabicMeaning: { type: Type.STRING },
                      partOfSpeech: { type: Type.STRING },
                      phonetic: { type: Type.STRING },
                      exampleEn: { type: Type.STRING },
                      exampleAr: { type: Type.STRING },
                      level: { type: Type.STRING },
                    },
                    required: [
                      'word',
                      'arabicMeaning',
                      'partOfSpeech',
                      'phonetic',
                      'exampleEn',
                      'exampleAr',
                      'level',
                    ],
                  },
                },
              },
              required: ['titleAr', 'themeLabelAr', 'tasks', 'newWords'],
            },
            timeoutMs: 16000,
            label: 'daily-challenge-generate',
          });

          const cleanTasks = (parsed.tasks ?? []).map((t, idx) => ({
            id: String(t.id || `task-${idx + 1}`),
            type: ['choice', 'fill_blank', 'speak'].includes(String(t.type))
              ? String(t.type)
              : 'choice',
            promptAr: String(t.promptAr || ''),
            promptEn: String(t.promptEn || ''),
            options: Array.isArray(t.options) ? t.options.map(String) : undefined,
            correctAnswer: String(t.correctAnswer || ''),
            tipAr: String(t.tipAr || ''),
          }));

          if (cleanTasks.length >= 3) {
            const dailyPayload = {
              dateKey: todayStr,
              titleAr: parsed.titleAr || 'تحدي اليوم السريع',
              themeLabelAr: parsed.themeLabelAr || 'مفردات مختارة',
              tasks: cleanTasks,
              newWords: (parsed.newWords ?? []).map((w) => ({
                word: String(w.word || ''),
                arabicMeaning: String(w.arabicMeaning || ''),
                partOfSpeech: ['noun', 'verb', 'adjective', 'adverb', 'phrase', 'other'].includes(
                  String(w.partOfSpeech).toLowerCase()
                )
                  ? String(w.partOfSpeech).toLowerCase()
                  : 'other',
                phonetic: String(w.phonetic || ''),
                exampleEn: String(w.exampleEn || ''),
                exampleAr: String(w.exampleAr || ''),
                level: ['beginner', 'intermediate', 'advanced'].includes(
                  String(w.level).toLowerCase()
                )
                  ? String(w.level).toLowerCase()
                  : 'intermediate',
              })),
              engineUsed: `${meta.provider}:${meta.model}`,
            };

            if (dailyCacheKey) {
              setBoundedCache(dailyChallengeCache, dailyCacheKey, dailyPayload, MAX_DAILY_CACHE);
            }

            res.json(dailyPayload);
            return;
          }
        } catch (aiErr) {
          console.warn('AI daily challenge fell back cleanly to local builder:', aiErr);
        }
      }

      const fallbackDaily = buildFallbackDailyChallenge({
        source,
        topic,
        userWords,
        level,
        dateKey: todayStr,
      });
      res.json({
        ...fallbackDaily,
        fallbackMode: true,
        fallbackNoticeAr: 'تم تجهيز تحدي اليوم من المحرك التعليمي المدمج لضمان استمرار التمرين دون توقف.',
      });
    } catch (error) {
      console.error('Error in /api/daily-challenge/generate:', error);
      res.status(500).json({
        error: 'تعذر تجهيز تحدي اليوم حالياً. يرجى المحاولة بعد قليل.',
      });
    }
  });

  // 5b. Speech-to-Text for Voice Conversation with the AI Tutor (multi-engine STT rotation)
  app.post('/api/chat/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType } = (req.body || {}) as {
        audioBase64?: string;
        mimeType?: string;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length > 12_000_000) {
        res.status(400).json({ error: 'يرجى تسجيل رسالة صوتية صالحة أولاً.' });
        return;
      }

      const cleanMime = (mimeType || 'audio/webm').split(';')[0].trim();
      const { transcript, provider, model } = await transcribeAudioWithRouter({
        audioBase64,
        mimeType: cleanMime,
        instructionPrompt:
          'Transcribe the spoken audio accurately. The speaker is an Arabic learner practicing English and may speak in English, Arabic, or a mix of both. Return ONLY the exact spoken words without explanations, or "(silence)" if no speech is audible.',
        languageHint: 'auto',
      });

      const cleanTranscript = transcript.trim();
      if (!cleanTranscript || cleanTranscript.toLowerCase() === '(silence)' || cleanTranscript.toLowerCase() === 'silence') {
        res.json({ transcript: '' });
        return;
      }

      res.json({ transcript: cleanTranscript, engineUsed: `${provider}:${model}` });
    } catch (error) {
      console.error('Error in POST /api/chat/transcribe:', error);
      const classified = classifyGeminiHttpError(error);
      res.status(classified.status).json({
        error: classified.isRateLimit
          ? 'تم تجاوز حد الطلبات المؤقت لمحركات التفريغ الصوتي.'
          : 'تعذر تحويل الصوت إلى نص حالياً.',
      });
    }
  });

  // Evaluate user-composed English sentence using 2-3 saved vocabulary words and suggest natural American phrasing
  app.post('/api/evaluate-user-sentence', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        targetWords?: Array<{ word?: string; arabicMeaning?: string; partOfSpeech?: string }>;
        userSentence?: string;
      };

      const rawSentence = typeof body.userSentence === 'string' ? body.userSentence.trim() : '';
      if (rawSentence.length < 3) {
        res.status(400).json({ error: 'يرجى كتابة جملة إنجليزية كاملة أولاً.' });
        return;
      }
      if (rawSentence.length > 420) {
        res.status(400).json({ error: 'الجملة طويلة جداً (الحد الأقصى 420 حرفاً).' });
        return;
      }

      const targetWords = (Array.isArray(body.targetWords) ? body.targetWords : [])
        .map((item) => ({
          word: typeof item?.word === 'string' ? item.word.trim().slice(0, 60) : '',
          arabicMeaning:
            typeof item?.arabicMeaning === 'string' ? item.arabicMeaning.trim().slice(0, 120) : '',
          partOfSpeech:
            typeof item?.partOfSpeech === 'string' ? item.partOfSpeech.trim().slice(0, 30) : '',
        }))
        .filter((item) => item.word.length > 0)
        .slice(0, 4);

      if (targetWords.length === 0) {
        res.status(400).json({ error: 'يرجى تحديد الكلمات المستهدفة للتقييم.' });
        return;
      }

      const wordsListDesc = targetWords
        .map(
          (w, idx) =>
            `${idx + 1}. "${w.word}"${w.arabicMeaning ? ` (${w.arabicMeaning})` : ''}${w.partOfSpeech ? ` [${w.partOfSpeech}]` : ''}`
        )
        .join('\n');

      if (hasAnyTextAiConfigured()) {
        try {
          const prompt = `You are a supportive American English tutor evaluating an Arabic-speaking learner's sentence.

Target vocabulary words the learner was asked to use together in ONE coherent English sentence:
${wordsListDesc}

Learner's written sentence:
"${rawSentence}"

Evaluate carefully and return ONLY valid JSON:
1. Check if each target word (or a valid grammatical inflection like plural/tense) appears meaningfully and accurately in the sentence.
2. Evaluate grammar, prepositions, word order, spelling, and naturalness (score 0 to 100; isValid true if grammatically understandable and uses the target words properly).
3. In "grammarIssuesAr", write clear, helpful feedback in Arabic: praise what they did well, point out any grammar/spelling/usage errors or missing target words.
4. In "naturalAmericanSentence", write ONE smooth, authentic, everyday **American English** sentence that naturally incorporates ALL of the target words together (preserving the learner's idea if close, or polishing it into idiomatic US English).
5. In "naturalAmericanAr", provide an accurate natural Arabic translation of "naturalAmericanSentence".
6. In "tipAr", give 1 brief practical Arabic tip on why the American phrasing sounds natural.`;

          const { data: parsed, meta } = await generateJsonWithRouter<{
            isValid?: boolean;
            score?: number;
            usedWords?: string[];
            missingWords?: string[];
            grammarIssuesAr?: string;
            naturalAmericanSentence?: string;
            naturalAmericanAr?: string;
            tipAr?: string;
          }>({
            prompt,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isValid: { type: Type.BOOLEAN },
                score: { type: Type.INTEGER },
                usedWords: { type: Type.ARRAY, items: { type: Type.STRING } },
                missingWords: { type: Type.ARRAY, items: { type: Type.STRING } },
                grammarIssuesAr: { type: Type.STRING },
                naturalAmericanSentence: { type: Type.STRING },
                naturalAmericanAr: { type: Type.STRING },
                tipAr: { type: Type.STRING },
              },
              required: [
                'isValid',
                'score',
                'usedWords',
                'missingWords',
                'grammarIssuesAr',
                'naturalAmericanSentence',
                'naturalAmericanAr',
                'tipAr',
              ],
            },
            timeoutMs: 14000,
            label: 'evaluate-user-sentence',
          });

          const score =
            typeof parsed.score === 'number' && Number.isFinite(parsed.score)
              ? Math.max(0, Math.min(100, Math.round(parsed.score)))
              : 70;

          res.json({
            isValid: Boolean(parsed.isValid),
            score,
            usedWords: Array.isArray(parsed.usedWords) ? parsed.usedWords : [],
            missingWords: Array.isArray(parsed.missingWords) ? parsed.missingWords : [],
            grammarIssuesAr:
              typeof parsed.grammarIssuesAr === 'string' && parsed.grammarIssuesAr.trim()
                ? parsed.grammarIssuesAr.trim()
                : 'جملة جيدة، راجع الصياغة الأمريكية المقترحة أدناه.',
            naturalAmericanSentence:
              typeof parsed.naturalAmericanSentence === 'string' && parsed.naturalAmericanSentence.trim()
                ? parsed.naturalAmericanSentence.trim()
                : rawSentence,
            naturalAmericanAr:
              typeof parsed.naturalAmericanAr === 'string' ? parsed.naturalAmericanAr.trim() : '',
            tipAr: typeof parsed.tipAr === 'string' ? parsed.tipAr.trim() : '',
            engineUsed: `${meta.provider}:${meta.model}`,
          });
          return;
        } catch (aiErr) {
          console.warn('AI sentence evaluation fell back cleanly to local evaluator:', aiErr);
        }
      }

      const localEval = await evaluateUserSentenceLocally({
        targetWords,
        userSentence: rawSentence,
      });
      res.json({
        ...localEval,
        fallbackMode: true,
        fallbackNoticeAr: 'تم تصحيح جملتك بالمحرك المحلي المدمج لاستمرار التمرين دون توقف.',
      });
    } catch (error) {
      console.error('Error in POST /api/evaluate-user-sentence:', error);
      res.status(500).json({
        error: 'تعذر تقييم الجملة حالياً. حاول مجدداً.',
      });
    }
  });

  // 6. Smart Bilingual & Voice-Ready AI English Tutor Chat (Streaming SSE via gemini-4-hydrogen)
  app.post('/api/chat', async (req, res) => {
    try {
      const {
        messages = [],
        chatMode = 'conversation',
        userLevel = null,
        userWords = [],
        userWeakWords = [],
        voiceConversation = false,
        dialect = 'us',
        scenario = 'free',
      } = (req.body || {}) as {
        messages?: Array<{ role: 'user' | 'model'; text: string }>;
        chatMode?: 'conversation' | 'grammar' | 'vocab';
        userLevel?: string | null;
        userWords?: Array<{ word: string; arabicMeaning: string }>;
        userWeakWords?: Array<{ word: string; arabicMeaning: string }>;
        voiceConversation?: boolean;
        dialect?: 'us' | 'uk';
        scenario?: string;
      };

      const cleanMessages = messages
        .filter(
          (m) =>
            m &&
            (m.role === 'user' || m.role === 'model') &&
            typeof m.text === 'string' &&
            m.text.trim().length > 0
        )
        .slice(-20)
        .map((m) => ({
          role: m.role,
          parts: [{ text: m.text.trim().slice(0, 2000) }],
        }));

      if (cleanMessages.length === 0) {
        res.status(400).json({ error: 'يرجى كتابة رسالة أو التحدث بالميكروفون للبدء.' });
        return;
      }

      const vocabSummary = userWords
        .slice(0, 12)
        .map((w) => `${w.word} (${w.arabicMeaning})`)
        .join(', ');

      const weakWordsSummary = userWeakWords
        .slice(0, 8)
        .map((w) => `${w.word} (${w.arabicMeaning})`)
        .join(', ');

      const levelHint =
        userLevel === 'beginner'
          ? 'The learner level is Beginner (مبتدئ) — keep English sentences simple, short, and clear.'
          : userLevel === 'advanced'
            ? 'The learner level is Advanced (متقدم) — use rich natural idiomatic English.'
            : 'The learner level is Intermediate (متوسط) — use natural everyday English.';

      const dialectHint =
        dialect === 'uk'
          ? 'Use natural British English phrasing and spelling.'
          : 'Use natural American English phrasing and spelling.';

      const scenarioLabels: Record<string, string> = {
        free: 'Free everyday English conversation',
        travel: 'Airport, hotel, and travel roleplay',
        work: 'Workplace communication and job interview roleplay',
        restaurant: 'Ordering food at a café or restaurant roleplay',
        daily: 'Daily life, shopping, and making friends',
        weak_words: `Actively practicing the learner's challenging words (${weakWordsSummary || vocabSummary || 'saved words'})`,
      };
      const scenarioDesc = scenarioLabels[scenario] || scenarioLabels.free;

      const voiceFormattingGuide = voiceConversation
        ? 'IMPORTANT FOR VOICE CONVERSATION: Write your response in clean, natural spoken language without heavy markdown symbols (#, *, bullet lists) so it sounds natural when read aloud. First give your spoken English response (2-3 crisp conversational sentences ending with a natural question). Then if the user made a mistake or needs clarity, add a brief line starting with "💡 تصحيح:" or "الترجمة:" in short Arabic.'
        : 'Format clearly without clutter. If the user made any English mistake, include a gentle "💡 التصحيح:" line with a short Arabic explanation, plus an engaging follow-up question or practical next step.';

      const modeInstruction =
        chatMode === 'grammar'
          ? `Mode: Grammar & Practical Usage Coach. Explain concisely in Arabic, give 2-3 clear everyday English examples with Arabic meanings, point out any common trap to avoid, and invite the learner to try 1 practice sentence.`
          : chatMode === 'vocab'
            ? `Mode: Personal Vocabulary Trainer. Actively help the learner practice their saved words (${vocabSummary || 'common English words'})${weakWordsSummary ? ` and prioritize weak/mistake words (${weakWordsSummary})` : ''}. Use short interactive dialogues, fill-in-the-blank challenges, or ask them to reply using a target word.`
            : `Mode: Bilingual English Conversation Partner. Scenario: ${scenarioDesc}. Reply warmly in natural English (2-3 sentences) to keep a real dialogue going, subtly weave in saved/weak words when natural (${weakWordsSummary || vocabSummary || 'everyday words'}), gently correct mistakes in Arabic if any, and end with an engaging English question.`;

      const systemInstruction = `You are a highly effective, supportive bilingual English-Arabic personal tutor inside the "English Card" app.
${levelHint}
${dialectHint}
${modeInstruction}
${voiceFormattingGuide}`;

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');

      const chatTurns = cleanMessages.map((m) => ({
        role: m.role,
        text: m.parts[0]?.text || '',
      }));

      let sentAnyChunk = false;
      try {
        for await (const chunk of streamChatWithRouter({
          messages: chatTurns,
          systemInstruction,
        })) {
          if (chunk.text) {
            sentAnyChunk = true;
            res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
          }
        }
      } catch (streamErr) {
        console.warn('All cloud chat streams unavailable or interrupted, checking fallback:', streamErr);
        if (!sentAnyChunk) {
          const fallbackReply = await buildFallbackTutorReply({
            messages: chatTurns,
            chatMode,
            userWords,
            userWeakWords,
            dialect,
            scenario,
          });
          res.write(`data: ${JSON.stringify({ text: fallbackReply, fallbackMode: true })}\n\n`);
        }
      }

      res.write('data: [DONE]\n\n');
      res.end();
    } catch (error) {
      console.error('Error in /api/chat:', error);
      const errMessage = 'تعذر الاتصال بالمعلم الذكي حالياً. حاول مجدداً.';
      if (!res.headersSent) {
        res.status(500).json({ error: errMessage });
      } else {
        res.write(`data: ${JSON.stringify({ error: errMessage })}\n\n`);
        res.end();
      }
    }
  });

  // Built-in Arabic-English Dictionary File, Professional Specialties & App-Path Export Storage
  app.get('/api/dictionary', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';
    const level = typeof req.query.level === 'string' ? req.query.level : 'all';
    const specialtyParam = typeof req.query.specialty === 'string' ? req.query.specialty : 'general';
    const specialty = normalizeSpecialty(specialtyParam);

    const generalEntries = getBuiltInDictionaryEntries();
    const specialtyEntries = specialty !== 'general' ? getSpecialtyEntries(specialty) : [];

    const sourceEntries =
      specialty !== 'general'
        ? specialtyEntries
        : generalEntries;

    const qLower = q.trim().toLowerCase();
    const filtered =
      specialty !== 'general'
        ? sourceEntries.filter((entry) => {
            if (category && category !== 'all' && entry.category !== category) return false;
            if (level && level !== 'all' && entry.level !== level) return false;
            if (!qLower) return true;
            return (
              entry.word.toLowerCase().includes(qLower) ||
              entry.arabicMeaning.toLowerCase().includes(qLower) ||
              entry.exampleEn.toLowerCase().includes(qLower) ||
              entry.exampleAr.toLowerCase().includes(qLower)
            );
          })
        : searchBuiltInDictionary({ query: q, category, level });

    const categories = Array.from(new Set(sourceEntries.map((e) => e.category)));

    res.json({
      entries: filtered,
      categories,
      totalCount: sourceEntries.length,
      specialty,
    });
  });

  app.post('/api/dictionary/generate-specialty', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        specialty?: string;
        focusTopic?: string;
        level?: string;
        count?: number;
      };
      const specialty = normalizeSpecialty(body.specialty);
      const specialtyMeta = getSpecialtyMeta(specialty);
      const focusTopic =
        typeof body.focusTopic === 'string' ? body.focusTopic.trim().slice(0, 120) : '';
      const requestedLevel =
        body.level === 'beginner' || body.level === 'intermediate' || body.level === 'advanced'
          ? body.level
          : 'all';
      const count = Math.min(12, Math.max(6, Number(body.count) || 8));

      const fallbackEntries =
        specialty !== 'general'
          ? getSpecialtyEntries(specialty)
          : getBuiltInDictionaryEntries().slice(0, count);

      if (hasAnyTextAiConfigured()) {
        try {
          const levelRule =
            requestedLevel === 'all'
              ? 'Include a practical mix of beginner, intermediate, and advanced workplace terms.'
              : `Target difficulty level: ${requestedLevel}.`;
          const focusRule = focusTopic
            ? `Specifically emphasize the sub-topic or role: "${focusTopic}".`
            : '';

          const { data: parsed } = await generateJsonWithRouter<{
            entries?: Array<{
              word?: string;
              arabicMeaning?: string;
              partOfSpeech?: string;
              phonetic?: string;
              exampleEn?: string;
              exampleAr?: string;
              level?: string;
              synonym?: string;
              collocation?: string;
              collocationAr?: string;
              dailySituationAr?: string;
            }>;
          }>({
            prompt: `Generate ${count} high-value English vocabulary words or short professional expressions tailored for an Arabic-speaking learner working or studying in the field of: ${specialtyMeta.englishDomain} (${specialtyMeta.label}).
${levelRule}
${focusRule}

Rules:
- Every word must be genuinely useful in ${specialtyMeta.englishDomain}.
- Each "exampleEn" must be a realistic, authentic sentence from that exact profession/workplace, with an accurate Arabic translation in "exampleAr".
- Provide accurate US/UK IPA phonetics in "phonetic", a clear Arabic meaning in "arabicMeaning", and rich "usageContext" (common synonym, professional collocation + Arabic meaning, and a concise Arabic explanation of when professionals say this term).
Return ONLY valid JSON: { "entries": [...] }.`,
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                entries: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      word: { type: Type.STRING },
                      arabicMeaning: { type: Type.STRING },
                      partOfSpeech: { type: Type.STRING },
                      phonetic: { type: Type.STRING },
                      exampleEn: { type: Type.STRING },
                      exampleAr: { type: Type.STRING },
                      level: { type: Type.STRING },
                      synonym: { type: Type.STRING },
                      collocation: { type: Type.STRING },
                      collocationAr: { type: Type.STRING },
                      dailySituationAr: { type: Type.STRING },
                    },
                    required: [
                      'word',
                      'arabicMeaning',
                      'partOfSpeech',
                      'phonetic',
                      'exampleEn',
                      'exampleAr',
                      'level',
                    ],
                  },
                },
              },
              required: ['entries'],
            },
            timeoutMs: 12000,
            label: 'dictionary-generate-specialty',
          });

          const seen = new Set<string>();
          const generated: Array<
            BilingualDictionaryEntry & {
              specialty: string;
              usageContext?: {
                synonym: string;
                collocation: string;
                collocationAr: string;
                dailySituationAr: string;
              };
            }
          > = [];

          for (const item of parsed.entries ?? []) {
            const word = String(item.word || '').trim();
            const arabicMeaning = String(item.arabicMeaning || '').trim();
            if (!word || !arabicMeaning) continue;
            const lower = word.toLowerCase();
            if (seen.has(lower)) continue;
            seen.add(lower);

            const posRaw = String(item.partOfSpeech || 'other').toLowerCase();
            const partOfSpeech: BilingualDictionaryEntry['partOfSpeech'] =
              posRaw === 'noun' ||
              posRaw === 'verb' ||
              posRaw === 'adjective' ||
              posRaw === 'adverb' ||
              posRaw === 'phrase'
                ? posRaw
                : 'other';

            const lvlRaw = String(item.level || 'intermediate').toLowerCase();
            const level: BilingualDictionaryEntry['level'] =
              lvlRaw === 'beginner' || lvlRaw === 'intermediate' || lvlRaw === 'advanced'
                ? lvlRaw
                : 'intermediate';

            const baseIpa = String(item.phonetic || '').trim() || `/${lower}/`;
            const dialect = buildDualDialectInfo(word, baseIpa);

            generated.push({
              word,
              arabicMeaning,
              partOfSpeech,
              phonetic: dialect.phoneticUs,
              phoneticUs: dialect.phoneticUs,
              phoneticUk: dialect.phoneticUk,
              ...(dialect.spellingUk ? { spellingUk: dialect.spellingUk } : {}),
              exampleEn: String(item.exampleEn || '').trim(),
              exampleAr: String(item.exampleAr || '').trim(),
              level,
              category: focusTopic ? `${specialtyMeta.label} — ${focusTopic}` : specialtyMeta.label,
              specialty,
              usageContext: {
                synonym: String(item.synonym || word).trim(),
                collocation: String(item.collocation || word).trim(),
                collocationAr: String(item.collocationAr || arabicMeaning).trim(),
                dailySituationAr: String(item.dailySituationAr || specialtyMeta.descriptionAr).trim(),
              },
            });
          }

          if (generated.length > 0) {
            res.json({
              entries: generated,
              specialty,
              specialtyLabel: specialtyMeta.label,
              mode: 'ai',
            });
            return;
          }
        } catch {
          // Fall back cleanly to curated professional entries below
        }
      }

      const filteredFallback =
        requestedLevel === 'all'
          ? fallbackEntries
          : fallbackEntries.filter((e) => e.level === requestedLevel);

      res.json({
        entries: filteredFallback.length > 0 ? filteredFallback : fallbackEntries,
        specialty,
        specialtyLabel: specialtyMeta.label,
        mode: 'curated',
      });
    } catch (error) {
      console.error('Error in POST /api/dictionary/generate-specialty:', error);
      res.status(500).json({ error: 'تعذر توليد مفردات التخصص حالياً. حاول مجدداً.' });
    }
  });

  // Save dictionary file inside app path (`data/dictionaries/`) and return download info
  app.post('/api/dictionary/save-export', (req, res) => {
    try {
      const body = (req.body || {}) as {
        format?: string;
        specialty?: string;
        customSlug?: string;
        entries?: Array<Partial<BilingualDictionaryEntry>>;
      };
      const format: 'csv' | 'json' =
        String(body.format || 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
      const specialty = normalizeSpecialty(body.specialty);
      const specialtyMeta = getSpecialtyMeta(specialty);

      let entriesToSave: BilingualDictionaryEntry[] = [];
      if (Array.isArray(body.entries) && body.entries.length > 0) {
        entriesToSave = body.entries
          .filter((e) => e && typeof e.word === 'string' && e.word.trim() && typeof e.arabicMeaning === 'string')
          .slice(0, 500)
          .map((e) => {
            const word = String(e.word || '').trim();
            const dialect = buildDualDialectInfo(word, String(e.phonetic || ''));
            const posRaw = String(e.partOfSpeech || 'other').toLowerCase();
            const lvlRaw = String(e.level || 'intermediate').toLowerCase();
            return {
              word,
              arabicMeaning: String(e.arabicMeaning || '').trim(),
              partOfSpeech:
                posRaw === 'noun' ||
                posRaw === 'verb' ||
                posRaw === 'adjective' ||
                posRaw === 'adverb' ||
                posRaw === 'phrase'
                  ? posRaw
                  : 'other',
              phonetic: String(e.phonetic || dialect.phoneticUs),
              phoneticUs: String(e.phoneticUs || dialect.phoneticUs),
              phoneticUk: String(e.phoneticUk || dialect.phoneticUk),
              ...(e.spellingUk || dialect.spellingUk
                ? { spellingUk: String(e.spellingUk || dialect.spellingUk) }
                : {}),
              exampleEn: String(e.exampleEn || '').trim(),
              exampleAr: String(e.exampleAr || '').trim(),
              level:
                lvlRaw === 'beginner' || lvlRaw === 'intermediate' || lvlRaw === 'advanced'
                  ? lvlRaw
                  : 'intermediate',
              category: String(e.category || specialtyMeta.label).trim(),
            };
          });
      }

      if (entriesToSave.length === 0) {
        entriesToSave =
          specialty !== 'general'
            ? getSpecialtyEntries(specialty)
            : getBuiltInDictionaryEntries();
      }

      const { record } = saveDictionaryFileToAppPath({
        entries: entriesToSave,
        format,
        specialty,
        customSlug: body.customSlug,
      });

      res.status(201).json({
        file: record,
        downloadUrl: `/api/dictionary/saved/${encodeURIComponent(record.fileName)}/download`,
      });
    } catch (error) {
      console.error('Error in POST /api/dictionary/save-export:', error);
      res.status(500).json({ error: 'تعذر حفظ القاموس داخل مسار التطبيق.' });
    }
  });

  app.get('/api/dictionary/saved', (_req, res) => {
    try {
      res.json({
        directoryPath: 'data/dictionaries',
        files: listSavedDictionaryFiles(),
      });
    } catch (error) {
      console.error('Error in GET /api/dictionary/saved:', error);
      res.status(500).json({ error: 'تعذر قراءة القواميس المحفوظة في مسار التطبيق.' });
    }
  });

  app.get('/api/dictionary/saved/:fileName', (req, res) => {
    try {
      const loaded = readSavedDictionaryEntries(String(req.params.fileName || ''));
      if (!loaded) {
        res.status(404).json({ error: 'لم يتم العثور على ملف القاموس في مسار التطبيق.' });
        return;
      }
      res.json({
        file: loaded.record,
        entries: loaded.entries,
      });
    } catch (error) {
      console.error('Error in GET /api/dictionary/saved/:fileName:', error);
      res.status(500).json({ error: 'تعذر فتح ملف القاموس المحفوظ.' });
    }
  });

  app.get('/api/dictionary/saved/:fileName/download', (req, res) => {
    try {
      const fileName = String(req.params.fileName || '');
      const target = getSafeDictionaryFilePath(fileName);
      if (!target || !fs.existsSync(target)) {
        res.status(404).json({ error: 'ملف القاموس غير موجود.' });
        return;
      }
      const isJson = fileName.endsWith('.json');
      res.setHeader(
        'Content-Type',
        isJson ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(fs.readFileSync(target));
    } catch (error) {
      console.error('Error in GET /api/dictionary/saved/:fileName/download:', error);
      res.status(500).json({ error: 'تعذر تنزيل ملف القاموس.' });
    }
  });

  app.delete('/api/dictionary/saved/:fileName', (req, res) => {
    try {
      const deleted = deleteSavedDictionaryFile(String(req.params.fileName || ''));
      if (!deleted) {
        res.status(404).json({ error: 'ملف القاموس غير موجود.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Error in DELETE /api/dictionary/saved/:fileName:', error);
      res.status(500).json({ error: 'تعذر حذف ملف القاموس.' });
    }
  });

  app.get('/api/dictionary/download', (req, res) => {
    const format: 'csv' | 'json' =
      String(req.query.format || 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
    const specialty = normalizeSpecialty(req.query.specialty);
    const entries =
      specialty !== 'general' ? getSpecialtyEntries(specialty) : getBuiltInDictionaryEntries();

    // Always persist a copy into the app path (`data/dictionaries/`) on download
    let savedFileName = `arabic-english-dictionary.${format}`;
    let content = '';
    try {
      const saved = saveDictionaryFileToAppPath({ entries, format, specialty });
      savedFileName = saved.record.fileName;
      content = saved.content;
    } catch {
      content =
        format === 'json'
          ? JSON.stringify(entries, null, 2)
          : buildDictionaryCsvString(entries);
    }

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${savedFileName}"`);
      res.send(content);
      return;
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${savedFileName}"`);
    res.send(content);
  });

  async function resolveWordOrPhraseLocalThenAi(params: {
    text: string;
    direction?: 'auto' | 'en-ar' | 'ar-en';
    specialty?: string;
    aiTimeoutMs?: number;
  }) {
    const cleanText = params.text.trim().slice(0, 800);
    const direction =
      params.direction === 'en-ar' || params.direction === 'ar-en' ? params.direction : 'auto';
    const specialty = normalizeSpecialty(params.specialty);
    const specialtyMeta = getSpecialtyMeta(specialty);
    const aiTimeoutMs = Math.max(3000, Math.min(15000, params.aiTimeoutMs ?? 8500));

    // 1. Check curated specialty entries first when a professional domain is selected
    if (specialty !== 'general') {
      const specialtyHit = getSpecialtyEntries(specialty).find(
        (e) =>
          e.word.toLowerCase() === cleanText.toLowerCase() ||
          e.arabicMeaning.includes(cleanText)
      );
      if (specialtyHit) {
        const hasArabicInput = /[\u0600-\u06FF]/.test(cleanText);
        const srcLang: 'ar' | 'en' =
          direction === 'ar-en' || (direction === 'auto' && hasArabicInput) ? 'ar' : 'en';
        const tgtLang: 'ar' | 'en' = srcLang === 'ar' ? 'en' : 'ar';
        return {
          sourceText: cleanText,
          translatedText: srcLang === 'en' ? specialtyHit.arabicMeaning : specialtyHit.word,
          sourceLang: srcLang,
          targetLang: tgtLang,
          matchedEntry: specialtyHit,
          relatedMatches: [],
          suggestedCard: specialtyHit,
          translationMode: `specialty-${specialty}`,
          lookupSource: 'local' as const,
        };
      }
    }

    // 2. Fast local dictionary lookup first (0ms, no external calls)
    const localExact = lookupBuiltInLocalExact({ text: cleanText, direction });
    if (localExact && specialty === 'general') {
      return {
        ...localExact,
        lookupSource: 'local' as const,
      };
    }

    const relatedLocalMatches =
      localExact?.relatedMatches ??
      searchBuiltInDictionary({
        query: cleanText,
        excludeExampleOnly: true,
      }).slice(0, 6);

    // 3. Not found in local dictionary (or custom specialty): automatically switch to AI
    if (hasAnyTextAiConfigured()) {
      try {
        const hasArabic = /[\u0600-\u06FF]/.test(cleanText);
        const srcLang: 'ar' | 'en' =
          direction === 'ar-en' || (direction === 'auto' && hasArabic) ? 'ar' : 'en';
        const tgtLang: 'ar' | 'en' = srcLang === 'ar' ? 'en' : 'ar';
        const domainPrompt =
          specialty !== 'general'
            ? `Tailor the translation nuance, "exampleEn", "exampleAr", and "usageContext" (synonym, collocation, collocationAr, dailySituationAr) specifically to the professional field of ${specialtyMeta.englishDomain} (${specialtyMeta.label}).`
            : `Provide the most accurate everyday Arabic/English dictionary meaning, standard IPA phonetic transcription, part of speech, difficulty level, and one clear practical example sentence.`;

        const { data: parsed } = await generateJsonWithRouter<{
          translatedText?: string;
          keyWordEn?: string;
          keyMeaningAr?: string;
          phonetic?: string;
          partOfSpeech?: string;
          exampleEn?: string;
          exampleAr?: string;
          level?: string;
          synonym?: string;
          collocation?: string;
          collocationAr?: string;
          dailySituationAr?: string;
        }>({
          prompt: `You are an expert bilingual English-Arabic dictionary and translator.
Translate this ${srcLang === 'ar' ? 'Arabic' : 'English'} word or phrase naturally into ${tgtLang === 'en' ? 'English' : 'Arabic'} for a learner, and return ONE valid JSON object.
- "translatedText": concise primary translation (for a single English word, give 1-2 clear Arabic equivalents separated by " / ").
- "keyWordEn": the English word or phrase in clean base/canonical form.
- "keyMeaningAr": clear concise Arabic meaning.
- "phonetic": standard IPA transcription in slashes (e.g. "/rɪˈzɪl.jənt/").
- "partOfSpeech": one of "noun", "verb", "adjective", "adverb", "phrase", "other".
- "level": one of "beginner", "intermediate", "advanced".
${domainPrompt}

Input:
"""
${cleanText}
"""`,
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              translatedText: { type: Type.STRING },
              keyWordEn: { type: Type.STRING },
              keyMeaningAr: { type: Type.STRING },
              phonetic: { type: Type.STRING },
              partOfSpeech: { type: Type.STRING },
              exampleEn: { type: Type.STRING },
              exampleAr: { type: Type.STRING },
              level: { type: Type.STRING },
              synonym: { type: Type.STRING },
              collocation: { type: Type.STRING },
              collocationAr: { type: Type.STRING },
              dailySituationAr: { type: Type.STRING },
            },
            required: ['translatedText'],
          },
          timeoutMs: aiTimeoutMs,
          label: 'translate',
        });

        if (parsed.translatedText && parsed.translatedText.trim()) {
          const wordEn = (
            parsed.keyWordEn || (tgtLang === 'en' ? parsed.translatedText : cleanText)
          )
            .replace(/[\r\n]+/g, ' ')
            .trim();
          const meaningAr = (
            parsed.keyMeaningAr || (tgtLang === 'ar' ? parsed.translatedText : cleanText)
          )
            .replace(/[\r\n]+/g, ' ')
            .trim();
          const baseIpa = (parsed.phonetic || '').trim() || `/${wordEn.toLowerCase()}/`;
          const dialect = wordEn ? buildDualDialectInfo(wordEn, baseIpa) : undefined;
          const posLower = String(parsed.partOfSpeech || '').toLowerCase();
          const partOfSpeech = ['noun', 'verb', 'adjective', 'adverb', 'phrase', 'other'].includes(
            posLower
          )
            ? (posLower as 'noun' | 'verb' | 'adjective' | 'adverb' | 'phrase' | 'other')
            : wordEn.includes(' ')
              ? 'phrase'
              : 'other';
          const lvlLower = String(parsed.level || '').toLowerCase();
          const level = ['beginner', 'intermediate', 'advanced'].includes(lvlLower)
            ? (lvlLower as 'beginner' | 'intermediate' | 'advanced')
            : 'intermediate';

          return {
            sourceText: cleanText,
            translatedText: parsed.translatedText.trim(),
            sourceLang: srcLang,
            targetLang: tgtLang,
            relatedMatches: relatedLocalMatches,
            suggestedCard: wordEn
              ? {
                  word: wordEn,
                  arabicMeaning: meaningAr,
                  partOfSpeech,
                  phonetic: dialect?.phoneticUs || baseIpa,
                  phoneticUs: dialect?.phoneticUs,
                  phoneticUk: dialect?.phoneticUk,
                  spellingUk: dialect?.spellingUk,
                  exampleEn:
                    (parsed.exampleEn || '').trim() ||
                    `Practice using "${wordEn}" in an everyday sentence.`,
                  exampleAr:
                    (parsed.exampleAr || '').trim() ||
                    `مثال عملي لتوضيح استخدام (${meaningAr}).`,
                  level,
                  ...(parsed.synonym || parsed.collocation || parsed.dailySituationAr
                    ? {
                        usageContext: {
                          synonym: (parsed.synonym || wordEn).trim(),
                          collocation: (parsed.collocation || wordEn).trim(),
                          collocationAr: (parsed.collocationAr || meaningAr).trim(),
                          dailySituationAr: (
                            parsed.dailySituationAr || specialtyMeta.descriptionAr
                          ).trim(),
                        },
                      }
                    : {}),
                }
              : undefined,
            translationMode: specialty !== 'general' ? `gemini-${specialty}` : 'ai-dictionary',
            lookupSource: 'ai' as const,
            isNotFound: false,
          };
        }
      } catch {
        // Fall back seamlessly to freeResult below
      }
    }

    // 4. Fallback if AI unavailable or failed: free translator / offline stitch
    const freeResult = await translateBilingualFree({ text: cleanText, direction });
    if (specialty !== 'general' && freeResult.suggestedCard) {
      const adapted = adaptCardContextForSpecialty(
        freeResult.suggestedCard.word,
        freeResult.suggestedCard.arabicMeaning,
        specialty
      );
      return {
        ...freeResult,
        suggestedCard: {
          ...freeResult.suggestedCard,
          exampleEn: adapted.exampleEn,
          exampleAr: adapted.exampleAr,
          usageContext: adapted.usageContext,
        },
        lookupSource: 'fallback' as const,
      };
    }

    return {
      ...freeResult,
      lookupSource: freeResult.matchedEntry ? ('local' as const) : ('fallback' as const),
    };
  }

  app.post('/api/translate', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        text?: string;
        direction?: 'auto' | 'en-ar' | 'ar-en';
        specialty?: string;
      };

      const cleanText = typeof body.text === 'string' ? body.text.trim().slice(0, 800) : '';
      if (!cleanText) {
        res.status(400).json({ error: 'يرجى كتابة كلمة أو جملة للترجمة.' });
        return;
      }

      const result = await resolveWordOrPhraseLocalThenAi({
        text: cleanText,
        direction: body.direction,
        specialty: body.specialty,
      });

      res.json(result);
    } catch (error) {
      console.error('Error in POST /api/translate:', error);
      res.status(500).json({ error: 'تعذر إتمام الترجمة حالياً. حاول مجدداً.' });
    }
  });

  interface RawHandwritingStroke {
    points?: Array<{ x?: number; y?: number; t?: number }>;
  }

  function cleanHandwritingText(raw: string): string {
    return String(raw ?? '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
  }

  async function queryInkHandwritingEngine(
    itc: 'en-t-i0-handwrit' | 'ar-t-i0-handwrit',
    ink: number[][][],
    canvasWidth: number,
    canvasHeight: number
  ): Promise<string[]> {
    const response = await fetch(
      `https://inputtools.google.com/request?itc=${encodeURIComponent(itc)}&app=demopage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          options: 'enable_pre_space',
          requests: [
            {
              writing_guide: {
                writing_area_width: canvasWidth,
                writing_area_height: canvasHeight,
              },
              ink,
              pre_context: '',
            },
          ],
        }),
        signal: AbortSignal.timeout(4500),
      }
    );

    if (!response.ok) {
      throw new Error(`Handwriting ink HTTP ${response.status}`);
    }

    const payload = (await response.json()) as unknown;
    if (!Array.isArray(payload) || payload[0] !== 'SUCCESS' || !Array.isArray(payload[1])) {
      return [];
    }
    const firstBlock = payload[1][0];
    const candidatesRaw = Array.isArray(firstBlock) ? firstBlock[1] : undefined;
    if (!Array.isArray(candidatesRaw)) return [];

    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const item of candidatesRaw) {
      const candidate = cleanHandwritingText(String(item ?? ''));
      if (!candidate) continue;
      const key = candidate.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push(candidate);
      if (cleaned.length >= 8) break;
    }
    return cleaned;
  }

  function pickPreferredInkCandidate(candidates: string[], lang: 'en' | 'ar'): string {
    if (candidates.length === 0) return '';
    const scriptMatch =
      lang === 'ar'
        ? candidates.find((c) => /[\u0600-\u06FF]/.test(c))
        : candidates.find((c) => /[a-zA-Z0-9]/.test(c));
    return scriptMatch || candidates[0];
  }

  async function recognizeHandwritingFromStrokes(params: {
    strokes: RawHandwritingStroke[];
    canvasWidth: number;
    canvasHeight: number;
    languageHint: 'auto' | 'en' | 'ar';
  }): Promise<{
    recognizedText: string;
    detectedLanguage: 'en' | 'ar' | 'unknown';
    alternatives: string[];
  } | null> {
    const ink: number[][][] = [];
    let firstPointX: number | null = null;
    let lastPointX: number | null = null;
    let runningTime = 0;

    for (const stroke of params.strokes.slice(0, 80)) {
      const pts = Array.isArray(stroke?.points) ? stroke.points : [];
      const xs: number[] = [];
      const ys: number[] = [];
      const ts: number[] = [];

      for (const p of pts.slice(0, 600)) {
        const x = Number(p?.x);
        const y = Number(p?.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const clampedX = Math.max(0, Math.min(4000, Math.round(x * 10) / 10));
        const clampedY = Math.max(0, Math.min(4000, Math.round(y * 10) / 10));
        const rawT = Number(p?.t);
        const t =
          Number.isFinite(rawT) && rawT >= runningTime ? Math.round(rawT) : runningTime + 12;
        runningTime = t;

        if (firstPointX === null) firstPointX = clampedX;
        lastPointX = clampedX;

        xs.push(clampedX);
        ys.push(clampedY);
        ts.push(t);
      }

      if (xs.length > 0) {
        ink.push([xs, ys, ts]);
        runningTime += 40;
      }
    }

    if (ink.length === 0) return null;

    const width = Math.max(120, Math.min(4000, Math.round(params.canvasWidth || 480)));
    const height = Math.max(80, Math.min(4000, Math.round(params.canvasHeight || 220)));

    if (params.languageHint === 'en' || params.languageHint === 'ar') {
      const itc =
        params.languageHint === 'ar' ? 'ar-t-i0-handwrit' : 'en-t-i0-handwrit';
      const candidates = await queryInkHandwritingEngine(itc, ink, width, height);
      const primary = pickPreferredInkCandidate(candidates, params.languageHint);
      if (!primary) return null;
      return {
        recognizedText: primary,
        detectedLanguage: params.languageHint,
        alternatives: candidates.filter((c) => c.toLowerCase() !== primary.toLowerCase()).slice(0, 4),
      };
    }

    // Auto language hint: run English and Arabic stroke engines in parallel (~250ms)
    const [enRes, arRes] = await Promise.allSettled([
      queryInkHandwritingEngine('en-t-i0-handwrit', ink, width, height),
      queryInkHandwritingEngine('ar-t-i0-handwrit', ink, width, height),
    ]);

    const enCandidates = enRes.status === 'fulfilled' ? enRes.value : [];
    const arCandidates = arRes.status === 'fulfilled' ? arRes.value : [];
    const enPrimary = pickPreferredInkCandidate(enCandidates, 'en');
    const arPrimary = pickPreferredInkCandidate(arCandidates, 'ar');

    if (!enPrimary && !arPrimary) return null;

    // Right-to-left horizontal progression suggests Arabic handwriting when both return candidates
    const isStrongRtl =
      firstPointX !== null && lastPointX !== null && firstPointX - lastPointX > 28;
    const chooseArabic =
      Boolean(arPrimary) &&
      (!enPrimary || (isStrongRtl && /[\u0600-\u06FF]/.test(arPrimary)));

    if (chooseArabic && arPrimary) {
      const combinedAlts = [
        ...arCandidates.filter((c) => c.toLowerCase() !== arPrimary.toLowerCase()),
        ...(enPrimary ? [enPrimary] : []),
      ];
      return {
        recognizedText: arPrimary,
        detectedLanguage: 'ar',
        alternatives: combinedAlts.slice(0, 4),
      };
    }

    const chosen = enPrimary || arPrimary;
    const altPool = [
      ...enCandidates.filter((c) => c.toLowerCase() !== chosen.toLowerCase()),
      ...(arPrimary && arPrimary.toLowerCase() !== chosen.toLowerCase() ? [arPrimary] : []),
    ];
    return {
      recognizedText: chosen,
      detectedLanguage: /[\u0600-\u06FF]/.test(chosen) ? 'ar' : 'en',
      alternatives: altPool.slice(0, 4),
    };
  }

  // Handwriting OCR + Instant Dictionary Search
  app.post('/api/handwriting/recognize', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        imageDataUrl?: string;
        languageHint?: 'auto' | 'en' | 'ar';
        strokes?: RawHandwritingStroke[];
        canvasWidth?: number;
        canvasHeight?: number;
      };

      const rawDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
      const match = rawDataUrl
        ? rawDataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/)
        : null;
      const hasValidStrokes =
        Array.isArray(body.strokes) &&
        body.strokes.some((s) => Array.isArray(s?.points) && s.points.length > 0);

      if (!match && !hasValidStrokes) {
        res.status(400).json({ error: 'صورة أو مسارات الكتابة اليدوية غير صالحة.' });
        return;
      }

      if (match && match[2].length > 5_500_000) {
        res.status(400).json({ error: 'حجم صورة الكتابة اليدوية كبير جداً.' });
        return;
      }

      const languageHint =
        body.languageHint === 'en' || body.languageHint === 'ar' ? body.languageHint : 'auto';

      const inkPromise: Promise<{
        recognizedText: string;
        detectedLanguage: 'en' | 'ar' | 'unknown';
        alternatives: string[];
      } | null> = hasValidStrokes
        ? recognizeHandwritingFromStrokes({
            strokes: body.strokes ?? [],
            canvasWidth: Number(body.canvasWidth) || 480,
            canvasHeight: Number(body.canvasHeight) || 220,
            languageHint,
          })
        : Promise.resolve(null);

      let geminiError: unknown = null;
      const safeGeminiPromise: Promise<{
        recognizedText: string;
        detectedLanguage: 'en' | 'ar' | 'unknown';
        alternatives: string[];
      } | null> =
        match && hasConfiguredGeminiKey()
          ? (async () => {
              const mimeType = match[1];
              const base64Data = match[2];
              const hintInstruction =
                languageHint === 'en'
                  ? 'The user is handwriting an English word or short English phrase.'
                  : languageHint === 'ar'
                    ? 'The user is handwriting an Arabic word or short Arabic phrase.'
                    : 'The user is handwriting either an English word/phrase or an Arabic word/phrase.';

              const { text: rawJson } = await generateMultimodalWithRouter({
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        inlineData: {
                          mimeType,
                          data: base64Data,
                        },
                      },
                      {
                        text: `You are an expert handwriting recognition (OCR) engine for language learners.
${hintInstruction}
Read the handwritten word or short phrase in the image accurately.

Rules:
1. Return the most likely recognized word or short phrase in "recognizedText" (clean spelling, no extra punctuation, no explanations). If the canvas is blank or completely illegible, return "".
2. Set "detectedLanguage" to "en", "ar", or "unknown".
3. In "alternatives", provide up to 3 plausible alternative word readings (same language, distinct from recognizedText) only if the handwriting could plausibly look like those words; otherwise return [].`,
                      },
                    ],
                  },
                ],
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    recognizedText: { type: Type.STRING },
                    detectedLanguage: { type: Type.STRING },
                    alternatives: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['recognizedText', 'detectedLanguage', 'alternatives'],
                },
                jsonMode: true,
                timeoutMs: hasValidStrokes ? 5000 : 12000,
                label: 'handwriting-recognize',
              });

              const parsed = parseJsonSafe<{
                recognizedText?: string;
                detectedLanguage?: string;
                alternatives?: string[];
              }>(rawJson);

              const text = cleanHandwritingText(parsed.recognizedText ?? '');
              if (!text) return null;

              const lang: 'en' | 'ar' | 'unknown' =
                parsed.detectedLanguage === 'en' || parsed.detectedLanguage === 'ar'
                  ? parsed.detectedLanguage
                  : /[\u0600-\u06FF]/.test(text)
                    ? 'ar'
                    : /[a-zA-Z]/.test(text)
                      ? 'en'
                      : 'unknown';

              const alts = (parsed.alternatives ?? [])
                .map((a) => cleanHandwritingText(a))
                .filter(Boolean);

              return {
                recognizedText: text,
                detectedLanguage: lang,
                alternatives: alts,
              };
            })().catch((err) => {
              geminiError = err;
              return null;
            })
          : Promise.resolve(null);

      let raceTimer: ReturnType<typeof setTimeout> | undefined;
      const settledGemini = hasValidStrokes
        ? Promise.race([
            safeGeminiPromise,
            new Promise<null>((resolve) => {
              raceTimer = setTimeout(() => resolve(null), 5500);
            }),
          ]).finally(() => {
            if (raceTimer !== undefined) clearTimeout(raceTimer);
          })
        : safeGeminiPromise;

      const [inkSettled, geminiSettled] = await Promise.allSettled([inkPromise, settledGemini]);

      const inkResult = inkSettled.status === 'fulfilled' ? inkSettled.value : null;
      const geminiResult = geminiSettled.status === 'fulfilled' ? geminiSettled.value : null;

      let primaryResult = geminiResult || inkResult;
      // Prefer multi-character Ink result if Gemini returned only punctuation/noise
      if (
        geminiResult &&
        inkResult &&
        !/[a-zA-Z\u0600-\u06FF]/.test(geminiResult.recognizedText) &&
        /[a-zA-Z\u0600-\u06FF]/.test(inkResult.recognizedText)
      ) {
        primaryResult = inkResult;
      }

      if (!primaryResult || !primaryResult.recognizedText) {
        const inkErr = inkSettled.status === 'rejected' ? inkSettled.reason : null;
        const upstreamErr = geminiError || inkErr;

        if (upstreamErr) {
          const classified = classifyGeminiHttpError(upstreamErr);
          if (classified.isRateLimit) {
            res.status(429).json({
              error: 'تم بلوغ الحد المؤقت للذكاء الاصطناعي. انتظر لحظات ثم أعد المحاولة.',
            });
            return;
          }
          if (classified.isKeyError || classified.isTransient) {
            res.status(503).json({
              error:
                'خدمة التعرف على خط اليد مزدحمة مؤقتاً. أعد المحاولة بعد ثوانٍ أو اكتب الكلمة في خانة البحث.',
            });
            return;
          }
          throw upstreamErr;
        }

        res.status(422).json({
          error: 'لم يتم التعرف على كلمة واضحة. حاول كتابة الحروف بشكل أكبر وأوضح ثم أعد المحاولة.',
        });
        return;
      }

      const recognizedText = primaryResult.recognizedText;
      const detectedLanguage = primaryResult.detectedLanguage;

      // Merge unique alternatives from both Gemini Vision & Vector Ink
      const seenAlt = new Set<string>([recognizedText.toLowerCase()]);
      const alternatives: string[] = [];
      const mergedAltPool = [
        ...(primaryResult.alternatives ?? []),
        ...(primaryResult === geminiResult && inkResult
          ? [inkResult.recognizedText, ...(inkResult.alternatives ?? [])]
          : []),
      ];
      for (const alt of mergedAltPool) {
        const cleanAlt = cleanHandwritingText(alt);
        if (!cleanAlt) continue;
        const key = cleanAlt.toLowerCase();
        if (seenAlt.has(key)) continue;
        seenAlt.add(key);
        alternatives.push(cleanAlt);
        if (alternatives.length >= 4) break;
      }

      const lookupResult = await resolveWordOrPhraseLocalThenAi({
        text: recognizedText,
        direction: 'auto',
        specialty: 'general',
        aiTimeoutMs: 5500,
      });

      res.json({
        recognizedText,
        detectedLanguage,
        alternatives,
        lookupResult,
      });
    } catch (error) {
      const classified = classifyGeminiHttpError(error);
      if (classified.isKeyError) {
        res.status(503).json({
          error: 'الخدمة الذكية مشغولة مؤقتاً. يمكنك كتابة الكلمة مباشرة في خانة البحث أو المحاولة لاحقاً.',
        });
        return;
      }
      if (classified.isRateLimit) {
        res.status(429).json({
          error: 'تم بلوغ الحد المؤقت للذكاء الاصطناعي. انتظر لحظات ثم أعد المحاولة.',
        });
        return;
      }
      if (classified.isTransient) {
        res.status(503).json({
          error: 'خدمة قراءة الكتابة اليدوية مزدحمة مؤقتاً. أعد المحاولة بعد لحظات.',
        });
        return;
      }
      console.error('Error in POST /api/handwriting/recognize:', error);
      res.status(500).json({
        error: 'تعذر قراءة الكتابة اليدوية حالياً. تأكد من الاتصال وحاول مجدداً.',
      });
    }
  });

  // Public aggregate application stats (subscribers count only, zero PII)
  app.get('/api/stats', (_req, res) => {
    res.json({ subscribersCount: getSubscribersCount() });
  });

  // Community Rooms (Real-time user-to-user chat & voice rooms)
  app.get('/api/community/rooms', (_req, res) => {
    res.json({ rooms: listPublicCommunityRooms() });
  });

  app.get('/api/community/rooms/:roomId', (req, res) => {
    const room = getCommunityRoomSummary(req.params.roomId || '');
    if (!room) {
      res.status(404).json({ error: 'لم يتم العثور على الغرفة.' });
      return;
    }
    res.json({ room });
  });

  app.post('/api/community/rooms', (req, res) => {
    try {
      const auth = getAuthenticatedSession(req);
      if (auth?.viaCookie && !verifySameOriginOrHeader(req)) {
        res.status(403).json({ error: 'طلب غير مصرح به.' });
        return;
      }
      const authUser = auth ? findUserById(auth.session.uid) : null;
      const body = (req.body || {}) as {
        title?: string;
        isPrivate?: boolean;
        guestName?: string;
      };

      const creatorLabel = authUser
        ? authUser.username
        : typeof body.guestName === 'string' && body.guestName.trim()
          ? body.guestName.trim().slice(0, 24)
          : 'مستخدم';

      const result = createCommunityRoom({
        title: String(body.title ?? ''),
        isPrivate: Boolean(body.isPrivate),
        createdBy: creatorLabel,
      });

      if (!result.ok) {
        const fail = result as { ok: false; error: string };
        res.status(400).json({ error: fail.error });
        return;
      }

      res.status(201).json({ room: result.room });
    } catch (error) {
      console.error('Error in POST /api/community/rooms:', error);
      res.status(500).json({ error: 'تعذر إنشاء غرفة التواصل حالياً.' });
    }
  });

  const httpServer = http.createServer(app);
  const distPath = path.resolve(__dirname, 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  let useViteDevMiddleware = process.env.NODE_ENV !== 'production';

  if (useViteDevMiddleware) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          ws: { server: httpServer },
        },
        appType: 'spa',
      });

      app.use((req, res, next) => {
        const reqPath = req.path || '';
        const acceptHeader = String(req.headers.accept || '');
        const isSwOrManifest =
          reqPath === '/sw.js' ||
          reqPath === '/dev-sw.js' ||
          reqPath === '/sw-push.js' ||
          reqPath === '/manifest.webmanifest' ||
          reqPath.startsWith('/workbox-');
        const isHtmlNavigation =
          req.method === 'GET' &&
          !reqPath.startsWith('/api/') &&
          (reqPath === '/' || reqPath === '/index.html' || acceptHeader.includes('text/html'));
        const isDevSourceModule =
          req.method === 'GET' &&
          (reqPath.startsWith('/src/') || reqPath.startsWith('/@'));

        if (isSwOrManifest || isHtmlNavigation) {
          const origSetHeader = res.setHeader.bind(res);
          res.setHeader = ((name: string, value: number | string | ReadonlyArray<string>) => {
            if (name.toLowerCase() === 'cache-control') {
              return origSetHeader(
                'Cache-Control',
                'no-store, no-cache, must-revalidate, proxy-revalidate'
              );
            }
            return origSetHeader(name, value);
          }) as typeof res.setHeader;
          origSetHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          origSetHeader('Pragma', 'no-cache');
          origSetHeader('Expires', '0');
        } else if (isDevSourceModule) {
          const origSetHeader = res.setHeader.bind(res);
          res.setHeader = ((name: string, value: number | string | ReadonlyArray<string>) => {
            if (name.toLowerCase() === 'cache-control') {
              return origSetHeader('Cache-Control', 'no-cache, must-revalidate');
            }
            return origSetHeader(name, value);
          }) as typeof res.setHeader;
          origSetHeader('Cache-Control', 'no-cache, must-revalidate');
        }
        next();
      });

      // In dev mode, if an older production PWA still polls /sw.js, serve a self-clearing
      // transition worker that purges stale app-shell caches, notifies clients, and unregisters itself.
      app.get('/sw.js', (_req, res) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('CDN-Cache-Control', 'no-store');
        res.setHeader('Surrogate-Control', 'no-store');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.status(200).type('application/javascript').send(`
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => /workbox|precache|vite|html|runtime|sw|english-card/i.test(n)).map((n) => caches.delete(n)));
    } catch {}
    try { await self.registration.unregister(); } catch {}
    try {
      const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientsList) {
        client.postMessage({ type: 'APP_SW_ACTIVATED' });
      }
    } catch {}
  })());
});
`);
      });

      // Serve HTML navigations with injected version meta tag & strict no-store headers
      app.get('*', async (req, res, next) => {
        const reqPath = req.path || '';
        const acceptHeader = String(req.headers.accept || '');
        const isHtmlNav =
          !reqPath.startsWith('/api/') &&
          !reqPath.startsWith('/ws') &&
          !reqPath.startsWith('/src/') &&
          !reqPath.startsWith('/@') &&
          !reqPath.startsWith('/node_modules/') &&
          (reqPath === '/' ||
            reqPath === '/index.html' ||
            (!path.extname(reqPath) && acceptHeader.includes('text/html')));

        if (!isHtmlNav) {
          next();
          return;
        }

        try {
          const indexFile = path.resolve(__dirname, 'index.html');
          let template = fs.readFileSync(indexFile, 'utf-8');
          template = await vite.transformIndexHtml(req.originalUrl, template);
          const version = computeAppBuildVersion();
          template = injectAppVersionMeta(template, version);
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
          res.setHeader('X-App-Version', version);
          res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(template);
        } catch (err) {
          vite.ssrFixStacktrace(err as Error);
          next(err);
        }
      });

      app.use(vite.middlewares);
    } catch (viteErr) {
      if (fs.existsSync(distIndexPath)) {
        console.warn('Vite dev middleware unavailable; falling back to static dist/:', viteErr);
        useViteDevMiddleware = false;
      } else {
        throw viteErr;
      }
    }
  }

  if (!useViteDevMiddleware) {
    app.use(
      express.static(distPath, {
        index: false,
        maxAge: '365d',
        immutable: true,
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('sw-push.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      if (!fs.existsSync(distIndexPath)) {
        res.status(503).send('Application build not found.');
        return;
      }
      try {
        const version = computeAppBuildVersion();
        const rawHtml = fs.readFileSync(distIndexPath, 'utf-8');
        const html = injectAppVersionMeta(rawHtml, version);
        res.setHeader('X-App-Version', version);
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } catch {
        res.sendFile(distIndexPath);
      }
    });
  }

  setupCommunityWebSocket({
    httpServer,
    sessionCookieName: SESSION_COOKIE_NAME,
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
