import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const ACCOUNTS_FILE = path.resolve(DATA_DIR, 'accounts.json');
const EMAIL_STORAGE_DIR = path.resolve(DATA_DIR, 'emails');

const SESSION_SECRET_FILE = path.resolve(DATA_DIR, '.session-secret');
const RESET_CODES_FILE = path.resolve(DATA_DIR, 'password-resets.json');
const CLOUD_LEADERBOARD_FILE = path.resolve(DATA_DIR, 'cloud-leaderboard.json');

// Path confinement checks
if (!ACCOUNTS_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid accounts storage path configuration.');
}
if (!EMAIL_STORAGE_DIR.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid per-email storage path configuration.');
}
if (!SESSION_SECRET_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid session secret path configuration.');
}
if (!RESET_CODES_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid reset codes path configuration.');
}
if (!CLOUD_LEADERBOARD_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid cloud leaderboard storage path configuration.');
}

// Persist server-generated signing secret in data/.session-secret so app updates & restarts
// never log out active user sessions when SESSION_SECRET env var is unset.
function resolveSessionSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return envSecret;
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const existing = fs.readFileSync(SESSION_SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) {
        return existing;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolveSessionSecret();

export interface SavedSourceFileRecord {
  id: string;
  title: string;
  mode: 'text' | 'image' | 'file';
  fileSizeBytes?: number;
  sourceSummary: string;
  preservedLayoutText?: string;
  wordsCount: number;
  createdAt: number;
}

export interface StoredUserAccount {
  id: string;
  email?: string;
  emailLower?: string;
  username: string;
  usernameLower: string;
  avatarDataUrl?: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: number;
  data: {
    words: unknown[];
    savedFiles: SavedSourceFileRecord[];
    savedPodcasts?: unknown[];
    savedCustomPodcasts?: unknown[];
    savedStories?: unknown[];
    selectedVoice: string;
    dailyProgress: {
      completedDates: string[];
      streak: number;
      totalCompleted: number;
    };
    updatedAtMs?: number;
  };
}

export interface StudyLevelSummary {
  wordsCount: number;
  masteredCount: number;
  totalReviews: number;
  streak: number;
  totalCompletedChallenges: number;
  xp: number;
  levelNumber: number;
  levelTitleAr: string;
  progressPercent: number;
  nextLevelXp: number;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  emailHash?: string;
  username: string;
  avatarDataUrl?: string;
  xp: number;
  levelNumber: number;
  levelTitleAr: string;
  wordsCount: number;
  masteredCount: number;
  totalReviews: number;
  streak: number;
  lastSyncAtMs?: number;
}

export function computeEmailHash(email?: string): string | undefined {
  if (typeof email !== 'string') return undefined;
  const clean = email.trim().toLowerCase();
  if (!clean || !clean.includes('@')) return undefined;
  return crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16);
}

const SAFE_AVATAR_DATA_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_AVATAR_PRESET_RE = /^preset:(?:blue|emerald|indigo|amber|rose|teal)$/;

export function sanitizeAvatarDataUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (SAFE_AVATAR_PRESET_RE.test(trimmed)) return trimmed;
  if (trimmed.length <= 480_000 && SAFE_AVATAR_DATA_RE.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

export function getLevelTitleAr(levelNumber: number): string {
  if (levelNumber >= 20) return 'أسطورة اللغة';
  if (levelNumber >= 14) return 'خبير المفردات';
  if (levelNumber >= 9) return 'متحدث متقدم';
  if (levelNumber >= 5) return 'متعلم متمرس';
  if (levelNumber >= 3) return 'مثابر نشيط';
  return 'مبتدئ طموح';
}

export function computeUserStudyStats(data: StoredUserAccount['data']): StudyLevelSummary {
  const wordsArr = Array.isArray(data.words) ? data.words : [];
  const wordsCount = wordsArr.length;
  let masteredCount = 0;
  let totalReviews = 0;

  for (const item of wordsArr) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (obj.status === 'mastered') masteredCount += 1;
    const reviews = typeof obj.reviewCount === 'number' && Number.isFinite(obj.reviewCount) ? obj.reviewCount : 0;
    totalReviews += Math.max(0, Math.round(reviews));
  }

  const streak = Math.max(0, Number(data.dailyProgress?.streak) || 0);
  const totalCompletedChallenges = Math.max(0, Number(data.dailyProgress?.totalCompleted) || 0);

  const xp =
    wordsCount * 10 +
    masteredCount * 25 +
    totalReviews * 5 +
    streak * 30 +
    totalCompletedChallenges * 40;

  const xpPerLevel = 120;
  const levelNumber = Math.max(1, Math.floor(xp / xpPerLevel) + 1);
  const currentFloor = (levelNumber - 1) * xpPerLevel;
  const nextLevelXp = levelNumber * xpPerLevel;
  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round(((xp - currentFloor) / xpPerLevel) * 100))
  );

  return {
    wordsCount,
    masteredCount,
    totalReviews,
    streak,
    totalCompletedChallenges,
    xp,
    levelNumber,
    levelTitleAr: getLevelTitleAr(levelNumber),
    progressPercent,
    nextLevelXp,
  };
}

