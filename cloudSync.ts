import {
  User as FirebaseUser,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  deleteUser,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  deleteDoc,
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider } from '../firebase';
import {
  DailyChallengeProgress,
  LeaderboardEntry,
  SavedSourceFile,
  SyncedUserData,
  UserAccount,
  VocabWord,
  VoiceName,
} from '../types/vocab';
import { OperationType, handleFirestoreError } from './firestoreErrors';
import { computeStudyLevelStats } from './studyLevel';

const CLOUD_LEADERBOARD_CACHE_KEY = 'mufradat_cloud_leaderboard_cache_v1';
const VALID_VOICES: VoiceName[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];

export interface CloudUserProfileRecord {
  user: UserAccount;
  data: SyncedUserData;
  updatedAtMs: number;
  lastSyncAtMs: number;
}

export interface CloudUserSummary {
  id: string;
  uid: string;
  email: string;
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

export function normalizeEmailDocId(email: string): string {
  return email.trim().toLowerCase();
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        clean[key] = stripUndefinedDeep(val);
      }
    }
    return clean as T;
  }
  return value;
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

function clampInt(val: unknown, min: number, max: number, fallback = min): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeAvatarForCloud(avatarDataUrl?: string): string | undefined {
  if (typeof avatarDataUrl !== 'string') return undefined;
  const trimmed = avatarDataUrl.trim();
  if (!trimmed || trimmed.length > 60000) return undefined;
  return trimmed;
}

/**
 * Strips any audio blobs/recordings or built-in dictionary bloat; keeps only lightweight
 * user-saved custom flashcards suitable for Firestore persistence.
 */
function sanitizeWordForCloud(raw: VocabWord, index: number): VocabWord {
  const now = Date.now();
  const base: VocabWord = {
    id: clampString(raw.id, 120, `w-${now}-${index}`),
    word: clampString(raw.word, 160, 'word'),
    arabicMeaning: clampString(raw.arabicMeaning, 300, 'معنى'),
    partOfSpeech: raw.partOfSpeech || 'other',
    phonetic: typeof raw.phonetic === 'string' ? raw.phonetic.slice(0, 120) : '',
    exampleEn: typeof raw.exampleEn === 'string' ? raw.exampleEn.slice(0, 600) : '',
    exampleAr: typeof raw.exampleAr === 'string' ? raw.exampleAr.slice(0, 600) : '',
    level: raw.level || 'beginner',
    deck: clampString(raw.deck, 100, 'قائمة كلماتي'),
    status: raw.status === 'mastered' ? 'mastered' : 'learning',
    reviewCount: clampInt(raw.reviewCount, 0, 100000, 0),
    correctCount: clampInt(raw.correctCount, 0, 100000, 0),
    createdAt:
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
  };

  if (typeof raw.phoneticUs === 'string' && raw.phoneticUs) {
    base.phoneticUs = raw.phoneticUs.slice(0, 120);
  }
  if (typeof raw.phoneticUk === 'string' && raw.phoneticUk) {
    base.phoneticUk = raw.phoneticUk.slice(0, 120);
  }
  if (typeof raw.spellingUk === 'string' && raw.spellingUk) {
    base.spellingUk = raw.spellingUk.slice(0, 160);
  }
  if (typeof raw.lastReviewedAt === 'number' && Number.isFinite(raw.lastReviewedAt)) {
    base.lastReviewedAt = raw.lastReviewedAt;
  }
  if (typeof raw.needsRepetition === 'boolean') {
    base.needsRepetition = raw.needsRepetition;
  }
  if (typeof raw.dictationMistakes === 'number' && Number.isFinite(raw.dictationMistakes)) {
    base.dictationMistakes = clampInt(raw.dictationMistakes, 0, 10000, 0);
  }
  if (raw.usageContext && typeof raw.usageContext === 'object') {
    base.usageContext = stripUndefinedDeep(raw.usageContext);
  }

  return stripUndefinedDeep(base);
}

