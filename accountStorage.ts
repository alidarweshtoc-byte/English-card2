import {
  DailyChallengeProgress,
  EnglishStory,
  PodcastArticle,
  SavedCustomPodcastItem,
  SavedSourceFile,
  SyncedUserData,
  UserAccount,
  VocabWord,
  VoiceName,
} from '../types/vocab';

export const STORAGE_KEY = 'mufradat_vocab_v1';
export const SAVED_FILES_STORAGE_KEY = 'mufradat_files_v1';
export const SAVED_PODCASTS_STORAGE_KEY = 'mufradat_saved_podcasts_v1';
export const SAVED_CUSTOM_PODCASTS_STORAGE_KEY = 'mufradat_saved_custom_podcasts_v1';
export const SAVED_STORIES_STORAGE_KEY = 'mufradat_saved_stories_v1';
export const VOICE_STORAGE_KEY = 'mufradat_voice_v1';
export const DAILY_STORAGE_KEY = 'mufradat_daily_v1';
export const EMAIL_DATA_PREFIX = 'mufradat_email_v1:';
export const ACTIVE_ACCOUNT_STORAGE_KEY = 'mufradat_active_account_v1';
export const LAST_LOGIN_EMAIL_KEY = 'mufradat_last_email_v1';
export const SAVED_ACCOUNTS_REGISTRY_KEY = 'mufradat_saved_accounts_v1';
const PENDING_SYNC_PREFIX = 'mufradat_sync_pending_v1:';
const PENDING_PROFILE_PREFIX = 'mufradat_profile_pending_v1:';

export type AccountAuthProvider = 'google' | 'email';

export interface SavedAccountRegistryItem {
  id: string;
  email?: string;
  username: string;
  avatarDataUrl?: string;
  provider: AccountAuthProvider;
  xp: number;
  wordsCount: number;
  levelNumber: number;
  lastUsedAt: number;
  lastSyncAtMs?: number;
  fromCloud?: boolean;
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const VALID_VOICES: VoiceName[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function sanitizeUserAccount(raw: unknown): UserAccount | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const username = typeof candidate.username === 'string' ? candidate.username.trim() : '';
  const email =
    typeof candidate.email === 'string' && candidate.email.trim()
      ? candidate.email.trim().toLowerCase()
      : undefined;

  if (!username && !email) return null;
  const resolvedId = id || email || username;
  const resolvedUsername = username || (email ? email.split('@')[0] : 'متعلم');

  return {
    id: resolvedId,
    ...(email ? { email } : {}),
    username: resolvedUsername,
    ...(typeof candidate.avatarDataUrl === 'string' && candidate.avatarDataUrl
      ? { avatarDataUrl: candidate.avatarDataUrl }
      : {}),
    createdAt:
      typeof candidate.createdAt === 'number' && Number.isFinite(candidate.createdAt)
        ? candidate.createdAt
        : Date.now(),
  };
}

export function sanitizeSyncedUserData(raw: unknown): SyncedUserData | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<SyncedUserData>;
  const rawVoice = parsed.selectedVoice;
  const selectedVoice: VoiceName =
    rawVoice && VALID_VOICES.includes(rawVoice) ? rawVoice : 'Kore';
  const dp = parsed.dailyProgress;
  const dailyProgress: DailyChallengeProgress =
    dp && Array.isArray(dp.completedDates)
      ? {
          completedDates: dp.completedDates.filter((d): d is string => typeof d === 'string'),
          streak: typeof dp.streak === 'number' && Number.isFinite(dp.streak) ? dp.streak : 0,
          totalCompleted:
            typeof dp.totalCompleted === 'number' && Number.isFinite(dp.totalCompleted)
              ? dp.totalCompleted
              : 0,
        }
      : { completedDates: [], streak: 0, totalCompleted: 0 };

  return {
    words: Array.isArray(parsed.words) ? parsed.words : [],
    savedFiles: Array.isArray(parsed.savedFiles) ? parsed.savedFiles : [],
    ...(Array.isArray(parsed.savedPodcasts) ? { savedPodcasts: parsed.savedPodcasts } : {}),
    ...(Array.isArray(parsed.savedCustomPodcasts)
      ? { savedCustomPodcasts: parsed.savedCustomPodcasts }
      : {}),
    ...(Array.isArray(parsed.savedStories) ? { savedStories: parsed.savedStories } : {}),
    selectedVoice,
    dailyProgress,
    ...(typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs)
      ? { updatedAtMs: parsed.updatedAtMs }
      : {}),
  };
}