interface AccountsStore {
  users: StoredUserAccount[];
}

function ensureStoreFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(EMAIL_STORAGE_DIR)) {
    fs.mkdirSync(EMAIL_STORAGE_DIR, { recursive: true });
  }
  if (!fs.existsSync(ACCOUNTS_FILE)) {
    const initial: AccountsStore = { users: [] };
    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(initial, null, 2), 'utf-8');
  }
}

function sanitizeFileText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

function normalizeSavedFiles(raw: unknown): SavedSourceFileRecord[] {
  if (!Array.isArray(raw)) return [];
  const validModes = new Set(['text', 'image', 'file']);
  const result: SavedSourceFileRecord[] = [];
  for (const item of raw.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = sanitizeFileText(obj.title, 180);
    if (!title) continue;
    const modeRaw = typeof obj.mode === 'string' ? obj.mode : 'file';
    const mode = (validModes.has(modeRaw) ? modeRaw : 'file') as 'text' | 'image' | 'file';
    const id = sanitizeFileText(obj.id, 80) || `file-${crypto.randomUUID().slice(0, 8)}`;
    const sourceSummary = sanitizeFileText(obj.sourceSummary, 400);
    const preservedLayoutText = sanitizeFileText(obj.preservedLayoutText, 15000);
    const fileSizeBytes =
      typeof obj.fileSizeBytes === 'number' && Number.isFinite(obj.fileSizeBytes) && obj.fileSizeBytes >= 0
        ? Math.round(obj.fileSizeBytes)
        : undefined;
    const wordsCount =
      typeof obj.wordsCount === 'number' && Number.isFinite(obj.wordsCount) && obj.wordsCount >= 0
        ? Math.round(obj.wordsCount)
        : 0;
    const createdAt =
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now();
    result.push({
      id,
      title,
      mode,
      ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
      sourceSummary,
      ...(preservedLayoutText ? { preservedLayoutText } : {}),
      wordsCount,
      createdAt,
    });
  }
  return result;
}

function normalizeSavedPodcasts(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const result: unknown[] = [];
  for (const item of raw.slice(0, 25)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.titleEn !== 'string' || !Array.isArray(obj.paragraphs) || obj.paragraphs.length === 0) {
      continue;
    }
    result.push(item);
  }
  return result;
}

function normalizeSavedCustomPodcasts(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const result: unknown[] = [];
  for (const item of raw.slice(0, 25)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.titleEn !== 'string' || !Array.isArray(obj.paragraphs) || obj.paragraphs.length === 0) {
      continue;
    }
    result.push(item);
  }
  return result;
}

function normalizeSavedStories(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const result: unknown[] = [];
  for (const item of raw.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.id !== 'string' ||
      typeof obj.titleEn !== 'string' ||
      !Array.isArray(obj.paragraphs) ||
      obj.paragraphs.length === 0
    ) {
      continue;
    }
    result.push(item);
  }
  return result;
}

function normalizeUserData(
  raw?: Partial<StoredUserAccount['data']> | null
): StoredUserAccount['data'] {
  const savedPodcasts = normalizeSavedPodcasts(raw?.savedPodcasts);
  const savedCustomPodcasts = normalizeSavedCustomPodcasts(raw?.savedCustomPodcasts);
  const savedStories = normalizeSavedStories(raw?.savedStories);
  const updatedAtMs =
    typeof raw?.updatedAtMs === 'number' && Number.isFinite(raw.updatedAtMs)
      ? raw.updatedAtMs
      : undefined;

  return {
    words: Array.isArray(raw?.words) ? raw.words.slice(0, 2500) : [],
    savedFiles: normalizeSavedFiles(raw?.savedFiles),
    savedPodcasts,
    savedCustomPodcasts,
    savedStories,
    selectedVoice: typeof raw?.selectedVoice === 'string' ? raw.selectedVoice : 'Kore',
    dailyProgress: {
      completedDates: Array.isArray(raw?.dailyProgress?.completedDates)
        ? raw.dailyProgress.completedDates.slice(0, 3650)
        : [],
      streak: Number(raw?.dailyProgress?.streak) || 0,
      totalCompleted: Number(raw?.dailyProgress?.totalCompleted) || 0,
    },
    ...(updatedAtMs !== undefined ? { updatedAtMs } : {}),
  };
}

function getEmailStoragePaths(
  user: Pick<StoredUserAccount, 'id' | 'emailLower' | 'usernameLower'>
): { userDir: string; dataFile: string } {
  ensureStoreFile();
  const identifier = (user.emailLower || user.usernameLower || user.id).toLowerCase();
  const safeSlug =
    identifier
      .replace(/[^a-z0-9]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 32) || 'account';
  const hashSuffix = crypto.createHash('sha256').update(identifier).digest('hex').slice(0, 12);
  const folderName = `${safeSlug}_${hashSuffix}`;
  const userDir = path.resolve(EMAIL_STORAGE_DIR, folderName);
  if (!userDir.startsWith(EMAIL_STORAGE_DIR + path.sep)) {
    throw new Error('Invalid per-email directory path.');
  }
  const dataFile = path.resolve(userDir, 'data.json');
  if (!dataFile.startsWith(userDir + path.sep)) {
    throw new Error('Invalid per-email data file path.');
  }
  return { userDir, dataFile };
}