function sanitizeSavedFileForCloud(raw: SavedSourceFile, index: number): SavedSourceFile {
  const now = Date.now();
  const base: SavedSourceFile = {
    id: clampString(raw.id, 120, `file-${now}-${index}`),
    title: clampString(raw.title, 180, 'ملف محفوظ'),
    mode: raw.mode === 'image' || raw.mode === 'file' ? raw.mode : 'text',
    sourceSummary: typeof raw.sourceSummary === 'string' ? raw.sourceSummary.slice(0, 1000) : '',
    wordsCount: clampInt(raw.wordsCount, 0, 100000, 0),
    createdAt:
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
  };

  if (typeof raw.fileSizeBytes === 'number' && Number.isFinite(raw.fileSizeBytes)) {
    base.fileSizeBytes = Math.max(0, Math.round(raw.fileSizeBytes));
  }
  if (typeof raw.preservedLayoutText === 'string' && raw.preservedLayoutText) {
    base.preservedLayoutText = raw.preservedLayoutText.slice(0, 15000);
  }

  return stripUndefinedDeep(base);
}

function sanitizeDailyProgressForCloud(dp?: DailyChallengeProgress): DailyChallengeProgress {
  const completedDates = Array.isArray(dp?.completedDates)
    ? dp!.completedDates
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 20))
        .slice(-400)
    : [];

  return {
    completedDates,
    streak: clampInt(dp?.streak, 0, 10000, 0),
    totalCompleted: clampInt(dp?.totalCompleted, 0, 100000, 0),
  };
}

function extractTimestampMs(val: unknown): number | undefined {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis?: unknown }).toMillis === 'function') {
    try {
      return (val as { toMillis: () => number }).toMillis();
    } catch {
      return undefined;
    }
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return undefined;
}

export function loadCachedCloudLeaderboard(): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(CLOUD_LEADERBOARD_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LeaderboardEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedCloudLeaderboard(entries: LeaderboardEntry[]): void {
  try {
    localStorage.setItem(CLOUD_LEADERBOARD_CACHE_KEY, JSON.stringify(entries.slice(0, 200)));
  } catch {
    // ignore storage quota restrictions
  }
}

/** Removes the signed-in user's cloud profile, leaderboard entry and auth record. */
export async function deleteCloudAccount(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  // The database rules only let verified emails write, so others have no cloud documents.
  if (user.email && user.emailVerified) {
    await deleteDoc(doc(db, 'leaderboard', user.uid));
    await deleteDoc(doc(db, 'users', normalizeEmailDocId(user.email)));
  }
  await deleteUser(user);
}

export async function signInWithGoogleCloud(loginHint?: string): Promise<FirebaseUser> {
  const cleanHint = loginHint?.trim().toLowerCase();
  try {
    googleProvider.setCustomParameters(
      cleanHint
        ? { prompt: 'select_account', login_hint: cleanHint }
        : { prompt: 'select_account' }
    );
    const cred = await signInWithPopup(auth, googleProvider);
    if (!cred.user.email) {
      throw new Error('لم يزود حساب Google بعنوان بريد إلكتروني صالح.');
    }
    return cred.user;
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err) {
      const code = String((err as { code?: unknown }).code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        throw new Error('تم إلغاء نافذة تسجيل الدخول عبر Google.');
      }
      if (code === 'auth/popup-blocked') {
        throw new Error('حظر المتصفح النافذة المنبثقة لتسجيل الدخول. يرجى السماح بها والمحاولة مجدداً.');
      }
      if (code === 'auth/network-request-failed') {
        throw new Error('تعذر الاتصال بالشبكة لتسجيل الدخول عبر Google.');
      }
    }
    throw err instanceof Error ? err : new Error('تعذر تسجيل الدخول عبر حساب Google.');
  } finally {
    if (cleanHint) {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
    }
  }
}