export function getEmailStorageKey(
  user: Pick<UserAccount, 'email' | 'username'> | null
): string | null {
  if (!user) return null;
  const identifier = (user.email || user.username || '').trim().toLowerCase();
  return identifier ? `${EMAIL_DATA_PREFIX}${identifier}` : null;
}

export function getPendingSyncKey(
  user: Pick<UserAccount, 'email' | 'username'> | null
): string | null {
  if (!user) return null;
  const identifier = (user.email || user.username || '').trim().toLowerCase();
  return identifier ? `${PENDING_SYNC_PREFIX}${identifier}` : null;
}

export function loadActiveAccountFromStorage(storage?: StorageLike | null): UserAccount | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(ACTIVE_ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return sanitizeUserAccount(parsed);
  } catch {
    return null;
  }
}

/**
 * Persists the active user account metadata (no secrets/tokens) in localStorage.
 * Passing `null` only clears the active session pointer (for explicit logout)
 * and NEVER deletes any saved per-account data (`mufradat_email_v1:*`).
 */
export function saveActiveAccountToStorage(
  user: UserAccount | null,
  storage?: StorageLike | null
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    if (!user) {
      store.removeItem(ACTIVE_ACCOUNT_STORAGE_KEY);
      return;
    }
    const clean = sanitizeUserAccount(user);
    if (!clean) return;
    store.setItem(ACTIVE_ACCOUNT_STORAGE_KEY, JSON.stringify(clean));
    if (clean.email) {
      store.setItem(LAST_LOGIN_EMAIL_KEY, clean.email.toLowerCase());
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function loadEmailLocalData(
  user: Pick<UserAccount, 'email' | 'username'> | null,
  storage?: StorageLike | null
): SyncedUserData | null {
  const store = resolveStorage(storage);
  const key = getEmailStorageKey(user);
  if (!store || !key) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    return sanitizeSyncedUserData(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveEmailLocalData(
  user: Pick<UserAccount, 'email' | 'username'> | null,
  data: SyncedUserData,
  storage?: StorageLike | null
): void {
  const store = resolveStorage(storage);
  const key = getEmailStorageKey(user);
  if (!store || !key) return;
  try {
    const clean = sanitizeSyncedUserData(data);
    if (!clean) return;
    store.setItem(key, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
}

export function hasPendingAccountSync(
  user: Pick<UserAccount, 'email' | 'username'> | null,
  storage?: StorageLike | null
): boolean {
  const store = resolveStorage(storage);
  const key = getPendingSyncKey(user);
  if (!store || !key) return false;
  try {
    return store.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function setPendingAccountSync(
  user: Pick<UserAccount, 'email' | 'username'> | null,
  pending: boolean,
  storage?: StorageLike | null
): void {
  const store = resolveStorage(storage);
  const key = getPendingSyncKey(user);
  if (!store || !key) return;
  try {
    if (pending) {
      store.setItem(key, '1');
    } else {
      store.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export function getPendingProfileKey(
  user: Pick<UserAccount, 'id' | 'email' | 'username'> | null
): string | null {
  if (!user) return null;
  const identifier = (user.id || user.email || user.username || '').trim().toLowerCase();
  return identifier ? `${PENDING_PROFILE_PREFIX}${identifier}` : null;
}

export function hasPendingProfileSync(
  user: Pick<UserAccount, 'id' | 'email' | 'username'> | null,
  storage?: StorageLike | null
): boolean {
  const store = resolveStorage(storage);
  const key = getPendingProfileKey(user);
  if (!store || !key) return false;
  try {
    return store.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function setPendingProfileSync(
  user: Pick<UserAccount, 'id' | 'email' | 'username'> | null,
  pending: boolean,
  storage?: StorageLike | null
): void {
  const store = resolveStorage(storage);
  const key = getPendingProfileKey(user);
  if (!store || !key) return;
  try {
    if (pending) {
      store.setItem(key, '1');
    } else {
      store.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export function loadGuestWords(storage?: StorageLike | null): VocabWord[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VocabWord[]) : [];
  } catch {
    return [];
  }
}

export function loadGuestSavedFiles(storage?: StorageLike | null): SavedSourceFile[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(SAVED_FILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedSourceFile[]) : [];
  } catch {
    return [];
  }
}

export function loadGuestVoice(storage?: StorageLike | null): VoiceName {
  const store = resolveStorage(storage);
  if (!store) return 'Kore';
  try {
    const raw = store.getItem(VOICE_STORAGE_KEY) as VoiceName | null;
    if (raw && VALID_VOICES.includes(raw)) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'Kore';
}

export function loadGuestSavedPodcasts(storage?: StorageLike | null): PodcastArticle[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(SAVED_PODCASTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PodcastArticle[]) : [];
  } catch {
    return [];
  }
}

export function loadGuestSavedCustomPodcasts(
  storage?: StorageLike | null
): SavedCustomPodcastItem[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(SAVED_CUSTOM_PODCASTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedCustomPodcastItem[]) : [];
  } catch {
    return [];
  }
}

export function loadGuestSavedStories(storage?: StorageLike | null): EnglishStory[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(SAVED_STORIES_STORAGE_KEY);
    if (!raw) {
      const legacy = store.getItem('mufradat_custom_stories_v1');
      if (!legacy) return [];
      const legacyParsed = JSON.parse(legacy);
      return Array.isArray(legacyParsed) ? (legacyParsed as EnglishStory[]) : [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as EnglishStory[]) : [];
  } catch {
    return [];
  }
}

export function loadGuestDailyProgress(storage?: StorageLike | null): DailyChallengeProgress {
  const store = resolveStorage(storage);
  if (!store) return { completedDates: [], streak: 0, totalCompleted: 0 };
  try {
    const raw = store.getItem(DAILY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DailyChallengeProgress;
      if (Array.isArray(parsed.completedDates)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return { completedDates: [], streak: 0, totalCompleted: 0 };
}

export interface InitialAccountSessionState {
  user: UserAccount | null;
  words: VocabWord[];
  savedFiles: SavedSourceFile[];
  savedPodcasts: PodcastArticle[];
  savedCustomPodcasts: SavedCustomPodcastItem[];
  savedStories: EnglishStory[];
  selectedVoice: VoiceName;
  dailyProgress: DailyChallengeProgress;
}

/**
 * Reads the active account directly from localStorage FIRST on page open/refresh/return.
 * - If an active saved account exists, initializes immediately with that account and its
 *   associated per-account localStorage data (never resetting to empty or default).
 * - If no active account is saved, leaves state in its natural guest mode without deleting
 *   or altering any previously saved accounts (`mufradat_email_v1:*`).
 */
export function resolveInitialSessionState(
  storage?: StorageLike | null
): InitialAccountSessionState {
  const store = resolveStorage(storage);
  const activeUser = loadActiveAccountFromStorage(store);

  if (activeUser) {
    const accountData = loadEmailLocalData(activeUser, store);
    return {
      user: activeUser,
      words: accountData?.words ?? [],
      savedFiles: accountData?.savedFiles ?? [],
      savedPodcasts: accountData?.savedPodcasts ?? [],
      savedCustomPodcasts: accountData?.savedCustomPodcasts ?? [],
      savedStories: accountData?.savedStories ?? [],
      selectedVoice: accountData?.selectedVoice ?? 'Kore',
      dailyProgress: accountData?.dailyProgress ?? {
        completedDates: [],
        streak: 0,
        totalCompleted: 0,
      },
    };
  }

  return {
    user: null,
    words: loadGuestWords(store),
    savedFiles: loadGuestSavedFiles(store),
    savedPodcasts: loadGuestSavedPodcasts(store),
    savedCustomPodcasts: loadGuestSavedCustomPodcasts(store),
    savedStories: loadGuestSavedStories(store),
    selectedVoice: loadGuestVoice(store),
    dailyProgress: loadGuestDailyProgress(store),
  };
}

function normalizeRegistryKey(item: Pick<SavedAccountRegistryItem, 'id' | 'email' | 'username'>): string {
  return (item.email || item.id || item.username || '').trim().toLowerCase();
}

export function loadSavedAccountsRegistry(
  storage?: StorageLike | null
): SavedAccountRegistryItem[] {
  const store = resolveStorage(storage);
  if (!store) return [];

  const byKey = new Map<string, SavedAccountRegistryItem>();
  try {
    const raw = store.getItem(SAVED_ACCOUNTS_REGISTRY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const r = item as Partial<SavedAccountRegistryItem>;
          const username = typeof r.username === 'string' ? r.username.trim() : '';
          const email = typeof r.email === 'string' && r.email.trim() ? r.email.trim().toLowerCase() : undefined;
          const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : email || username;
          if (!id || (!username && !email)) continue;
          const entry: SavedAccountRegistryItem = {
            id,
            ...(email ? { email } : {}),
            username: username || (email ? email.split('@')[0] : 'متعلم'),
            ...(typeof r.avatarDataUrl === 'string' && r.avatarDataUrl ? { avatarDataUrl: r.avatarDataUrl } : {}),
            provider: r.provider === 'google' ? 'google' : 'email',
            xp: typeof r.xp === 'number' && Number.isFinite(r.xp) ? r.xp : 0,
            wordsCount: typeof r.wordsCount === 'number' && Number.isFinite(r.wordsCount) ? r.wordsCount : 0,
            levelNumber: typeof r.levelNumber === 'number' && Number.isFinite(r.levelNumber) ? r.levelNumber : 1,
            lastUsedAt: typeof r.lastUsedAt === 'number' && Number.isFinite(r.lastUsedAt) ? r.lastUsedAt : 0,
            ...(typeof r.lastSyncAtMs === 'number' && Number.isFinite(r.lastSyncAtMs)
              ? { lastSyncAtMs: r.lastSyncAtMs }
              : {}),
            ...(typeof r.fromCloud === 'boolean' ? { fromCloud: r.fromCloud } : {}),
          };
          byKey.set(normalizeRegistryKey(entry), entry);
        }
      }
    }
  } catch {
    // ignore malformed registry
  }

  // Auto-discover legacy per-email caches (`mufradat_email_v1:*`) so older accounts appear immediately
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (!key || !key.startsWith(EMAIL_DATA_PREFIX)) continue;
        const identifier = key.slice(EMAIL_DATA_PREFIX.length).trim().toLowerCase();
        if (!identifier || byKey.has(identifier)) continue;
        const cachedData = loadEmailLocalData(
          identifier.includes('@')
            ? { email: identifier, username: identifier.split('@')[0] }
            : { username: identifier },
          store
        );
        const wordsCount = cachedData?.words.length ?? 0;
        const masteredCount =
          cachedData?.words.filter((w) => w.status === 'mastered').length ?? 0;
        const totalReviews =
          cachedData?.words.reduce((acc, w) => acc + (w.reviewCount || 0), 0) ?? 0;
        const estXp = wordsCount * 10 + masteredCount * 25 + totalReviews * 5;
        byKey.set(identifier, {
          id: identifier,
          ...(identifier.includes('@') ? { email: identifier } : {}),
          username: identifier.includes('@') ? identifier.split('@')[0] : identifier,
          provider: identifier.endsWith('@gmail.com') ? 'google' : 'email',
          xp: estXp,
          wordsCount,
          levelNumber: Math.max(1, Math.floor(estXp / 100) + 1),
          lastUsedAt: 0,
        });
      }
    }
  } catch {
    // ignore storage scan errors
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const aUsed = a.lastUsedAt > 0 ? 1 : 0;
    const bUsed = b.lastUsedAt > 0 ? 1 : 0;
    if (aUsed !== bUsed) return bUsed - aUsed;
    if (b.lastUsedAt !== a.lastUsedAt) return b.lastUsedAt - a.lastUsedAt;
    return b.xp - a.xp;
  });
}

export function upsertSavedAccountRegistry(
  user: UserAccount,
  options: {
    provider?: AccountAuthProvider;
    xp?: number;
    wordsCount?: number;
    levelNumber?: number;
    touchTimestamp?: boolean;
    lastSyncAtMs?: number;
    fromCloud?: boolean;
  } = {},
  storage?: StorageLike | null
): SavedAccountRegistryItem[] {
  const store = resolveStorage(storage);
  if (!store) return [];

  const clean = sanitizeUserAccount(user);
  if (!clean) return loadSavedAccountsRegistry(store);

  const list = loadSavedAccountsRegistry(store);
  const targetKey = normalizeRegistryKey(clean);
  const existing = list.find(
    (item) => normalizeRegistryKey(item) === targetKey || item.id === clean.id
  );

  const nextEntry: SavedAccountRegistryItem = {
    id: clean.id,
    ...(clean.email ? { email: clean.email } : existing?.email ? { email: existing.email } : {}),
    username: clean.username,
    ...(clean.avatarDataUrl ? { avatarDataUrl: clean.avatarDataUrl } : {}),
    provider: options.provider ?? existing?.provider ?? 'email',
    xp: options.xp ?? existing?.xp ?? 0,
    wordsCount: options.wordsCount ?? existing?.wordsCount ?? 0,
    levelNumber: options.levelNumber ?? existing?.levelNumber ?? 1,
    lastUsedAt: options.touchTimestamp === false && existing ? existing.lastUsedAt : Date.now(),
    ...(options.lastSyncAtMs !== undefined
      ? { lastSyncAtMs: options.lastSyncAtMs }
      : existing?.lastSyncAtMs !== undefined
        ? { lastSyncAtMs: existing.lastSyncAtMs }
        : {}),
    ...(options.fromCloud !== undefined
      ? { fromCloud: options.fromCloud }
      : existing?.fromCloud !== undefined
        ? { fromCloud: existing.fromCloud }
        : {}),
  };

  const filtered = list.filter(
    (item) => normalizeRegistryKey(item) !== targetKey && item.id !== clean.id
  );
  const nextList = [nextEntry, ...filtered].slice(0, 50);
  try {
    store.setItem(SAVED_ACCOUNTS_REGISTRY_KEY, JSON.stringify(nextList));
  } catch {
    // ignore quota errors
  }
  return nextList;
}

export function mergeCloudAccountsIntoRegistry(
  cloudAccounts: Array<{
    uid?: string;
    email: string;
    username: string;
    avatarDataUrl?: string;
    xp: number;
    wordsCount: number;
    levelNumber: number;
    lastSyncAtMs?: number;
  }>,
  storage?: StorageLike | null
): SavedAccountRegistryItem[] {
  const store = resolveStorage(storage);
  if (!store) return [];

  const existingList = loadSavedAccountsRegistry(store);
  const byKey = new Map<string, SavedAccountRegistryItem>();
  for (const item of existingList) {
    byKey.set(normalizeRegistryKey(item), item);
  }

  for (const cloud of cloudAccounts) {
    const cleanEmail = cloud.email.trim().toLowerCase();
    if (!cleanEmail) continue;
    const prev = byKey.get(cleanEmail);
    byKey.set(cleanEmail, {
      id: cloud.uid || prev?.id || cleanEmail,
      email: cleanEmail,
      username: cloud.username || prev?.username || cleanEmail.split('@')[0] || 'متعلم',
      ...(cloud.avatarDataUrl
        ? { avatarDataUrl: cloud.avatarDataUrl }
        : prev?.avatarDataUrl
          ? { avatarDataUrl: prev.avatarDataUrl }
          : {}),
      provider: 'google',
      xp: Number.isFinite(cloud.xp) ? cloud.xp : prev?.xp ?? 0,
      wordsCount: Number.isFinite(cloud.wordsCount) ? cloud.wordsCount : prev?.wordsCount ?? 0,
      levelNumber: Number.isFinite(cloud.levelNumber) ? cloud.levelNumber : prev?.levelNumber ?? 1,
      lastUsedAt: prev?.lastUsedAt ?? 0,
      ...(cloud.lastSyncAtMs !== undefined
        ? { lastSyncAtMs: cloud.lastSyncAtMs }
        : prev?.lastSyncAtMs !== undefined
          ? { lastSyncAtMs: prev.lastSyncAtMs }
          : {}),
      fromCloud: true,
    });
  }

  const nextList = Array.from(byKey.values())
    .sort((a, b) => {
      const aUsed = a.lastUsedAt > 0 ? 1 : 0;
      const bUsed = b.lastUsedAt > 0 ? 1 : 0;
      if (aUsed !== bUsed) return bUsed - aUsed;
      if (b.lastUsedAt !== a.lastUsedAt) return b.lastUsedAt - a.lastUsedAt;
      return b.xp - a.xp;
    })
    .slice(0, 50);

  try {
    store.setItem(SAVED_ACCOUNTS_REGISTRY_KEY, JSON.stringify(nextList));
  } catch {
    // ignore quota errors
  }
  return nextList;
}

export function removeSavedAccountFromRegistry(
  identifierOrId: string,
  storage?: StorageLike | null
): SavedAccountRegistryItem[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  const norm = identifierOrId.trim().toLowerCase();
  const nextList = loadSavedAccountsRegistry(store).filter(
    (item) => item.id.toLowerCase() !== norm && (item.email || '').toLowerCase() !== norm
  );
  try {
    store.setItem(SAVED_ACCOUNTS_REGISTRY_KEY, JSON.stringify(nextList));
  } catch {
    // ignore
  }
  return nextList;
}