function writeUserEmailData(
  user: StoredUserAccount,
  data: StoredUserAccount['data'],
  stampNow = true
): StoredUserAccount['data'] {
  const { userDir, dataFile } = getEmailStoragePaths(user);
  if (!fs.existsSync(userDir)) {
    fs.mkdirSync(userDir, { recursive: true });
  }
  const normalized = normalizeUserData(data);
  if (stampNow || !normalized.updatedAtMs) {
    normalized.updatedAtMs = Date.now();
  }
  const tempFile = path.resolve(userDir, `data.${crypto.randomUUID()}.tmp`);
  if (!tempFile.startsWith(userDir + path.sep)) {
    throw new Error('Invalid per-email temp path.');
  }
  fs.writeFileSync(tempFile, JSON.stringify(normalized, null, 2), 'utf-8');
  fs.renameSync(tempFile, dataFile);
  return normalized;
}

function readUserEmailData(user: StoredUserAccount): StoredUserAccount['data'] {
  const { dataFile } = getEmailStoragePaths(user);
  if (fs.existsSync(dataFile)) {
    try {
      const raw = fs.readFileSync(dataFile, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoredUserAccount['data']>;
      return normalizeUserData(parsed);
    } catch {
      // fall through to fallback data
    }
  }
  const fallbackData = normalizeUserData(user.data);
  writeUserEmailData(user, fallbackData);
  return fallbackData;
}

function readStore(): AccountsStore {
  ensureStoreFile();
  try {
    const raw = fs.readFileSync(ACCOUNTS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as AccountsStore;
    if (Array.isArray(parsed?.users)) {
      return parsed;
    }
  } catch {
    // fallback to clean store if file corrupted
  }
  return { users: [] };
}

function writeStore(store: AccountsStore) {
  ensureStoreFile();
  const tempFile = path.resolve(DATA_DIR, `accounts.${crypto.randomUUID()}.tmp`);
  if (!tempFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp path.');
  }
  fs.writeFileSync(tempFile, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tempFile, ACCOUNTS_FILE);
}

export function validateEmail(raw: string): {
  valid: boolean;
  normalized: string;
  emailLower: string;
  error?: string;
} {
  const clean = (typeof raw === 'string' ? raw : '').trim();
  const emailLower = clean.toLowerCase();
  if (!clean || clean.length > 254 || /\s/.test(clean)) {
    return {
      valid: false,
      normalized: clean,
      emailLower,
      error: 'يرجى إدخال بريد إلكتروني صحيح بدون مسافات.',
    };
  }
  const atIndex = emailLower.indexOf('@');
  const lastAtIndex = emailLower.lastIndexOf('@');
  if (atIndex <= 0 || atIndex !== lastAtIndex) {
    return {
      valid: false,
      normalized: clean,
      emailLower,
      error: 'صيغة البريد الإلكتروني غير صحيحة (مثال: name@example.com).',
    };
  }
  const localPart = emailLower.slice(0, atIndex);
  const domainPart = emailLower.slice(atIndex + 1);
  if (
    localPart.length > 64 ||
    domainPart.length < 3 ||
    !domainPart.includes('.') ||
    domainPart.startsWith('.') ||
    domainPart.endsWith('.') ||
    domainPart.includes('..') ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailLower)
  ) {
    return {
      valid: false,
      normalized: clean,
      emailLower,
      error: 'صيغة البريد الإلكتروني غير صحيحة (مثال: name@example.com).',
    };
  }
  return { valid: true, normalized: emailLower, emailLower };
}

export function deriveDisplayNameFromEmail(email: string): string {
  const localPart = email.split('@')[0] || 'متعلم';
  const cleaned = localPart.replace(/[^\p{L}\p{N}_.-]/gu, '').slice(0, 24);
  return cleaned.length >= 2 ? cleaned : 'متعلم';
}

export function validatePassword(raw: string): { valid: boolean; error?: string } {
  if (typeof raw !== 'string' || raw.length < 4 || raw.length > 128) {
    return { valid: false, error: 'كلمة المرور يجب أن تكون 4 أحرف أو أرقام على الأقل.' };
  }
  return { valid: true };
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHashHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function toPublicUser(user: StoredUserAccount) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    avatarDataUrl: user.avatarDataUrl,
    createdAt: user.createdAt,
  };
}