export async function signOutCloud(): Promise<void> {
  try {
    if (auth.currentUser) {
      await signOut(auth);
    }
  } catch {
    // ignore sign-out error cleanly
  }
}

export interface FirebaseEmailLinkResult {
  user: FirebaseUser | null;
  verificationEmailSent: boolean;
  operationNotAllowed?: boolean;
  error?: string;
}

export function mapFirebaseAuthErrorToArabic(err: unknown): {
  message: string;
  code: string;
  operationNotAllowed: boolean;
} {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      operationNotAllowed: true,
      message:
        'ميزة التسجيل بالبريد وكلمة المرور غير مفعّلة بعد في إعدادات Firebase Authentication. فعّل خيار Email/Password من Firebase Console (Authentication → Sign-in method) لربط جميع حسابات البريد تلقائياً، أو استخدم زر Google للمزامنة الفورية.',
    };
  }
  if (code === 'auth/email-already-in-use') {
    return {
      code,
      operationNotAllowed: false,
      message: 'هذا البريد الإلكتروني مسجل مسبقاً في السحابة بكلمة مرور مختلفة.',
    };
  }
  if (code === 'auth/weak-password') {
    return {
      code,
      operationNotAllowed: false,
      message: 'يجب أن تتكون كلمة المرور من 6 أحرف أو أرقام على الأقل للربط مع سحابة Firebase.',
    };
  }
  if (
    code === 'auth/wrong-password' ||
    code === 'auth/invalid-credential' ||
    code === 'auth/user-not-found'
  ) {
    return {
      code,
      operationNotAllowed: false,
      message: 'البريد الإلكتروني أو كلمة المرور غير مطابقة لحساب السحابة في Firebase.',
    };
  }
  if (code === 'auth/invalid-email') {
    return {
      code,
      operationNotAllowed: false,
      message: 'صيغة البريد الإلكتروني غير صالحة.',
    };
  }
  if (code === 'auth/too-many-requests') {
    return {
      code,
      operationNotAllowed: false,
      message: 'تم إرسال عدة طلبات متتالية. يرجى الانتظار دقيقة ثم المحاولة مجدداً.',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code,
      operationNotAllowed: false,
      message: 'تعذر الاتصال بخدمة Firebase عبر الشبكة. تحقق من الاتصال بالإنترنت.',
    };
  }

  return {
    code,
    operationNotAllowed: false,
    message: err instanceof Error ? err.message : 'تعذر ربط الحساب بسحابة Firebase حالياً.',
  };
}