export function createUserAccount(params: {
  email: string;
  password: string;
  initialData?: StoredUserAccount['data'];
}): { ok: true; user: StoredUserAccount } | { ok: false; status: number; error: string } {
  const eCheck = validateEmail(params.email);
  if (!eCheck.valid) {
    return { ok: false, status: 400, error: eCheck.error || 'البريد الإلكتروني غير صالح.' };
  }
  const pCheck = validatePassword(params.password);
  if (!pCheck.valid) {
    return { ok: false, status: 400, error: pCheck.error || 'كلمة المرور غير صالحة.' };
  }

  const store = readStore();
  const exists = store.users.some(
    (u) => (u.emailLower && u.emailLower === eCheck.emailLower) || u.usernameLower === eCheck.emailLower
  );
  if (exists) {
    return {
      ok: false,
      status: 409,
      error: 'هذا البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول مباشرة.',
    };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(params.password, salt);
  const displayName = deriveDisplayNameFromEmail(eCheck.normalized);

  const initialUserData = normalizeUserData(params.initialData);

  const newUser: StoredUserAccount = {
    id: crypto.randomUUID(),
    email: eCheck.normalized,
    emailLower: eCheck.emailLower,
    username: displayName,
    usernameLower: displayName.toLowerCase(),
    avatarDataUrl: 'preset:blue',
    passwordSalt: salt,
    passwordHash,
    createdAt: Date.now(),
    // Keep account index lightweight; vocabulary & progress live in the email's dedicated file
    data: normalizeUserData(null),
  };

  const persistedData = writeUserEmailData(newUser, initialUserData);
  store.users.push(newUser);
  writeStore(store);

  const createdUser: StoredUserAccount = {
    ...newUser,
    data: persistedData,
  };
  syncUserEntryToCloudLeaderboard(createdUser, persistedData);

  return {
    ok: true,
    user: createdUser,
  };
}

export function authenticateUser(params: {
  email?: string;
  username?: string;
  password: string;
}): { ok: true; user: StoredUserAccount } | { ok: false; status: number; error: string } {
  const cleanIdentifier = (params.email ?? params.username ?? '').trim().toLowerCase();
  if (!cleanIdentifier || typeof params.password !== 'string' || !params.password) {
    return { ok: false, status: 400, error: 'يرجى إدخال البريد الإلكتروني وكلمة المرور.' };
  }

  const store = readStore();
  const found = store.users.find(
    (u) =>
      (u.emailLower && u.emailLower === cleanIdentifier) ||
      (!u.emailLower && u.usernameLower === cleanIdentifier)
  );
  if (!found || !verifyPassword(params.password, found.passwordSalt, found.passwordHash)) {
    return { ok: false, status: 401, error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' };
  }

  return {
    ok: true,
    user: {
      ...found,
      data: readUserEmailData(found),
    },
  };
}

export function enterOrCreateUserAccount(params: {
  email: string;
  password: string;
  initialData?: StoredUserAccount['data'];
}):
  | { ok: true; user: StoredUserAccount; isNewAccount: boolean }
  | { ok: false; status: number; error: string } {
  const eCheck = validateEmail(params.email);
  if (!eCheck.valid) {
    return { ok: false, status: 400, error: eCheck.error || 'البريد الإلكتروني غير صالح.' };
  }
  const pCheck = validatePassword(params.password);
  if (!pCheck.valid) {
    return { ok: false, status: 400, error: pCheck.error || 'كلمة المرور غير صالحة.' };
  }

  const store = readStore();
  const found = store.users.find(
    (u) =>
      (u.emailLower && u.emailLower === eCheck.emailLower) ||
      (!u.emailLower && u.usernameLower === eCheck.emailLower)
  );

  if (found) {
    if (!verifyPassword(params.password, found.passwordSalt, found.passwordHash)) {
      return {
        ok: false,
        status: 401,
        error: 'كلمة المرور غير صحيحة لهذا البريد (تأكد منها أو استخدم «نسيت كلمة السر»).',
      };
    }
    return {
      ok: true,
      isNewAccount: false,
      user: {
        ...found,
        data: readUserEmailData(found),
      },
    };
  }

  const created = createUserAccount({
    email: eCheck.normalized,
    password: params.password,
    initialData: params.initialData,
  });
  if (!created.ok) {
    return created;
  }
  return {
    ok: true,
    isNewAccount: true,
    user: created.user,
  };
}

export function findUserById(userId: string): StoredUserAccount | null {
  const store = readStore();
  const found = store.users.find((u) => u.id === userId) ?? null;
  if (!found) return null;
  return {
    ...found,
    data: readUserEmailData(found),
  };
}

export function findUserByEmail(email: string): StoredUserAccount | null {
  const cleanEmail = (typeof email === 'string' ? email : '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const store = readStore();
  const found =
    store.users.find(
      (u) =>
        (u.emailLower && u.emailLower === cleanEmail) ||
        (!u.emailLower && u.usernameLower === cleanEmail)
    ) ?? null;
  if (!found) return null;
  return {
    ...found,
    data: readUserEmailData(found),
  };
}

export function updateUserPasswordByEmail(
  email: string,
  newPassword: string
): { ok: true; user: StoredUserAccount } | { ok: false; status: number; error: string } {
  const cleanEmail = (typeof email === 'string' ? email : '').trim().toLowerCase();
  const pCheck = validatePassword(newPassword);
  if (!pCheck.valid) {
    return { ok: false, status: 400, error: pCheck.error || 'كلمة المرور غير صالحة.' };
  }

  const store = readStore();
  const idx = store.users.findIndex(
    (u) =>
      (u.emailLower && u.emailLower === cleanEmail) ||
      (!u.emailLower && u.usernameLower === cleanEmail)
  );
  if (idx === -1) {
    return { ok: false, status: 404, error: 'لم يتم العثور على حساب مرتبط بهذا البريد.' };
  }

  const current = store.users[idx];
  const nextSalt = crypto.randomBytes(16).toString('hex');
  const nextHash = hashPassword(newPassword, nextSalt);

  const updated: StoredUserAccount = {
    ...current,
    passwordSalt: nextSalt,
    passwordHash: nextHash,
  };
  store.users[idx] = updated;
  writeStore(store);

  return {
    ok: true,
    user: {
      ...updated,
      data: readUserEmailData(updated),
    },
  };
}

interface StoredPasswordResetRecord {
  emailLower: string;
  codeSalt: string;
  codeHash: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
}

const RESET_CODE_TTL_MS = 10 * 60 * 1000;
const RESET_RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_RESET_VERIFY_ATTEMPTS = 5;

function readResetStore(): Record<string, StoredPasswordResetRecord> {
  ensureStoreFile();
  try {
    if (!fs.existsSync(RESET_CODES_FILE)) return {};
    const raw = fs.readFileSync(RESET_CODES_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, StoredPasswordResetRecord>;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const cleaned: Record<string, StoredPasswordResetRecord> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (entry && typeof entry.expiresAt === 'number' && entry.expiresAt > now) {
        cleaned[key] = entry;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeResetStore(records: Record<string, StoredPasswordResetRecord>) {
  ensureStoreFile();
  const tempFile = path.resolve(DATA_DIR, `password-resets.${crypto.randomUUID()}.tmp`);
  if (!tempFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid reset codes temp path.');
  }
  fs.writeFileSync(tempFile, JSON.stringify(records, null, 2), 'utf-8');
  fs.renameSync(tempFile, RESET_CODES_FILE);
}

function hashResetCode(code: string, salt: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(`${salt}:${code}`).digest('hex');
}

export function createPasswordResetChallenge(email: string):
  | { ok: true; code: string; expiresMinutes: number }
  | { ok: false; status: number; retryAfterSeconds?: number; error: string } {
  const emailLower = (typeof email === 'string' ? email : '').trim().toLowerCase();
  if (!emailLower) {
    return { ok: false, status: 400, error: 'يرجى إدخال البريد الإلكتروني.' };
  }

  const records = readResetStore();
  const existing = records[emailLower];
  const now = Date.now();
  if (existing && now - existing.createdAt < RESET_RESEND_COOLDOWN_MS) {
    const waitSec = Math.max(
      1,
      Math.ceil((RESET_RESEND_COOLDOWN_MS - (now - existing.createdAt)) / 1000)
    );
    return {
      ok: false,
      status: 429,
      retryAfterSeconds: waitSec,
      error: `تم إرسال كود بالفعل. يرجى الانتظار ${waitSec} ثانية قبل طلب كود جديد.`,
    };
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const codeSalt = crypto.randomBytes(16).toString('hex');
  const codeHash = hashResetCode(code, codeSalt);

  records[emailLower] = {
    emailLower,
    codeSalt,
    codeHash,
    createdAt: now,
    expiresAt: now + RESET_CODE_TTL_MS,
    attempts: 0,
  };
  writeResetStore(records);

  return { ok: true, code, expiresMinutes: 10 };
}

export function clearPasswordResetChallenge(email: string) {
  const emailLower = (typeof email === 'string' ? email : '').trim().toLowerCase();
  if (!emailLower) return;
  const records = readResetStore();
  if (records[emailLower]) {
    delete records[emailLower];
    writeResetStore(records);
  }
}

export function verifyAndConsumePasswordResetCode(params: {
  email: string;
  code: string;
}): { ok: true } | { ok: false; status: number; error: string } {
  const emailLower = (typeof params.email === 'string' ? params.email : '').trim().toLowerCase();
  const cleanCode = (typeof params.code === 'string' ? params.code : '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, status: 400, error: 'كود التفعيل يجب أن يتكون من 6 أرقام.' };
  }

  const records = readResetStore();
  const entry = records[emailLower];
  if (!entry || Date.now() > entry.expiresAt) {
    if (entry) {
      delete records[emailLower];
      writeResetStore(records);
    }
    return {
      ok: false,
      status: 400,
      error: 'كود التفعيل غير صالح أو انتهت صلاحيته. يرجى طلب كود جديد.',
    };
  }

  const expectedBuf = Buffer.from(entry.codeHash, 'hex');
  const candidateBuf = Buffer.from(hashResetCode(cleanCode, entry.codeSalt), 'hex');
  const matches =
    expectedBuf.length === candidateBuf.length && crypto.timingSafeEqual(expectedBuf, candidateBuf);

  if (!matches) {
    entry.attempts += 1;
    if (entry.attempts >= MAX_RESET_VERIFY_ATTEMPTS) {
      delete records[emailLower];
      writeResetStore(records);
      return {
        ok: false,
        status: 429,
        error: 'تم استنفاد عدد المحاولات المسموح بها. يرجى طلب كود تفعيل جديد.',
      };
    }
    records[emailLower] = entry;
    writeResetStore(records);
    return {
      ok: false,
      status: 400,
      error: 'كود التفعيل غير صحيح. تأكد من الأرقام المرسلة إلى بريدك.',
    };
  }

  delete records[emailLower];
  writeResetStore(records);
  return { ok: true };
}

interface CloudLeaderboardRecord {
  id: string;
  emailHash?: string;
  username: string;
  avatarDataUrl?: string;
  xp: number;
  levelNumber: number;
  levelTitleAr: string;
  wordsCount: number;
  masteredCount: number;
  totalReviews: number;
  streak: number;
  lastSyncAtMs: number;
}

function readCloudLeaderboardStore(): CloudLeaderboardRecord[] {
  ensureStoreFile();
  try {
    if (!fs.existsSync(CLOUD_LEADERBOARD_FILE)) return [];
    const raw = fs.readFileSync(CLOUD_LEADERBOARD_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as { entries?: CloudLeaderboardRecord[] };
    return Array.isArray(parsed?.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

function writeCloudLeaderboardStore(entries: CloudLeaderboardRecord[]) {
  ensureStoreFile();
  const tempFile = path.resolve(DATA_DIR, `cloud-leaderboard.${crypto.randomUUID()}.tmp`);
  if (!tempFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid cloud leaderboard temp path.');
  }
  fs.writeFileSync(tempFile, JSON.stringify({ entries }, null, 2), 'utf-8');
  fs.renameSync(tempFile, CLOUD_LEADERBOARD_FILE);
}

export function upsertSyncedLeaderboardEntry(input: {
  id: string;
  email?: string;
  username: string;
  avatarDataUrl?: string;
  xp: number;
  levelNumber: number;
  levelTitleAr?: string;
  wordsCount: number;
  masteredCount: number;
  totalReviews: number;
  streak: number;
}): CloudLeaderboardRecord | null {
  const cleanId = sanitizeFileText(input.id, 128);
  const cleanEmailHash = computeEmailHash(input.email);
  if (!cleanId && !cleanEmailHash) return null;

  const cleanUsername = sanitizeFileText(input.username, 50) || 'متعلم';
  const cleanAvatar = sanitizeAvatarDataUrl(input.avatarDataUrl);
  const xp = Math.max(0, Math.min(50_000_000, Math.round(Number(input.xp) || 0)));
  const levelNumber = Math.max(1, Math.min(5000, Math.round(Number(input.levelNumber) || 1)));
  const levelTitleAr =
    sanitizeFileText(input.levelTitleAr, 50) || getLevelTitleAr(levelNumber);
  const wordsCount = Math.max(0, Math.min(2500, Math.round(Number(input.wordsCount) || 0)));
  const masteredCount = Math.max(
    0,
    Math.min(wordsCount, Math.round(Number(input.masteredCount) || 0))
  );
  const totalReviews = Math.max(
    0,
    Math.min(1_000_000, Math.round(Number(input.totalReviews) || 0))
  );
  const streak = Math.max(0, Math.min(10000, Math.round(Number(input.streak) || 0)));

  const records = readCloudLeaderboardStore();
  const existingIdx = records.findIndex(
    (r) =>
      (cleanEmailHash && r.emailHash && r.emailHash === cleanEmailHash) ||
      (cleanId && r.id === cleanId)
  );

  const prev = existingIdx >= 0 ? records[existingIdx] : undefined;
  const nextRecord: CloudLeaderboardRecord = {
    id: cleanId || prev?.id || cleanEmailHash!,
    ...(cleanEmailHash ? { emailHash: cleanEmailHash } : prev?.emailHash ? { emailHash: prev.emailHash } : {}),
    username: cleanUsername,
    ...(cleanAvatar ? { avatarDataUrl: cleanAvatar } : prev?.avatarDataUrl ? { avatarDataUrl: prev.avatarDataUrl } : {}),
    xp,
    levelNumber,
    levelTitleAr,
    wordsCount,
    masteredCount,
    totalReviews,
    streak,
    lastSyncAtMs: Date.now(),
  };

  if (existingIdx >= 0) {
    records[existingIdx] = nextRecord;
  } else {
    records.push(nextRecord);
  }

  writeCloudLeaderboardStore(records.slice(0, 1000));
  return nextRecord;
}

export function getLeaderboard(): LeaderboardEntry[] {
  const store = readStore();
  const cloudRecords = readCloudLeaderboardStore();
  const merged = new Map<string, Omit<LeaderboardEntry, 'rank'>>();

  for (const user of store.users) {
    const emailData = readUserEmailData(user);
    const stats = computeUserStudyStats(emailData);
    const emailHash = computeEmailHash(user.email);
    const key = emailHash || user.id;
    merged.set(key, {
      id: user.id,
      ...(emailHash ? { emailHash } : {}),
      username: user.username || 'متعلم',
      ...(user.avatarDataUrl ? { avatarDataUrl: user.avatarDataUrl } : {}),
      xp: stats.xp,
      levelNumber: stats.levelNumber,
      levelTitleAr: stats.levelTitleAr,
      wordsCount: stats.wordsCount,
      masteredCount: stats.masteredCount,
      totalReviews: stats.totalReviews,
      streak: stats.streak,
      lastSyncAtMs: emailData.updatedAtMs ?? user.createdAt,
    });
  }

  for (const rec of cloudRecords) {
    const key = rec.emailHash || rec.id;
    let matchedKey: string | null = merged.has(key) ? key : null;
    if (!matchedKey && rec.emailHash) {
      for (const [k, v] of merged.entries()) {
        if (v.emailHash === rec.emailHash || v.id === rec.id) {
          matchedKey = k;
          break;
        }
      }
    } else if (!matchedKey) {
      for (const [k, v] of merged.entries()) {
        if (v.id === rec.id) {
          matchedKey = k;
          break;
        }
      }
    }

    const existing = matchedKey ? merged.get(matchedKey) : undefined;
    if (!existing) {
      merged.set(key, {
        id: rec.id,
        ...(rec.emailHash ? { emailHash: rec.emailHash } : {}),
        username: rec.username || 'متعلم',
        ...(rec.avatarDataUrl ? { avatarDataUrl: rec.avatarDataUrl } : {}),
        xp: rec.xp,
        levelNumber: rec.levelNumber,
        levelTitleAr: rec.levelTitleAr,
        wordsCount: rec.wordsCount,
        masteredCount: rec.masteredCount,
        totalReviews: rec.totalReviews,
        streak: rec.streak,
        lastSyncAtMs: rec.lastSyncAtMs,
      });
    } else {
      const existingSyncTs = existing.lastSyncAtMs ?? 0;
      const recSyncTs = rec.lastSyncAtMs ?? 0;
      const preferCloud = recSyncTs > existingSyncTs || (recSyncTs === existingSyncTs && rec.xp > existing.xp);
      merged.set(matchedKey!, {
        id: rec.id || existing.id,
        ...(rec.emailHash || existing.emailHash
          ? { emailHash: rec.emailHash || existing.emailHash }
          : {}),
        username: preferCloud ? rec.username || existing.username : existing.username || rec.username,
        ...(preferCloud
          ? rec.avatarDataUrl || existing.avatarDataUrl
            ? { avatarDataUrl: rec.avatarDataUrl || existing.avatarDataUrl }
            : {}
          : existing.avatarDataUrl || rec.avatarDataUrl
            ? { avatarDataUrl: existing.avatarDataUrl || rec.avatarDataUrl }
            : {}),
        xp: preferCloud ? rec.xp : existing.xp,
        levelNumber: preferCloud ? rec.levelNumber : existing.levelNumber,
        levelTitleAr: preferCloud ? rec.levelTitleAr : existing.levelTitleAr,
        wordsCount: preferCloud ? rec.wordsCount : existing.wordsCount,
        masteredCount: preferCloud ? rec.masteredCount : existing.masteredCount,
        totalReviews: preferCloud ? rec.totalReviews : existing.totalReviews,
        streak: preferCloud ? rec.streak : existing.streak,
        lastSyncAtMs: Math.max(existingSyncTs, recSyncTs),
      });
    }
  }

  const rows = Array.from(merged.values());
  rows.sort((a, b) => {
    if (b.xp !== a.xp) return b.xp - a.xp;
    if (b.masteredCount !== a.masteredCount) return b.masteredCount - a.masteredCount;
    if (b.wordsCount !== a.wordsCount) return b.wordsCount - a.wordsCount;
    return b.streak - a.streak;
  });

  return rows.map((entry, idx) => ({
    rank: idx + 1,
    ...entry,
  }));
}

export function getSubscribersCount(): number {
  return getLeaderboard().length;
}

export function syncUserEntryToCloudLeaderboard(
  user: Pick<StoredUserAccount, 'id' | 'email' | 'username' | 'avatarDataUrl'>,
  data: StoredUserAccount['data']
): CloudLeaderboardRecord | null {
  const stats = computeUserStudyStats(data);
  const existingRecords = readCloudLeaderboardStore();
  const cleanEmailHash = computeEmailHash(user.email);
  const existing = existingRecords.find(
    (r) => (cleanEmailHash && r.emailHash === cleanEmailHash) || r.id === user.id
  );
  // Preserve linked Firebase UID if already synced so server & Firestore entries stay unified
  const preservedId = existing?.id || user.id;

  return upsertSyncedLeaderboardEntry({
    id: preservedId,
    email: user.email,
    username: user.username || 'متعلم',
    avatarDataUrl: user.avatarDataUrl,
    xp: stats.xp,
    levelNumber: stats.levelNumber,
    levelTitleAr: stats.levelTitleAr,
    wordsCount: stats.wordsCount,
    masteredCount: stats.masteredCount,
    totalReviews: stats.totalReviews,
    streak: stats.streak,
  });
}

export function updateUserStoredData(
  userId: string,
  data: Partial<StoredUserAccount['data']>
): { ok: true; updatedAtMs: number } | { ok: false } {
  const store = readStore();
  const found = store.users.find((u) => u.id === userId);
  if (!found) return { ok: false };
  const persisted = writeUserEmailData(found, normalizeUserData(data), true);
  syncUserEntryToCloudLeaderboard(found, persisted);
  return { ok: true, updatedAtMs: persisted.updatedAtMs ?? Date.now() };
}

export function updateUserProfile(
  userId: string,
  patch: { username?: unknown; avatarDataUrl?: unknown }
): { ok: true; user: StoredUserAccount } | { ok: false; status: number; error: string } {
  const store = readStore();
  const idx = store.users.findIndex((u) => u.id === userId);
  if (idx === -1) {
    return { ok: false, status: 404, error: 'الحساب غير موجود.' };
  }

  const current = store.users[idx];
  let nextUsername = current.username;
  if (patch.username !== undefined) {
    const cleaned = sanitizeFileText(patch.username, 28);
    if (cleaned.length < 2) {
      return { ok: false, status: 400, error: 'اسم الحساب يجب أن يكون حرفين على الأقل.' };
    }
    nextUsername = cleaned;
  }

  let nextAvatar = current.avatarDataUrl;
  if (patch.avatarDataUrl !== undefined) {
    if (patch.avatarDataUrl === '' || patch.avatarDataUrl === null) {
      nextAvatar = undefined;
    } else {
      const sanitizedAvatar = sanitizeAvatarDataUrl(patch.avatarDataUrl);
      if (!sanitizedAvatar) {
        return {
          ok: false,
          status: 400,
          error: 'صيغة الصورة غير صالحة أو حجمها كبير جداً.',
        };
      }
      nextAvatar = sanitizedAvatar;
    }
  }

  const updated: StoredUserAccount = {
    ...current,
    username: nextUsername,
    avatarDataUrl: nextAvatar,
  };
  store.users[idx] = updated;
  writeStore(store);

  const emailData = readUserEmailData(updated);
  syncUserEntryToCloudLeaderboard(updated, emailData);

  return {
    ok: true,
    user: {
      ...updated,
      data: emailData,
    },
  };
}

export interface PersistedEmailWordEntry {
  candidate: {
    word: unknown;
    arabicMeaning: unknown;
    partOfSpeech?: unknown;
    phonetic?: unknown;
    exampleEn?: unknown;
    exampleAr?: unknown;
    level?: unknown;
    deck?: unknown;
  };
  addedBy: string;
  createdAt: number;
}

/**
 * Aggregates all vocabulary words stored inside every registered email's
 * isolated disk storage (`data/emails/<slug>_<hash>/data.json`), even after
 * those users have logged out. Never exposes private email addresses.
 */
export function listAllRegisteredEmailWords(): PersistedEmailWordEntry[] {
  const store = readStore();
  const entries: PersistedEmailWordEntry[] = [];

  for (const user of store.users) {
    const emailData = readUserEmailData(user);
    const safeContributor = user.username || 'مستخدم';
    for (const rawWord of emailData.words) {
      if (!rawWord || typeof rawWord !== 'object') continue;
      const w = rawWord as Record<string, unknown>;
      entries.push({
        candidate: {
          word: w.word,
          arabicMeaning: w.arabicMeaning,
          partOfSpeech: w.partOfSpeech,
          phonetic: w.phonetic,
          exampleEn: w.exampleEn,
          exampleAr: w.exampleAr,
          level: w.level,
          deck: w.deck,
        },
        addedBy: safeContributor,
        createdAt: typeof w.createdAt === 'number' ? w.createdAt : user.createdAt,
      });
    }
  }

  return entries;
}

export interface SessionPayload {
  uid: string;
  email?: string;
  username: string;
  exp: number;
}

export function signSessionToken(user: StoredUserAccount): string {
  const payload: SessionPayload = {
    uid: user.id,
    email: user.email,
    username: user.username,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000, // 30 days
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
    if (!parsed.uid || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      result[key] = decodeURIComponent(val);
    }
  }
  return result;
}

/** Permanently removes an account and the data stored for it on this server. */
export function deleteUserAccount(userId: string): boolean {
  const store = readStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return false;
  const { userDir } = getEmailStoragePaths(user);
  fs.rmSync(userDir, { recursive: true, force: true });
  store.users = store.users.filter((u) => u.id !== userId);
  writeStore(store);
  if (user.emailLower) clearPasswordResetChallenge(user.emailLower);
  const emailHash = computeEmailHash(user.emailLower);
  writeCloudLeaderboardStore(
    readCloudLeaderboardStore().filter(
      (e) => e.id !== userId && (!emailHash || e.emailHash !== emailHash)
    )
  );
  return true;
}