export async function linkOrSignInWithEmailCloud(params: {
  email: string;
  password: string;
  mode: 'register' | 'login';
  displayName?: string;
  createIfMissingOnLogin?: boolean;
}): Promise<FirebaseEmailLinkResult> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return {
      user: null,
      verificationEmailSent: false,
      error: 'يرجى إدخال بريد إلكتروني صحيح.',
    };
  }
  if (params.password.length < 6) {
    return {
      user: null,
      verificationEmailSent: false,
      error:
        'يتطلب الربط السحابي في Firebase كلمة مرور من 6 أحرف أو أرقام على الأقل (أو استخدم المزامنة عبر Google).',
    };
  }

  const fallbackName =
    params.displayName?.trim() || cleanEmail.split('@')[0] || 'متعلم';

  try {
    let fbUser: FirebaseUser;

    if (params.mode === 'register') {
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
        fbUser = cred.user;
        if (!fbUser.displayName && fallbackName) {
          await updateProfile(fbUser, { displayName: fallbackName }).catch(() => undefined);
        }
      } catch (regErr) {
        const regMapped = mapFirebaseAuthErrorToArabic(regErr);
        if (regMapped.code === 'auth/email-already-in-use') {
          const signCred = await signInWithEmailAndPassword(auth, cleanEmail, params.password);
          fbUser = signCred.user;
        } else {
          throw regErr;
        }
      }
    } else {
      try {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, params.password);
        fbUser = cred.user;
      } catch (loginErr) {
        const loginMapped = mapFirebaseAuthErrorToArabic(loginErr);
        if (
          params.createIfMissingOnLogin &&
          (loginMapped.code === 'auth/user-not-found' ||
            loginMapped.code === 'auth/invalid-credential')
        ) {
          try {
            const createCred = await createUserWithEmailAndPassword(
              auth,
              cleanEmail,
              params.password
            );
            fbUser = createCred.user;
            if (!fbUser.displayName && fallbackName) {
              await updateProfile(fbUser, { displayName: fallbackName }).catch(() => undefined);
            }
          } catch (createErr) {
            const createMapped = mapFirebaseAuthErrorToArabic(createErr);
            if (createMapped.code === 'auth/email-already-in-use') {
              return {
                user: null,
                verificationEmailSent: false,
                error:
                  'هذا البريد مسجل مسبقاً في السحابة بكلمة مرور أخرى أو عبر Google. يمكنك المزامنة مباشرة عبر زر Google.',
              };
            }
            throw createErr;
          }
        } else {
          throw loginErr;
        }
      }
    }

    return {
      user: fbUser,
      verificationEmailSent: false,
    };
  } catch (err) {
    const mapped = mapFirebaseAuthErrorToArabic(err);
    return {
      user: null,
      verificationEmailSent: false,
      operationNotAllowed: mapped.operationNotAllowed,
      error: mapped.message,
    };
  }
}

export async function reloadVerifiedFirebaseUser(): Promise<FirebaseUser | null> {
  const current = auth.currentUser;
  if (!current) return null;
  await current.reload();
  await current.getIdToken(true);
  return auth.currentUser;
}

export async function sendPasswordResetEmailCloud(
  email: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' };
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return { ok: true };
  } catch (err) {
    const mapped = mapFirebaseAuthErrorToArabic(err);
    return { ok: false, error: mapped.message };
  }
}

export function firebaseUserToAccount(
  firebaseUser: FirebaseUser,
  override?: { username?: string; avatarDataUrl?: string; createdAt?: number }
): UserAccount {
  const cleanEmail = (firebaseUser.email || '').trim().toLowerCase();
  const fallbackName =
    firebaseUser.displayName?.trim() ||
    (cleanEmail ? cleanEmail.split('@')[0] : '') ||
    'متعلم';
  const username = clampString(override?.username || fallbackName, 50, fallbackName);
  const avatarDataUrl = sanitizeAvatarForCloud(
    override?.avatarDataUrl ?? firebaseUser.photoURL ?? undefined
  );

  return {
    id: firebaseUser.uid,
    ...(cleanEmail ? { email: cleanEmail } : {}),
    username,
    ...(avatarDataUrl ? { avatarDataUrl } : {}),
    createdAt:
      typeof override?.createdAt === 'number' && Number.isFinite(override.createdAt)
        ? override.createdAt
        : Date.now(),
  };
}

function mapUserDocSnapToRecord(
  docId: string,
  raw: Record<string, unknown>,
  firebaseUser?: FirebaseUser | null
): CloudUserProfileRecord {
  const email =
    typeof raw.email === 'string' && raw.email.trim()
      ? normalizeEmailDocId(raw.email)
      : normalizeEmailDocId(docId);
  const uid =
    typeof raw.uid === 'string' && raw.uid.trim()
      ? raw.uid.trim()
      : firebaseUser?.uid || email;

  const rawVoice = typeof raw.selectedVoice === 'string' ? raw.selectedVoice : 'Kore';
  const selectedVoice: VoiceName = VALID_VOICES.includes(rawVoice as VoiceName)
    ? (rawVoice as VoiceName)
    : 'Kore';

  const createdAtVal = extractTimestampMs(raw.createdAt) ?? Date.now();
  const updatedAtVal = extractTimestampMs(raw.updatedAt) ?? createdAtVal;
  const lastSyncAtVal = extractTimestampMs(raw.lastSyncAt) ?? updatedAtVal;

  const fallbackName =
    firebaseUser?.displayName?.trim() ||
    (email ? email.split('@')[0] : '') ||
    'متعلم';
  const username = clampString(raw.username, 50, fallbackName);
  const avatarDataUrl = sanitizeAvatarForCloud(
    typeof raw.avatarDataUrl === 'string'
      ? raw.avatarDataUrl
      : firebaseUser?.photoURL ?? undefined
  );

  const user: UserAccount = {
    id: uid,
    ...(email ? { email } : {}),
    username,
    ...(avatarDataUrl ? { avatarDataUrl } : {}),
    createdAt: createdAtVal,
  };

  const words = Array.isArray(raw.words) ? (raw.words as VocabWord[]) : [];
  const savedFiles = Array.isArray(raw.savedFiles)
    ? (raw.savedFiles as SavedSourceFile[])
    : [];
  const dailyProgress = sanitizeDailyProgressForCloud(
    raw.dailyProgress as DailyChallengeProgress | undefined
  );

  return {
    user,
    data: {
      words,
      savedFiles,
      selectedVoice,
      dailyProgress,
    },
    updatedAtMs: updatedAtVal,
    lastSyncAtMs: lastSyncAtVal,
  };
}

/**
 * Fetches a user document from Firestore `users/{email.trim().toLowerCase()}`.
 * Throws structured Firestore errors instead of swallowing failures silently.
 */
export async function fetchCloudUserProfileByEmail(
  email: string,
  firebaseUser?: FirebaseUser | null
): Promise<CloudUserProfileRecord | null> {
  const emailKey = normalizeEmailDocId(email);
  if (!emailKey || !emailKey.includes('@')) return null;

  const path = `users/${emailKey}`;
  try {
    const snap = await getDoc(doc(db, 'users', emailKey));
    if (!snap.exists()) return null;
    return mapUserDocSnapToRecord(snap.id, snap.data() as Record<string, unknown>, firebaseUser);
  } catch (err) {
    return handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchCloudUserProfile(
  firebaseUser: FirebaseUser
): Promise<CloudUserProfileRecord | null> {
  const email = firebaseUser.email ? normalizeEmailDocId(firebaseUser.email) : '';
  if (!email) return null;
  return fetchCloudUserProfileByEmail(email, firebaseUser);
}

/**
 * Real-time listener on `users/{email}` so changes saved under this email
 * from any browser, device, or installed PWA sync immediately without re-login.
 */
export function subscribeCloudUserProfileByEmail(
  email: string,
  firebaseUser: FirebaseUser | null | undefined,
  onRecord: (record: CloudUserProfileRecord) => void,
  onError?: (err: unknown) => void
): () => void {
  const emailKey = normalizeEmailDocId(email);
  if (!emailKey || !emailKey.includes('@')) {
    return () => undefined;
  }
  const path = `users/${emailKey}`;
  const userRef = doc(db, 'users', emailKey);
  return onSnapshot(
    userRef,
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (!snap.exists()) return;
      onRecord(
        mapUserDocSnapToRecord(
          snap.id,
          snap.data() as Record<string, unknown>,
          firebaseUser
        )
      );
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }
  );
}

export async function syncAccountAndLeaderboardToCloud(
  firebaseUser: FirebaseUser,
  account: Pick<UserAccount, 'username' | 'avatarDataUrl'>,
  data: SyncedUserData
): Promise<{ synced: boolean; offline?: boolean; error?: string; lastSyncAtMs?: number }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      synced: false,
      offline: true,
      error: 'أنت غير متصل بالإنترنت حالياً. سيتم تعليق المزامنة السحابية حتى يعود الاتصال.',
    };
  }
  if (!firebaseUser.email) {
    return {
      synced: false,
    };
  }

  const emailKey = normalizeEmailDocId(firebaseUser.email);
  const uid = firebaseUser.uid;
  const userPath = `users/${emailKey}`;
  const userRef = doc(db, 'users', emailKey);
  const lbRef = doc(db, 'leaderboard', uid);

  try {
    const [existingUserSnap, existingLbSnap] = await Promise.all([
      getDoc(userRef),
      getDoc(lbRef),
    ]);

    const rawWords = Array.isArray(data.words) ? data.words : [];
    const cleanWords = rawWords
      .filter((w) => w && typeof w.word === 'string' && w.word.trim().length > 0)
      .slice(0, 2500)
      .map(sanitizeWordForCloud);
    const cleanFiles = (Array.isArray(data.savedFiles) ? data.savedFiles : [])
      .slice(0, 100)
      .map(sanitizeSavedFileForCloud);
    const cleanDaily = sanitizeDailyProgressForCloud(data.dailyProgress);
    const cleanVoice: VoiceName = VALID_VOICES.includes(data.selectedVoice)
      ? data.selectedVoice
      : 'Kore';

    const cleanUsername = clampString(
      account.username,
      50,
      firebaseUser.displayName?.trim() || emailKey.split('@')[0] || 'متعلم'
    );
    const cleanAvatar = sanitizeAvatarForCloud(
      account.avatarDataUrl ?? firebaseUser.photoURL ?? undefined
    );

    const computed = computeStudyLevelStats(cleanWords, cleanDaily);
    const wordsCount = clampInt(cleanWords.length, 0, 2500, 0);
    const masteredCount = clampInt(computed.masteredCount, 0, wordsCount, 0);
    const totalReviews = clampInt(computed.totalReviews, 0, 1000000, 0);
    const streak = clampInt(computed.streak, 0, 10000, 0);
    const xp = clampInt(computed.xp, 0, 50000000, 0);
    const levelNumber = clampInt(computed.levelNumber, 1, 5000, 1);
    const levelTitleAr = clampString(computed.levelTitleAr, 50, 'مبتدئ طموح');

    const existingUserCreatedAt = existingUserSnap.exists()
      ? existingUserSnap.data()?.createdAt
      : null;
    const existingLbCreatedAt = existingLbSnap.exists()
      ? existingLbSnap.data()?.createdAt
      : null;

    const userPayload: Record<string, unknown> = {
      uid,
      email: emailKey,
      username: cleanUsername,
      xp,
      levelNumber,
      levelTitleAr,
      wordsCount,
      masteredCount,
      totalReviews,
      streak,
      selectedVoice: cleanVoice,
      words: cleanWords,
      savedFiles: cleanFiles,
      dailyProgress: cleanDaily,
      lastSyncAt: serverTimestamp(),
      createdAt: existingUserCreatedAt instanceof Timestamp ? existingUserCreatedAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanAvatar) {
      userPayload.avatarDataUrl = cleanAvatar;
    }

    const lbPayload: Record<string, unknown> = {
      uid,
      username: cleanUsername,
      xp,
      levelNumber,
      levelTitleAr,
      wordsCount,
      masteredCount,
      totalReviews,
      streak,
      createdAt: existingLbCreatedAt instanceof Timestamp ? existingLbCreatedAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanAvatar) {
      lbPayload.avatarDataUrl = cleanAvatar;
    }

    const batch = writeBatch(db);
    batch.set(userRef, userPayload);
    batch.set(lbRef, lbPayload);
    await batch.commit();

    return { synced: true, lastSyncAtMs: Date.now() };
  } catch (err) {
    return handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

function mapCloudUserDoc(docSnap: { id: string; data: () => unknown }): CloudUserSummary {
  const d = docSnap.data() as Record<string, unknown>;
  const email =
    typeof d.email === 'string' && d.email.trim()
      ? normalizeEmailDocId(d.email)
      : normalizeEmailDocId(docSnap.id);
  const uid = typeof d.uid === 'string' && d.uid.trim() ? d.uid.trim() : email;
  const wordsArr = Array.isArray(d.words) ? d.words : null;
  const wordsCount =
    typeof d.wordsCount === 'number'
      ? d.wordsCount
      : wordsArr
        ? wordsArr.length
        : 0;
  const masteredCount = typeof d.masteredCount === 'number' ? d.masteredCount : 0;
  const totalReviews = typeof d.totalReviews === 'number' ? d.totalReviews : 0;
  const streak = typeof d.streak === 'number' ? d.streak : 0;
  const xp = typeof d.xp === 'number' ? d.xp : 0;
  const levelNumber = typeof d.levelNumber === 'number' ? d.levelNumber : Math.max(1, Math.floor(xp / 100) + 1);
  const levelTitleAr =
    typeof d.levelTitleAr === 'string' && d.levelTitleAr ? d.levelTitleAr : 'مبتدئ طموح';
  const lastSyncAtMs =
    extractTimestampMs(d.lastSyncAt) ?? extractTimestampMs(d.updatedAt);

  return {
    id: uid,
    uid,
    email,
    username:
      typeof d.username === 'string' && d.username.trim()
        ? d.username.trim()
        : email.split('@')[0] || 'متعلم',
    ...(typeof d.avatarDataUrl === 'string' && d.avatarDataUrl
      ? { avatarDataUrl: d.avatarDataUrl }
      : {}),
    xp,
    levelNumber,
    levelTitleAr,
    wordsCount,
    masteredCount,
    totalReviews,
    streak,
    ...(lastSyncAtMs !== undefined ? { lastSyncAtMs } : {}),
  };
}

export function cloudUsersToLeaderboardEntries(users: CloudUserSummary[]): LeaderboardEntry[] {
  return [...users]
    .sort((a, b) => {
      if (b.xp !== a.xp) return b.xp - a.xp;
      if (b.wordsCount !== a.wordsCount) return b.wordsCount - a.wordsCount;
      return b.masteredCount - a.masteredCount;
    })
    .map((u, idx) => ({
      rank: idx + 1,
      id: u.uid || u.id,
      email: u.email,
      username: u.username,
      ...(u.avatarDataUrl ? { avatarDataUrl: u.avatarDataUrl } : {}),
      xp: u.xp,
      levelNumber: u.levelNumber,
      levelTitleAr: u.levelTitleAr,
      wordsCount: u.wordsCount,
      masteredCount: u.masteredCount,
      totalReviews: u.totalReviews,
      streak: u.streak,
      ...(u.lastSyncAtMs !== undefined ? { lastSyncAtMs: u.lastSyncAtMs } : {}),
    }));
}

/**
 * Queries public leaderboard summaries (`xp >= 0`) from Firestore `leaderboard` collection.
 * Never queries private `/users` PII collection.
 */
export async function fetchAllCloudUsers(maxEntries = 500): Promise<CloudUserSummary[]> {
  const safeLimit = Math.min(500, Math.max(1, maxEntries));
  const entries = await fetchCloudLeaderboardEntries(safeLimit);
  return entries.map((e) => ({
    id: e.id,
    uid: e.id,
    email: e.email || '',
    username: e.username,
    ...(e.avatarDataUrl ? { avatarDataUrl: e.avatarDataUrl } : {}),
    xp: e.xp,
    levelNumber: e.levelNumber,
    levelTitleAr: e.levelTitleAr,
    wordsCount: e.wordsCount,
    masteredCount: e.masteredCount,
    totalReviews: e.totalReviews,
    streak: e.streak,
    ...(e.lastSyncAtMs !== undefined ? { lastSyncAtMs: e.lastSyncAtMs } : {}),
  }));
}

export function subscribeCloudUsers(
  onUsers: (users: CloudUserSummary[]) => void,
  onError?: (err: unknown) => void,
  maxEntries = 500
): () => void {
  const safeLimit = Math.min(500, Math.max(1, maxEntries));
  return subscribeCloudLeaderboard(
    (entries) => {
      onUsers(
        entries.map((e) => ({
          id: e.id,
          uid: e.id,
          email: e.email || '',
          username: e.username,
          ...(e.avatarDataUrl ? { avatarDataUrl: e.avatarDataUrl } : {}),
          xp: e.xp,
          levelNumber: e.levelNumber,
          levelTitleAr: e.levelTitleAr,
          wordsCount: e.wordsCount,
          masteredCount: e.masteredCount,
          totalReviews: e.totalReviews,
          streak: e.streak,
          ...(e.lastSyncAtMs !== undefined ? { lastSyncAtMs: e.lastSyncAtMs } : {}),
        }))
      );
    },
    onError,
    safeLimit
  );
}

function mapLeaderboardDoc(docSnap: { id: string; data: () => unknown }, idx: number): LeaderboardEntry {
  const d = docSnap.data() as Record<string, unknown>;
  return {
    rank: idx + 1,
    id: typeof d.uid === 'string' && d.uid ? d.uid : docSnap.id,
    username: typeof d.username === 'string' && d.username ? d.username : 'متعلم',
    ...(typeof d.avatarDataUrl === 'string' && d.avatarDataUrl
      ? { avatarDataUrl: d.avatarDataUrl }
      : {}),
    xp: typeof d.xp === 'number' ? d.xp : 0,
    levelNumber: typeof d.levelNumber === 'number' ? d.levelNumber : 1,
    levelTitleAr:
      typeof d.levelTitleAr === 'string' && d.levelTitleAr ? d.levelTitleAr : 'مبتدئ طموح',
    wordsCount: typeof d.wordsCount === 'number' ? d.wordsCount : 0,
    masteredCount: typeof d.masteredCount === 'number' ? d.masteredCount : 0,
    totalReviews: typeof d.totalReviews === 'number' ? d.totalReviews : 0,
    streak: typeof d.streak === 'number' ? d.streak : 0,
  };
}

export async function fetchCloudLeaderboardEntries(maxEntries = 500): Promise<LeaderboardEntry[]> {
  const safeLimit = Math.min(500, Math.max(1, maxEntries));
  try {
    const q = query(
      collection(db, 'leaderboard'),
      where('xp', '>=', 0),
      orderBy('xp', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(q);
    const entries = snapshot.docs.map((docSnap, idx) => mapLeaderboardDoc(docSnap, idx));
    if (entries.length > 0) {
      saveCachedCloudLeaderboard(entries);
    }
    return entries;
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || '').toLowerCase()
        : '';
    const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
    if (
      code === 'unavailable' ||
      msg.includes('unavailable') ||
      msg.includes('the client is offline') ||
      msg.includes('could not reach cloud firestore backend')
    ) {
      return loadCachedCloudLeaderboard();
    }
    return handleFirestoreError(err, OperationType.LIST, 'leaderboard');
  }
}

export function subscribeCloudLeaderboard(
  onEntries: (entries: LeaderboardEntry[]) => void,
  onError?: (err: unknown) => void,
  maxEntries = 500
): () => void {
  const safeLimit = Math.min(500, Math.max(1, maxEntries));
  const lbQuery = query(
    collection(db, 'leaderboard'),
    where('xp', '>=', 0),
    orderBy('xp', 'desc'),
    limit(safeLimit)
  );
  return onSnapshot(
    lbQuery,
    (snapshot) => {
      const entries = snapshot.docs.map((docSnap, idx) => mapLeaderboardDoc(docSnap, idx));
      if (entries.length > 0) {
        saveCachedCloudLeaderboard(entries);
      }
      onEntries(entries);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, 'leaderboard');
      }
    }
  );
}
