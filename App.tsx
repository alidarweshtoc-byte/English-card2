import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Bell, Loader2, RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import { User as FirebaseUser, onAuthStateChanged } from 'firebase/auth';
import {
  AppTab,
  ChatMessage,
  ChatMode,
  DailyChallengeProgress,
  DirectChatPeer,
  EnglishStory,
  ExtractedWordCandidate,
  PodcastArticle,
  PracticeSubTab,
  ReminderSettings,
  SavedCustomPodcastItem,
  SavedSourceFile,
  SharedVocabWord,
  SyncedUserData,
  ThemeMode,
  UserAccount,
  VocabWord,
  VoiceName,
} from './types/vocab';
import { Header } from './components/Header';
import { ExtractorView } from './components/ExtractorView';
import { OfflineIndicator } from './components/PWAInstallBanner';
import { auth, verifyFirestoreConnection } from './firebase';
import {
  fetchCloudLeaderboardEntries,
  fetchCloudUserProfile,
  fetchCloudUserProfileByEmail,
  firebaseUserToAccount,
  linkOrSignInWithEmailCloud,
  loadCachedCloudLeaderboard,
  sendPasswordResetEmailCloud,
  signInWithGoogleCloud,
  deleteCloudAccount,
  signOutCloud,
  subscribeCloudUserProfileByEmail,
  syncAccountAndLeaderboardToCloud,
} from './utils/cloudSync';
import { formatFirestoreErrorForUi } from './utils/firestoreErrors';
import { subscribeUserDirectChats } from './utils/directMessaging';
import {
  AUTO_COLOR_STORAGE_KEY,
  GUEST_PROFILE_STORAGE_KEY,
  GuestProfile,
  REMINDER_STORAGE_KEY,
  THEME_STORAGE_KEY,
  computeStudyLevelStats,
  loadGuestProfile,
  loadInitialAutoColor,
  loadInitialReminderSettings,
  loadInitialTheme,
} from './utils/studyLevel';
import appIconUrl from './assets/images/english_card_icon_1795418458246.jpg';
import {
  DAILY_STORAGE_KEY,
  InitialAccountSessionState,
  LAST_LOGIN_EMAIL_KEY,
  SAVED_CUSTOM_PODCASTS_STORAGE_KEY,
  SAVED_FILES_STORAGE_KEY,
  SAVED_PODCASTS_STORAGE_KEY,
  SAVED_STORIES_STORAGE_KEY,
  STORAGE_KEY,
  SavedAccountRegistryItem,
  VOICE_STORAGE_KEY,
  getEmailStorageKey,
  hasPendingAccountSync,
  hasPendingProfileSync,
  loadActiveAccountFromStorage,
  loadEmailLocalData,
  loadGuestDailyProgress,
  loadGuestSavedCustomPodcasts,
  loadGuestSavedFiles,
  loadGuestSavedPodcasts,
  loadGuestSavedStories,
  loadGuestVoice,
  loadGuestWords,
  loadSavedAccountsRegistry,
  resolveInitialSessionState,
  saveActiveAccountToStorage,
  saveEmailLocalData,
  setPendingAccountSync,
  setPendingProfileSync,
  upsertSavedAccountRegistry,
} from './utils/accountStorage';
import { stopCurrentSpeech } from './utils/audioPlayer';

const loadDictionaryTranslatorView = () =>
  import('./components/DictionaryTranslatorView').then((m) => ({
    default: m.DictionaryTranslatorView,
  }));
const loadWordListView = () =>
  import('./components/WordListView').then((m) => ({ default: m.WordListView }));
const loadSharedWordsView = () =>
  import('./components/SharedWordsView').then((m) => ({ default: m.SharedWordsView }));
const loadFlashcardsView = () =>
  import('./components/FlashcardsView').then((m) => ({ default: m.FlashcardsView }));
const loadPracticeHubView = () =>
  import('./components/PracticeHubView').then((m) => ({ default: m.PracticeHubView }));
const loadGrammarView = () =>
  import('./components/GrammarView').then((m) => ({ default: m.GrammarView }));
const loadAccountModal = () =>
  import('./components/AccountModal').then((m) => ({ default: m.AccountModal }));
const loadSettingsModal = () =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }));
const loadDirectMessagingView = () =>
  import('./components/DirectMessagingView').then((m) => ({ default: m.DirectMessagingView }));

const DictionaryTranslatorView = lazy(loadDictionaryTranslatorView);
const WordListView = lazy(loadWordListView);
const SharedWordsView = lazy(loadSharedWordsView);
const FlashcardsView = lazy(loadFlashcardsView);
const PracticeHubView = lazy(loadPracticeHubView);
const GrammarView = lazy(loadGrammarView);
const AccountModal = lazy(loadAccountModal);
const SettingsModal = lazy(loadSettingsModal);
const DirectMessagingView = lazy(loadDirectMessagingView);

function prefetchTabChunk(tab: AppTab) {
  switch (tab) {
    case 'dictionary':
      void loadDictionaryTranslatorView();
      break;
    case 'list':
      void loadWordListView();
      break;
    case 'shared':
      void loadSharedWordsView();
      break;
    case 'flashcards':
      void loadFlashcardsView();
      break;
    case 'practice':
      void loadPracticeHubView();
      break;
    case 'grammar':
      void loadGrammarView();
      break;
    default:
      break;
  }
}

function ViewLoadingFallback() {
  return (
    <div className="mx-auto flex min-h-[45vh] max-w-[1200px] items-center justify-center px-4 py-12">
      <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-3 text-sm font-semibold text-slate-700 dark:text-slate-200 shadow-xs">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-sky-400" />
        <span>جارٍ الفتح بسرعة...</span>
      </div>
    </div>
  );
}

export default function App() {
  const initialSessionRef = useRef<InitialAccountSessionState | null>(null);
  if (initialSessionRef.current === null) {
    initialSessionRef.current = resolveInitialSessionState();
  }
  const initialSession = initialSessionRef.current;

  const [words, setWords] = useState<VocabWord[]>(() => initialSession.words);
  const [savedFiles, setSavedFiles] = useState<SavedSourceFile[]>(
    () => initialSession.savedFiles
  );
  const [savedPodcasts, setSavedPodcasts] = useState<PodcastArticle[]>(
    () => initialSession.savedPodcasts
  );
  const [savedCustomPodcasts, setSavedCustomPodcasts] = useState<SavedCustomPodcastItem[]>(
    () => initialSession.savedCustomPodcasts
  );
  const [savedStories, setSavedStories] = useState<EnglishStory[]>(
    () => initialSession.savedStories
  );
  const [activeTab, setActiveTab] = useState<AppTab>('extract');
  const [practiceSubTab, setPracticeSubTab] = useState<PracticeSubTab>('daily');

  useEffect(() => {
    stopCurrentSpeech();
  }, [activeTab, practiceSubTab]);
  const [flashcardDeckFilter, setFlashcardDeckFilter] = useState<string>('all');
  const [customFlashcardIds, setCustomFlashcardIds] = useState<string[] | null>(null);
  const [sharedFlashcardWords, setSharedFlashcardWords] = useState<VocabWord[] | null>(null);
  const [selectedVoice, setSelectedVoice] = useState<VoiceName>(
    () => initialSession.selectedVoice
  );
  const [dailyProgress, setDailyProgress] = useState<DailyChallengeProgress>(
    () => initialSession.dailyProgress
  );

  // Community Shared Vocabulary ("كلمات المستخدمين المحفوظة")
  const [sharedWords, setSharedWords] = useState<SharedVocabWord[]>([]);
  const [isLoadingSharedWords, setIsLoadingSharedWords] = useState(false);
  const [isReclassifyingShared, setIsReclassifyingShared] = useState(false);

  // Account session state (restored immediately from localStorage first; token held in React memory)
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => initialSession.user);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountRegistryItem[]>(() =>
    loadSavedAccountsRegistry()
  );
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [accountModalInitialView, setAccountModalInitialView] = useState<'account' | 'leaderboard'>('account');
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [lastCloudSyncAtMs, setLastCloudSyncAtMs] = useState<number | null>(() => {
    if (!initialSession.user) return null;
    const match = loadSavedAccountsRegistry().find(
      (item) =>
        item.id === initialSession.user!.id ||
        (item.email &&
          initialSession.user!.email &&
          item.email.toLowerCase() === initialSession.user!.email.toLowerCase())
    );
    return match?.lastSyncAtMs ?? null;
  });
  const skipNextSyncRef = useRef(false);
  const skipNextCloudSyncRef = useRef(false);
  const hasMountedAccountLocalRef = useRef(false);
  const lastHandledCloudUidRef = useRef<string | null>(null);
  const isHandlingGoogleInteractiveRef = useRef(false);
  const lastCloudSyncAtRef = useRef<number | null>(lastCloudSyncAtMs);
  lastCloudSyncAtRef.current = lastCloudSyncAtMs;

  const isCloudSynced = Boolean(
    firebaseUser &&
      currentUser &&
      (!currentUser.email ||
        !firebaseUser.email ||
        firebaseUser.email.toLowerCase() === currentUser.email.toLowerCase())
  );

  // Theme, Auto-Color Cards, Daily Study Reminders & Guest Profile
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [autoColorCards, setAutoColorCards] = useState<boolean>(loadInitialAutoColor);
  const [reminderSettings, setReminderSettings] = useState<ReminderSettings>(
    loadInitialReminderSettings
  );
  const [guestProfile, setGuestProfile] = useState<GuestProfile>(loadGuestProfile);
  const [activeReminderAlert, setActiveReminderAlert] = useState<{
    title: string;
    body: string;
  } | null>(null);

  // Free AI Tutor Chat state (used strictly inside Practice Hub)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatMode, setChatMode] = useState<ChatMode>('conversation');

  // User-to-User Chat & Voice Drawer state (supports ?room=CODE invite URLs)
  const [initialCommunityRoomId] = useState<string | null>(() => {
    try {
      const code = new URLSearchParams(window.location.search).get('room');
      return code ? code.trim() : null;
    } catch {
      return null;
    }
  });
  const [isCommunityDrawerOpen, setIsCommunityDrawerOpen] = useState<boolean>(() => {
    try {
      return Boolean(new URLSearchParams(window.location.search).get('room'));
    } catch {
      return false;
    }
  });
  const [selectedChatPeer, setSelectedChatPeer] = useState<DirectChatPeer | null>(null);
  const [unreadPeerUids, setUnreadPeerUids] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!isCloudSynced || !firebaseUser) {
      setUnreadPeerUids(new Set());
      return;
    }
    const uid = firebaseUser.uid;
    const unsub = subscribeUserDirectChats(
      uid,
      (threads) => {
        const nextSet = new Set<string>();
        for (const t of threads) {
          if (t.unreadForUid === uid) {
            const peerUid = t.participantA === uid ? t.participantB : t.participantA;
            if (peerUid) nextSet.add(peerUid);
          }
        }
        setUnreadPeerUids(nextSet);
      },
      () => undefined
    );
    return () => unsub();
  }, [isCloudSynced, firebaseUser]);

  // Registered application subscribers count (combines Express server + Firebase Firestore users)
  const [subscribersCount, setSubscribersCount] = useState<number | null>(() => {
    try {
      const cachedRaw = localStorage.getItem('mufradat_subscribers_count_v1');
      if (cachedRaw) {
        const parsed = Number(cachedRaw);
        if (Number.isFinite(parsed) && parsed >= 0) return parsed;
      }
      const cachedLb = loadCachedCloudLeaderboard();
      return cachedLb.length > 0 ? cachedLb.length : null;
    } catch {
      return null;
    }
  });

  const refreshSubscribersCount = useCallback(async () => {
    try {
      const [statsRes, serverLbRes, cloudLbResult] = await Promise.all([
        fetch('/api/stats').catch(() => null),
        fetch('/api/leaderboard').catch(() => null),
        fetchCloudLeaderboardEntries(500).catch(() => null),
      ]);

      let serverStatsCount = 0;
      if (statsRes && statsRes.ok) {
        const payload = (await statsRes.json().catch(() => null)) as { subscribersCount?: number } | null;
        if (typeof payload?.subscribersCount === 'number') {
          serverStatsCount = payload.subscribersCount;
        }
      }

      const uniqueIds = new Set<string>();
      const uniqueEmails = new Set<string>();
      const uniqueHashes = new Set<string>();

      if (serverLbRes && serverLbRes.ok) {
        const lbPayload = (await serverLbRes.json().catch(() => null)) as {
          entries?: Array<{ id?: string; email?: string; emailHash?: string }>;
        } | null;
        if (Array.isArray(lbPayload?.entries)) {
          for (const entry of lbPayload.entries) {
            if (entry?.email) uniqueEmails.add(entry.email.trim().toLowerCase());
            if (entry?.emailHash) uniqueHashes.add(entry.emailHash.trim().toLowerCase());
            if (entry?.id) uniqueIds.add(entry.id);
          }
        }
      }

      if (Array.isArray(cloudLbResult)) {
        setCloudSyncError(null);
        for (const entry of cloudLbResult) {
          if (entry?.email) uniqueEmails.add(entry.email.trim().toLowerCase());
          if (entry?.emailHash) uniqueHashes.add(entry.emailHash.trim().toLowerCase());
          if (entry?.id) uniqueIds.add(entry.id);
        }
      } else {
        const cachedCloud = loadCachedCloudLeaderboard();
        for (const entry of cachedCloud) {
          if (entry?.email) uniqueEmails.add(entry.email.trim().toLowerCase());
          if (entry?.emailHash) uniqueHashes.add(entry.emailHash.trim().toLowerCase());
          if (entry?.id) uniqueIds.add(entry.id);
        }
      }

      const cloudLbCount = Array.isArray(cloudLbResult) ? cloudLbResult.length : 0;
      const totalCount = Math.max(
        uniqueEmails.size,
        uniqueHashes.size,
        uniqueIds.size,
        serverStatsCount,
        cloudLbCount
      );
      if (totalCount > 0 || statsRes?.ok || Array.isArray(cloudLbResult)) {
        setSubscribersCount(totalCount);
        try {
          localStorage.setItem('mufradat_subscribers_count_v1', String(totalCount));
        } catch {
          // ignore
        }
      }
    } catch {
      // Keep cached/server count silently without interrupting visitors
    }
  }, []);

  const fetchSharedWords = () => {
    setIsLoadingSharedWords(true);
    fetch('/api/shared-words')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { words?: SharedVocabWord[] } | null) => {
        if (Array.isArray(payload?.words)) {
          setSharedWords(payload.words);
        }
      })
      .catch(() => {
        // ignore transient shared-words error
      })
      .finally(() => {
        setIsLoadingSharedWords(false);
      });
  };

  const publishSharedWords = async (
    items: Array<
      Pick<
        ExtractedWordCandidate,
        'word' | 'arabicMeaning' | 'partOfSpeech' | 'phonetic' | 'exampleEn' | 'exampleAr' | 'level'
      > & { deck?: string }
    >,
    validateWithAi: boolean
  ): Promise<SharedVocabWord[]> => {
    if (items.length === 0) return [];
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch('/api/shared-words', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ words: items, validateWithAi }),
      });
      if (res.ok) {
        const payload = (await res.json()) as { savedWords?: SharedVocabWord[] };
        fetchSharedWords();
        return Array.isArray(payload.savedWords) ? payload.savedWords : [];
      }
    } catch {
      // keep personal save resilient even if network fails
    }
    return [];
  };

  const handleReclassifySharedWords = async () => {
    if (isReclassifyingShared) return;
    setIsReclassifyingShared(true);
    try {
      const res = await fetch('/api/shared-words/reclassify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (res.ok) {
        const payload = (await res.json()) as { words?: SharedVocabWord[] };
        if (Array.isArray(payload.words)) {
          setSharedWords(payload.words);
        }
      }
    } catch {
      // ignore transient error
    } finally {
      setIsReclassifyingShared(false);
    }
  };

  const syncUserLeaderboardEntryToServer = useCallback(
    async (
      user: UserAccount,
      stats: ReturnType<typeof computeStudyLevelStats>
    ): Promise<void> => {
      try {
        await fetch('/api/leaderboard/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          credentials: 'include',
          body: JSON.stringify({
            id: user.id,
            email: user.email,
            username: user.username,
            avatarDataUrl: user.avatarDataUrl,
            xp: stats.xp,
            levelNumber: stats.levelNumber,
            levelTitleAr: stats.levelTitleAr,
            wordsCount: stats.wordsCount,
            masteredCount: stats.masteredCount,
            totalReviews: stats.totalReviews,
            streak: stats.streak,
          }),
        });
      } catch {
        // ignore transient network error
      }
    },
    []
  );

  // Latest state snapshot ref used to flush pending data right before any silent self-update
  const latestStateRef = useRef({
    currentUser,
    authToken,
    words,
    savedFiles,
    savedPodcasts,
    savedCustomPodcasts,
    savedStories,
    selectedVoice,
    dailyProgress,
  });
  useEffect(() => {
    latestStateRef.current = {
      currentUser,
      authToken,
      words,
      savedFiles,
      savedPodcasts,
      savedCustomPodcasts,
      savedStories,
      selectedVoice,
      dailyProgress,
    };
  }, [
    currentUser,
    authToken,
    words,
    savedFiles,
    savedPodcasts,
    savedCustomPodcasts,
    savedStories,
    selectedVoice,
    dailyProgress,
  ]);

  const ACTIVE_APP_VERSION_KEY = 'mufradat_active_app_version_v1';
  const initialAppVersionRef = useRef<string | null>(null);
  const isApplyingSilentUpdateRef = useRef(false);
  const forceCheckAppUpdateRef = useRef<((opts?: { forceReload?: boolean }) => Promise<boolean>) | null>(null);
  const [isApplyingAppUpdate, setIsApplyingAppUpdate] = useState(false);
  const [manualUpdateReadyVersion, setManualUpdateReadyVersion] = useState<string | null>(null);
  const [activeAppVersion, setActiveAppVersion] = useState<string>(() => {
    if (typeof document === 'undefined') return '';
    return (
      document
        .querySelector('meta[name="english-card-version"]')
        ?.getAttribute('content')
        ?.trim() || ''
    );
  });

  // Automatic background & foreground self-update: checks /api/app-version against the actual
  // <meta name="english-card-version"> embedded in the running HTML, activates waiting SWs,
  // purges stale SW/caches without touching local data or local AI weights, and reloads cleanly.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let disposed = false;
    let deferredUpdateTimer: number | null = null;
    let swRegistration: ServiceWorkerRegistration | null = null;

    // Clean up transient cache-busting query param after reload so shared URLs stay clean
    try {
      const currentUrl = new URL(window.location.href);
      if (currentUrl.searchParams.has('_u')) {
        currentUrl.searchParams.delete('_u');
        window.history.replaceState(null, '', currentUrl.toString());
      }
    } catch {
      // ignore history restrictions
    }

    const loadedMetaVersion =
      document
        .querySelector('meta[name="english-card-version"]')
        ?.getAttribute('content')
        ?.trim() || null;

    if (loadedMetaVersion) {
      initialAppVersionRef.current = loadedMetaVersion;
      setActiveAppVersion(loadedMetaVersion);
      try {
        localStorage.setItem(ACTIVE_APP_VERSION_KEY, loadedMetaVersion);
      } catch {
        // ignore
      }
    }

    const purgeRuntimeAppCachesAndStaleSw = async (unregisterSw: boolean) => {
      try {
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
          for (const reg of regs) {
            try {
              reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
              reg.active?.postMessage({ type: 'PURGE_APP_CACHES' });
            } catch {
              // ignore postMessage errors
            }
          }
          if (unregisterSw) {
            await Promise.all(regs.map((reg) => reg.unregister().catch(() => false)));
          }
        }
      } catch {
        // ignore SW errors
      }

      try {
        if (typeof caches !== 'undefined') {
          const cacheNames = await caches.keys();
          await Promise.all(
            cacheNames
              .filter((name) =>
                /workbox|precache|vite|html|runtime|sw|english-card/i.test(name)
              )
              .map((name) => caches.delete(name).catch(() => false))
          );
        }
      } catch {
        // ignore CacheStorage unavailability
      }
    };

    const flushAndSilentReload = async (
      targetVersion?: string,
      options?: { force?: boolean; unregisterSw?: boolean }
    ) => {
      if (disposed || isApplyingSilentUpdateRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false && !options?.force) {
        return;
      }

      // Avoid interrupting the user mid-keystroke unless manually triggered
      if (!options?.force) {
        const activeEl = document.activeElement;
        const isTyping =
          activeEl instanceof HTMLElement &&
          (activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            activeEl.isContentEditable);
        if (isTyping) {
          if (deferredUpdateTimer === null) {
            deferredUpdateTimer = window.setTimeout(() => {
              deferredUpdateTimer = null;
              void flushAndSilentReload(targetVersion, options);
            }, 3000);
          }
          return;
        }
      }

      // Bounded retry guard to prevent infinite reload loops on sticky proxies
      if (!options?.force) {
        try {
          const attemptKey = 'mufradat_reload_attempt_v2';
          const rawAttempt = sessionStorage.getItem(attemptKey);
          const attemptObj = rawAttempt
            ? (JSON.parse(rawAttempt) as { version?: string; count?: number; at?: number })
            : null;
          const sameTarget =
            attemptObj &&
            attemptObj.version === (targetVersion || 'sw') &&
            Date.now() - (attemptObj.at || 0) < 90_000;
          const prevCount = sameTarget ? attemptObj?.count || 0 : 0;
          if (prevCount >= 2) {
            if (targetVersion) {
              setManualUpdateReadyVersion(targetVersion);
            }
            return;
          }
          sessionStorage.setItem(
            attemptKey,
            JSON.stringify({
              version: targetVersion || 'sw',
              count: prevCount + 1,
              at: Date.now(),
            })
          );
        } catch {
          // ignore sessionStorage restrictions
        }
      }

      isApplyingSilentUpdateRef.current = true;
      setIsApplyingAppUpdate(true);

      try {
        const snap = latestStateRef.current;
        if (snap.currentUser) {
          saveActiveAccountToStorage(snap.currentUser);
          saveEmailLocalData(snap.currentUser, {
            words: snap.words,
            savedFiles: snap.savedFiles,
            savedPodcasts: snap.savedPodcasts,
            savedCustomPodcasts: snap.savedCustomPodcasts,
            savedStories: snap.savedStories,
            selectedVoice: snap.selectedVoice,
            dailyProgress: snap.dailyProgress,
          });
          if (snap.authToken) {
            await fetch('/api/user/data', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                Authorization: `Bearer ${snap.authToken}`,
              },
              credentials: 'include',
              keepalive: true,
              body: JSON.stringify({
                words: snap.words,
                savedFiles: snap.savedFiles,
                savedPodcasts: snap.savedPodcasts,
                savedCustomPodcasts: snap.savedCustomPodcasts,
                savedStories: snap.savedStories,
                selectedVoice: snap.selectedVoice,
                dailyProgress: snap.dailyProgress,
              }),
            }).catch(() => undefined);
          }
        }
      } catch {
        // never block reload on flush error
      }

      await Promise.race([
        purgeRuntimeAppCachesAndStaleSw(Boolean(options?.unregisterSw ?? targetVersion)),
        new Promise((resolve) => window.setTimeout(resolve, 1600)),
      ]);

      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('_u', `${targetVersion || Date.now()}`);
        window.location.replace(nextUrl.toString());
      } catch {
        window.location.reload();
      }
    };

    const checkAppVersion = async (forceReload = false): Promise<boolean> => {
      if (disposed || isApplyingSilentUpdateRef.current) return false;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
      try {
        const res = await fetch(`/api/app-version?t=${Date.now()}`, {
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache, no-store',
            Pragma: 'no-cache',
          },
        });
        if (!res.ok) return false;
        const payload = (await res.json()) as { version?: string };
        const nextVersion = typeof payload.version === 'string' ? payload.version.trim() : '';
        if (!nextVersion) return false;

        // If HTML carries server-injected version meta, compare directly against it
        if (loadedMetaVersion) {
          if (nextVersion !== loadedMetaVersion) {
            setManualUpdateReadyVersion(nextVersion);
            void flushAndSilentReload(nextVersion, { force: forceReload, unregisterSw: true });
            return true;
          }
          // Confirmed up-to-date: clear any prior retry counter & dismiss banner
          setManualUpdateReadyVersion(null);
          try {
            sessionStorage.removeItem('mufradat_reload_attempt_v2');
          } catch {
            // ignore
          }
          if (forceReload) {
            void flushAndSilentReload(nextVersion, { force: true, unregisterSw: true });
            return true;
          }
          return false;
        }

        // Fallback for older cached HTML without meta tag: compare against stored/initial version
        setActiveAppVersion(nextVersion);
        let storedVersion: string | null = null;
        try {
          storedVersion = localStorage.getItem(ACTIVE_APP_VERSION_KEY);
        } catch {
          storedVersion = null;
        }

        if (!initialAppVersionRef.current) {
          initialAppVersionRef.current = nextVersion;
          if (!storedVersion || storedVersion !== nextVersion) {
            void flushAndSilentReload(nextVersion, { force: forceReload, unregisterSw: true });
            return true;
          }
          return false;
        }

        if (nextVersion !== initialAppVersionRef.current || forceReload) {
          initialAppVersionRef.current = nextVersion;
          void flushAndSilentReload(nextVersion, { force: forceReload, unregisterSw: true });
          return true;
        }
        return false;
      } catch {
        return false;
      }
    };

    forceCheckAppUpdateRef.current = async (opts?: { forceReload?: boolean }) => {
      if (swRegistration) {
        await swRegistration.update().catch(() => undefined);
      }
      return checkAppVersion(Boolean(opts?.forceReload));
    };

    let hadExistingController = false;
    const handleControllerChange = () => {
      if (hadExistingController) {
        void checkAppVersion(true);
      }
    };
    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data as { type?: string } | null;
      if (msg && msg.type === 'APP_SW_ACTIVATED') {
        void checkAppVersion(false);
      }
    };

    if ('serviceWorker' in navigator) {
      hadExistingController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
      try {
        registerSW({
          immediate: true,
          onRegisteredSW(_swUrl, registration) {
            if (registration) {
              swRegistration = registration;
              if (registration.waiting) {
                try {
                  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
                } catch {
                  // ignore
                }
              }
              registration.addEventListener('updatefound', () => {
                const installing = registration.installing;
                if (!installing) return;
                installing.addEventListener('statechange', () => {
                  if (installing.state === 'installed' && registration.waiting) {
                    try {
                      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
                    } catch {
                      // ignore
                    }
                  }
                  if (
                    hadExistingController &&
                    (installing.state === 'installed' || installing.state === 'activated')
                  ) {
                    void checkAppVersion(false);
                  }
                });
              });
              void registration.update().catch(() => undefined);
            }
          },
          onRegisterError() {
            // fail gracefully when SW is unavailable in sandbox
          },
        });
      } catch {
        // fail gracefully when SW is unavailable in sandbox
      }
    }

    void checkAppVersion(false);

    const triggerSilentUpdateCheck = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (swRegistration) {
        void swRegistration.update().catch(() => undefined);
      }
      void checkAppVersion(false);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerSilentUpdateCheck();
      }
    };

    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted || document.visibilityState === 'visible') {
        triggerSilentUpdateCheck();
      }
    };

    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        triggerSilentUpdateCheck();
      }
    }, 20_000);
    window.addEventListener('focus', triggerSilentUpdateCheck);
    window.addEventListener('online', triggerSilentUpdateCheck);
    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('resume', triggerSilentUpdateCheck);

    return () => {
      disposed = true;
      forceCheckAppUpdateRef.current = null;
      window.clearInterval(pollInterval);
      if (deferredUpdateTimer !== null) window.clearTimeout(deferredUpdateTimer);
      window.removeEventListener('focus', triggerSilentUpdateCheck);
      window.removeEventListener('online', triggerSilentUpdateCheck);
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('resume', triggerSilentUpdateCheck);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, []);

  // Initialize offline dictionary cache on idle, verify Firestore connection, check session, shared words & cloud users on mount
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | null = null;
    let fallbackTimer: number | null = null;

    const warmOfflineLexicon = () => {
      void import('./utils/offlineDictionary')
        .then((m) => m.ensureOfflineDictionaryCached())
        .catch(() => undefined);
      void import('./utils/localAi')
        .then((m) => m.autoDiscoverAndLinkLocalAi({ silent: true }))
        .catch(() => undefined);
    };

    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(warmOfflineLexicon, { timeout: 2500 });
    } else {
      fallbackTimer = window.setTimeout(warmOfflineLexicon, 1400);
    }

    const sharedWordsTimer = window.setTimeout(() => {
      fetchSharedWords();
    }, 350);

    void verifyFirestoreConnection().catch(() => undefined);
    void refreshSubscribersCount();
    let active = true;
    fetch('/api/auth/me', { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        async (
          payload: {
            user?: UserAccount | null;
            token?: string;
            data?: SyncedUserData;
            subscribersCount?: number;
          } | null
        ) => {
          if (!active) return;
          if (typeof payload?.subscribersCount === 'number') {
            setSubscribersCount((prev) => Math.max(prev ?? 0, payload.subscribersCount!));
          }
          // Never reset or wipe an account restored from localStorage if server has no active session
          if (!payload?.user) return;

          const existingLocalUser = loadActiveAccountFromStorage();
          const sameAccount =
            Boolean(existingLocalUser) &&
            (existingLocalUser!.id === payload.user.id ||
              (Boolean(existingLocalUser!.email) &&
                Boolean(payload.user.email) &&
                existingLocalUser!.email!.toLowerCase() === payload.user.email!.toLowerCase()));

          let resolvedUser = payload.user;
          if (
            sameAccount &&
            existingLocalUser &&
            hasPendingProfileSync(existingLocalUser) &&
            payload.token
          ) {
            // Preserve local offline profile edits and push them to the server
            resolvedUser = {
              ...payload.user,
              username: existingLocalUser.username,
              avatarDataUrl: existingLocalUser.avatarDataUrl,
            };
            void fetch('/api/user/profile', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                Authorization: `Bearer ${payload.token}`,
              },
              credentials: 'include',
              body: JSON.stringify({
                username: resolvedUser.username,
                avatarDataUrl: resolvedUser.avatarDataUrl,
              }),
            })
              .then((res) => {
                if (res.ok) {
                  setPendingProfileSync(resolvedUser, false);
                }
              })
              .catch(() => undefined);
          }

          if (resolvedUser.email) {
            try {
              localStorage.setItem(LAST_LOGIN_EMAIL_KEY, resolvedUser.email.toLowerCase());
            } catch {
              // ignore
            }
          }

          const serverUpdatedMs =
            typeof (payload as { lastSyncAtMs?: unknown }).lastSyncAtMs === 'number'
              ? ((payload as { lastSyncAtMs: number }).lastSyncAtMs)
              : typeof payload.data?.updatedAtMs === 'number'
                ? payload.data.updatedAtMs
                : 0;

          const serverData: SyncedUserData | null = payload.data
            ? {
                words: Array.isArray(payload.data.words) ? payload.data.words : [],
                savedFiles: Array.isArray(payload.data.savedFiles) ? payload.data.savedFiles : [],
                savedPodcasts: Array.isArray(payload.data.savedPodcasts)
                  ? payload.data.savedPodcasts
                  : [],
                savedCustomPodcasts: Array.isArray(payload.data.savedCustomPodcasts)
                  ? payload.data.savedCustomPodcasts
                  : [],
                savedStories: Array.isArray(payload.data.savedStories)
                  ? payload.data.savedStories
                  : [],
                selectedVoice: payload.data.selectedVoice || 'Kore',
                dailyProgress: payload.data.dailyProgress ?? {
                  completedDates: [],
                  streak: 0,
                  totalCompleted: 0,
                },
                ...(serverUpdatedMs > 0 ? { updatedAtMs: serverUpdatedMs } : {}),
              }
            : null;
          const localEmailBackup = loadEmailLocalData(resolvedUser);
          const hasServerData =
            Boolean(serverData) &&
            (serverData!.words.length > 0 ||
              (serverData!.savedFiles?.length ?? 0) > 0 ||
              (serverData!.savedPodcasts?.length ?? 0) > 0 ||
              (serverData!.savedCustomPodcasts?.length ?? 0) > 0 ||
              (serverData!.savedStories?.length ?? 0) > 0 ||
              serverData!.dailyProgress.totalCompleted > 0);
          const hasLocalBackupData =
            Boolean(localEmailBackup) &&
            (localEmailBackup!.words.length > 0 ||
              (localEmailBackup!.savedFiles?.length ?? 0) > 0 ||
              (localEmailBackup!.savedPodcasts?.length ?? 0) > 0 ||
              (localEmailBackup!.savedCustomPodcasts?.length ?? 0) > 0 ||
              (localEmailBackup!.savedStories?.length ?? 0) > 0 ||
              localEmailBackup!.dailyProgress.totalCompleted > 0);
          const hasPendingData = hasPendingAccountSync(resolvedUser);
          const localUpdatedMs = localEmailBackup?.updatedAtMs ?? 0;
          const preferLocalBackup =
            Boolean(localEmailBackup) &&
            hasLocalBackupData &&
            (hasPendingData || !hasServerData || localUpdatedMs > serverUpdatedMs);
          const resolvedData = preferLocalBackup ? localEmailBackup! : serverData;

          const nowSyncTs = serverUpdatedMs || Date.now();
          skipNextSyncRef.current = !preferLocalBackup;
          saveActiveAccountToStorage(resolvedUser);
          setCurrentUser(resolvedUser);
          setAuthToken(payload.token ?? null);
          setLastCloudSyncAtMs((prev) => Math.max(prev ?? 0, nowSyncTs) || nowSyncTs);
          setCloudSyncError(null);
          if (resolvedData) {
            setWords(resolvedData.words);
            setSavedFiles(resolvedData.savedFiles ?? []);
            setSavedPodcasts(resolvedData.savedPodcasts ?? []);
            setSavedCustomPodcasts(resolvedData.savedCustomPodcasts ?? []);
            setSavedStories(resolvedData.savedStories ?? []);
            setSelectedVoice(resolvedData.selectedVoice || 'Kore');
            setDailyProgress(resolvedData.dailyProgress);
            saveEmailLocalData(resolvedUser, resolvedData);
            const resolvedStats = computeStudyLevelStats(
              resolvedData.words,
              resolvedData.dailyProgress
            );
            setSavedAccounts(
              upsertSavedAccountRegistry(resolvedUser, {
                provider: 'email',
                xp: resolvedStats.xp,
                wordsCount: resolvedData.words.length,
                levelNumber: resolvedStats.levelNumber,
                touchTimestamp: true,
                lastSyncAtMs: nowSyncTs,
                fromCloud: true,
              })
            );
          } else {
            setSavedAccounts(
              upsertSavedAccountRegistry(resolvedUser, {
                provider: 'email',
                touchTimestamp: true,
                lastSyncAtMs: nowSyncTs,
                fromCloud: true,
              })
            );
          }
        }
      )
      .catch(() => {
        // keep localStorage-restored account or guest state intact silently
      });
    return () => {
      active = false;
      window.clearTimeout(sharedWordsTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
    };
  }, []);

  // Refresh shared words whenever user opens the shared community library tab
  useEffect(() => {
    if (activeTab === 'shared') {
      fetchSharedWords();
    }
  }, [activeTab]);

  // Persist guest data locally when not logged in
  useEffect(() => {
    if (currentUser) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(words));
    } catch {
      // ignore storage quota issues
    }
  }, [words, currentUser]);

  useEffect(() => {
    if (currentUser) return;
    try {
      localStorage.setItem(SAVED_FILES_STORAGE_KEY, JSON.stringify(savedFiles));
    } catch {
      // ignore storage quota issues
    }
  }, [savedFiles, currentUser]);

  useEffect(() => {
    if (currentUser) return;
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, selectedVoice);
    } catch {
      // ignore
    }
  }, [selectedVoice, currentUser]);

  useEffect(() => {
    if (currentUser) return;
    try {
      localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(dailyProgress));
    } catch {
      // ignore
    }
  }, [dailyProgress, currentUser]);

  useEffect(() => {
    if (currentUser) return;
    try {
      localStorage.setItem(SAVED_PODCASTS_STORAGE_KEY, JSON.stringify(savedPodcasts));
    } catch {
      // ignore
    }
  }, [savedPodcasts, currentUser]);

  useEffect(() => {
    if (currentUser) return;
    try {
      localStorage.setItem(SAVED_CUSTOM_PODCASTS_STORAGE_KEY, JSON.stringify(savedCustomPodcasts));
    } catch {
      // ignore
    }
  }, [savedCustomPodcasts, currentUser]);

  useEffect(() => {
    if (currentUser) return;
    try {
      localStorage.setItem(SAVED_STORIES_STORAGE_KEY, JSON.stringify(savedStories));
    } catch {
      // ignore
    }
  }, [savedStories, currentUser]);

  // Always persist active account metadata & per-account data directly to localStorage
  // (works even when offline or before/without an in-memory authToken)
  useEffect(() => {
    if (!currentUser) return;
    const isLocalMutation = hasMountedAccountLocalRef.current && !skipNextSyncRef.current;
    saveActiveAccountToStorage(currentUser);
    saveEmailLocalData(currentUser, {
      words,
      savedFiles,
      savedPodcasts,
      savedCustomPodcasts,
      savedStories,
      selectedVoice,
      dailyProgress,
      updatedAtMs: isLocalMutation ? Date.now() : lastCloudSyncAtRef.current ?? Date.now(),
    });
    if (!hasMountedAccountLocalRef.current) {
      hasMountedAccountLocalRef.current = true;
      return;
    }
    if (!skipNextSyncRef.current) {
      setPendingAccountSync(currentUser, true);
    }
  }, [
    words,
    savedFiles,
    savedPodcasts,
    savedCustomPodcasts,
    savedStories,
    selectedVoice,
    dailyProgress,
    currentUser,
  ]);

  // Sync authenticated account changes to server storage when authToken is active
  useEffect(() => {
    if (!currentUser || !authToken) return;
    if (skipNextSyncRef.current) {
      skipNextSyncRef.current = false;
      return;
    }

    const syncedUser = currentUser;
    const timer = window.setTimeout(() => {
      void fetch('/api/user/data', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Authorization: `Bearer ${authToken}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          words,
          savedFiles,
          savedPodcasts,
          savedCustomPodcasts,
          savedStories,
          selectedVoice,
          dailyProgress,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const payload = (await res.json().catch(() => ({}))) as {
            lastSyncAtMs?: number;
            subscribersCount?: number;
          };
          const syncTs =
            typeof payload.lastSyncAtMs === 'number' ? payload.lastSyncAtMs : Date.now();
          setPendingAccountSync(syncedUser, false);
          setLastCloudSyncAtMs(syncTs);
          saveEmailLocalData(syncedUser, {
            words,
            savedFiles,
            savedPodcasts,
            savedCustomPodcasts,
            savedStories,
            selectedVoice,
            dailyProgress,
            updatedAtMs: syncTs,
          });
          setSavedAccounts(
            upsertSavedAccountRegistry(syncedUser, {
              provider: 'email',
              lastSyncAtMs: syncTs,
              fromCloud: true,
              touchTimestamp: false,
            })
          );
          if (typeof payload.subscribersCount === 'number') {
            setSubscribersCount((prev) => Math.max(prev ?? 0, payload.subscribersCount!));
          }
          fetchSharedWords();
        })
        .catch(() => {
          // fail gracefully on transient network issue; pending sync flag remains set
        });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [
    words,
    savedFiles,
    savedPodcasts,
    savedCustomPodcasts,
    savedStories,
    selectedVoice,
    dailyProgress,
    currentUser,
    authToken,
  ]);

  const applyFirebaseCloudUser = useCallback(
    async (
      fbUser: FirebaseUser,
      mergeGuestWords: boolean,
      options?: { throwOnError?: boolean }
    ) => {
      const snap = latestStateRef.current;
      const isDifferentPreviousAccount =
        Boolean(snap.currentUser) &&
        (snap.currentUser!.id !== fbUser.uid ||
          (Boolean(snap.currentUser!.email) &&
            Boolean(fbUser.email) &&
            snap.currentUser!.email!.toLowerCase() !== fbUser.email!.toLowerCase()));
      if (snap.currentUser && isDifferentPreviousAccount) {
        saveEmailLocalData(snap.currentUser, {
          words: snap.words,
          savedFiles: snap.savedFiles,
          savedPodcasts: snap.savedPodcasts,
          savedCustomPodcasts: snap.savedCustomPodcasts,
          savedStories: snap.savedStories,
          selectedVoice: snap.selectedVoice,
          dailyProgress: snap.dailyProgress,
        });
      }

      let cloudRecord = null;
      try {
        cloudRecord = await fetchCloudUserProfile(fbUser);
      } catch (err) {
        const msg = formatFirestoreErrorForUi(
          err,
          'تعذر قراءة بيانات الحساب من Firestore.'
        );
        setCloudSyncError(msg);
        if (options?.throwOnError) {
          throw new Error(msg);
        }
      }

      const baseUser = cloudRecord?.user ?? firebaseUserToAccount(fbUser);
      const existingLocalUser = loadActiveAccountFromStorage();
      const sameEmail =
        Boolean(existingLocalUser?.email) &&
        Boolean(baseUser.email) &&
        existingLocalUser!.email!.toLowerCase() === baseUser.email!.toLowerCase();

      const resolvedUser: UserAccount =
        sameEmail && existingLocalUser && hasPendingProfileSync(existingLocalUser)
          ? {
              ...baseUser,
              username: existingLocalUser.username,
              avatarDataUrl: existingLocalUser.avatarDataUrl,
            }
          : baseUser;

      if (resolvedUser.email) {
        try {
          localStorage.setItem(LAST_LOGIN_EMAIL_KEY, resolvedUser.email.toLowerCase());
        } catch {
          // ignore
        }
      }

      const cloudData: SyncedUserData | null = cloudRecord?.data ?? null;
      const localEmailBackup = loadEmailLocalData(resolvedUser);

      const cloudHasData =
        Boolean(cloudData) &&
        (cloudData!.words.length > 0 ||
          (cloudData!.savedFiles?.length ?? 0) > 0 ||
          (cloudData!.savedPodcasts?.length ?? 0) > 0 ||
          (cloudData!.savedCustomPodcasts?.length ?? 0) > 0 ||
          (cloudData!.savedStories?.length ?? 0) > 0 ||
          cloudData!.dailyProgress.totalCompleted > 0);
      const localHasData =
        Boolean(localEmailBackup) &&
        (localEmailBackup!.words.length > 0 ||
          (localEmailBackup!.savedFiles?.length ?? 0) > 0 ||
          (localEmailBackup!.savedPodcasts?.length ?? 0) > 0 ||
          (localEmailBackup!.savedCustomPodcasts?.length ?? 0) > 0 ||
          (localEmailBackup!.savedStories?.length ?? 0) > 0 ||
          localEmailBackup!.dailyProgress.totalCompleted > 0);

      const preferLocalBackup =
        localHasData && (!cloudHasData || hasPendingAccountSync(resolvedUser));

      let resolvedData: SyncedUserData = preferLocalBackup
        ? localEmailBackup!
        : cloudData
        ? {
            ...cloudData,
            savedPodcasts:
              (cloudData.savedPodcasts?.length ?? 0) > 0
                ? cloudData.savedPodcasts
                : localEmailBackup?.savedPodcasts ?? [],
            savedCustomPodcasts:
              (cloudData.savedCustomPodcasts?.length ?? 0) > 0
                ? cloudData.savedCustomPodcasts
                : localEmailBackup?.savedCustomPodcasts ?? [],
            savedStories:
              (cloudData.savedStories?.length ?? 0) > 0
                ? cloudData.savedStories
                : localEmailBackup?.savedStories ?? [],
          }
        : {
            words: [],
            savedFiles: [],
            savedPodcasts: [],
            savedCustomPodcasts: [],
            savedStories: [],
            selectedVoice: snap.selectedVoice || 'Kore',
            dailyProgress: { completedDates: [], streak: 0, totalCompleted: 0 },
          };

      if (
        mergeGuestWords &&
        (snap.words.length > 0 ||
          snap.savedFiles.length > 0 ||
          snap.savedPodcasts.length > 0 ||
          snap.savedCustomPodcasts.length > 0 ||
          snap.savedStories.length > 0)
      ) {
        const seenWords = new Set(resolvedData.words.map((w) => w.word.trim().toLowerCase()));
        const extraWords = snap.words.filter((w) => {
          const key = w.word.trim().toLowerCase();
          if (!key || seenWords.has(key)) return false;
          seenWords.add(key);
          return true;
        });
        const seenFiles = new Set((resolvedData.savedFiles ?? []).map((f) => f.id));
        const extraFiles = snap.savedFiles.filter((f) => !seenFiles.has(f.id));
        const seenPodcasts = new Set((resolvedData.savedPodcasts ?? []).map((p) => p.id));
        const extraPodcasts = snap.savedPodcasts.filter((p) => !seenPodcasts.has(p.id));
        const seenCustom = new Set((resolvedData.savedCustomPodcasts ?? []).map((p) => p.id));
        const extraCustom = snap.savedCustomPodcasts.filter((p) => !seenCustom.has(p.id));
        const seenStories = new Set((resolvedData.savedStories ?? []).map((s) => s.id));
        const extraStories = snap.savedStories.filter((s) => !seenStories.has(s.id));
        if (
          extraWords.length > 0 ||
          extraFiles.length > 0 ||
          extraPodcasts.length > 0 ||
          extraCustom.length > 0 ||
          extraStories.length > 0
        ) {
          resolvedData = {
            ...resolvedData,
            words: [...extraWords, ...resolvedData.words],
            savedFiles: [...extraFiles, ...(resolvedData.savedFiles ?? [])],
            savedPodcasts: [...extraPodcasts, ...(resolvedData.savedPodcasts ?? [])].slice(0, 25),
            savedCustomPodcasts: [
              ...extraCustom,
              ...(resolvedData.savedCustomPodcasts ?? []),
            ].slice(0, 25),
            savedStories: [...extraStories, ...(resolvedData.savedStories ?? [])].slice(0, 30),
          };
        }
      }

      const detectedProvider: 'google' | 'email' = fbUser.providerData?.some(
        (p) => p.providerId === 'google.com'
      )
        ? 'google'
        : 'email';

      skipNextCloudSyncRef.current = true;
      saveActiveAccountToStorage(resolvedUser);
      saveEmailLocalData(resolvedUser, resolvedData);
      const resolvedStats = computeStudyLevelStats(resolvedData.words, resolvedData.dailyProgress);
      setSavedAccounts(
        upsertSavedAccountRegistry(resolvedUser, {
          provider: detectedProvider,
          xp: resolvedStats.xp,
          wordsCount: resolvedData.words.length,
          levelNumber: resolvedStats.levelNumber,
          touchTimestamp: true,
          ...(cloudRecord?.lastSyncAtMs ? { lastSyncAtMs: cloudRecord.lastSyncAtMs } : {}),
          ...(cloudRecord ? { fromCloud: true } : {}),
        })
      );
      setCurrentUser(resolvedUser);
      setWords(resolvedData.words);
      setSavedFiles(resolvedData.savedFiles ?? []);
      setSavedPodcasts(resolvedData.savedPodcasts ?? []);
      setSavedCustomPodcasts(resolvedData.savedCustomPodcasts ?? []);
      setSavedStories(resolvedData.savedStories ?? []);
      setSelectedVoice(resolvedData.selectedVoice || 'Kore');
      setDailyProgress(resolvedData.dailyProgress);
      setCustomFlashcardIds(null);
      if (cloudRecord?.lastSyncAtMs) {
        setLastCloudSyncAtMs(cloudRecord.lastSyncAtMs);
      }

      void syncUserLeaderboardEntryToServer(resolvedUser, resolvedStats).then(() =>
        refreshSubscribersCount()
      );

      try {
        const syncRes = await syncAccountAndLeaderboardToCloud(fbUser, resolvedUser, resolvedData);
        setPendingAccountSync(resolvedUser, !syncRes.synced);
        if (syncRes.synced) {
          const syncTs = syncRes.lastSyncAtMs ?? Date.now();
          setPendingProfileSync(resolvedUser, false);
          setCloudSyncError(null);
          setLastCloudSyncAtMs(syncTs);
          setSavedAccounts(
            upsertSavedAccountRegistry(resolvedUser, {
              provider: detectedProvider,
              xp: resolvedStats.xp,
              wordsCount: resolvedData.words.length,
              levelNumber: resolvedStats.levelNumber,
              touchTimestamp: true,
              lastSyncAtMs: syncTs,
              fromCloud: true,
            })
          );
          await refreshSubscribersCount();
        } else {
          const reason =
            syncRes.error || 'تعذر إتمام المزامنة مع Firestore حالياً.';
          setCloudSyncError(reason);
          if (options?.throwOnError) {
            throw new Error(reason);
          }
        }
      } catch (err) {
        setPendingAccountSync(resolvedUser, true);
        const msg = formatFirestoreErrorForUi(
          err,
          'فشل حفظ بيانات الحساب في قاعدة بيانات Firestore.'
        );
        setCloudSyncError(msg);
        if (options?.throwOnError) {
          throw new Error(msg);
        }
      }
    },
    [refreshSubscribersCount, syncUserLeaderboardEntryToServer]
  );

  // Listen to Firebase Auth state changes for automatic cloud sync across reloads
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        lastHandledCloudUidRef.current = null;
        return;
      }
      void refreshSubscribersCount();
      if (isHandlingGoogleInteractiveRef.current) {
        return;
      }
      if (lastHandledCloudUidRef.current === fbUser.uid) {
        return;
      }
      lastHandledCloudUidRef.current = fbUser.uid;
      void applyFirebaseCloudUser(fbUser, false, { throwOnError: false });
    });

    return () => unsubscribe();
  }, [applyFirebaseCloudUser, refreshSubscribersCount]);

  // Debounced atomic Firestore sync (user profile + study data + leaderboard)
  useEffect(() => {
    if (!isCloudSynced || !firebaseUser || !currentUser) return;
    if (skipNextCloudSyncRef.current) {
      skipNextCloudSyncRef.current = false;
      return;
    }

    const activeUser = currentUser;
    const activeFbUser = firebaseUser;
    const timer = window.setTimeout(() => {
      void syncAccountAndLeaderboardToCloud(activeFbUser, activeUser, {
        words,
        savedFiles,
        savedPodcasts,
        savedCustomPodcasts,
        savedStories,
        selectedVoice,
        dailyProgress,
      })
        .then((res) => {
          if (res.synced) {
            const syncTs = res.lastSyncAtMs ?? Date.now();
            setPendingAccountSync(activeUser, false);
            setCloudSyncError(null);
            setLastCloudSyncAtMs(syncTs);
            const activeProvider: 'google' | 'email' = activeFbUser.providerData?.some(
              (p) => p.providerId === 'google.com'
            )
              ? 'google'
              : 'email';
            setSavedAccounts(
              upsertSavedAccountRegistry(activeUser, {
                provider: activeProvider,
                lastSyncAtMs: syncTs,
                fromCloud: true,
                touchTimestamp: false,
              })
            );
            void refreshSubscribersCount();
          } else if (res.error) {
            setCloudSyncError(res.error);
          }
        })
        .catch((err) => {
          setPendingAccountSync(activeUser, true);
          setCloudSyncError(
            formatFirestoreErrorForUi(err, 'تعذر حفظ التغييرات في Firestore.')
          );
        });
    }, 600);

    return () => window.clearTimeout(timer);
  }, [
    words,
    savedFiles,
    savedPodcasts,
    savedCustomPodcasts,
    savedStories,
    selectedVoice,
    dailyProgress,
    currentUser,
    firebaseUser,
    isCloudSynced,
    refreshSubscribersCount,
  ]);

  // Real-time email cloud sync via Firestore onSnapshot:
  // updates made under the user's email from any device or browser sync live without re-login.
  useEffect(() => {
    if (!isCloudSynced || !firebaseUser?.email || !currentUser) return;
    const activeEmail = firebaseUser.email.trim().toLowerCase();
    if (currentUser.email && currentUser.email.toLowerCase() !== activeEmail) return;

    const unsubscribe = subscribeCloudUserProfileByEmail(
      activeEmail,
      firebaseUser,
      (cloudRecord) => {
        const snap = latestStateRef.current;
        if (!snap.currentUser) return;
        if (
          hasPendingAccountSync(snap.currentUser) ||
          hasPendingProfileSync(snap.currentUser)
        ) {
          return;
        }
        const currentSyncTs = lastCloudSyncAtRef.current ?? 0;
        if (cloudRecord.lastSyncAtMs && cloudRecord.lastSyncAtMs < currentSyncTs) {
          return;
        }

        const nextWords = cloudRecord.data.words;
        const nextFiles = cloudRecord.data.savedFiles ?? [];
        const nextPodcasts =
          (cloudRecord.data.savedPodcasts?.length ?? 0) > 0
            ? cloudRecord.data.savedPodcasts!
            : snap.savedPodcasts;
        const nextCustomPodcasts =
          (cloudRecord.data.savedCustomPodcasts?.length ?? 0) > 0
            ? cloudRecord.data.savedCustomPodcasts!
            : snap.savedCustomPodcasts;
        const nextStories =
          (cloudRecord.data.savedStories?.length ?? 0) > 0
            ? cloudRecord.data.savedStories!
            : snap.savedStories;
        const nextVoice = cloudRecord.data.selectedVoice || 'Kore';
        const nextDaily = cloudRecord.data.dailyProgress;

        const isSameWords =
          nextWords.length === snap.words.length &&
          JSON.stringify(nextWords) === JSON.stringify(snap.words);
        const isSameFiles =
          nextFiles.length === snap.savedFiles.length &&
          JSON.stringify(nextFiles) === JSON.stringify(snap.savedFiles);
        const isSameDaily =
          JSON.stringify(nextDaily) === JSON.stringify(snap.dailyProgress);
        const isSameProfile =
          cloudRecord.user.username === snap.currentUser.username &&
          cloudRecord.user.avatarDataUrl === snap.currentUser.avatarDataUrl &&
          nextVoice === snap.selectedVoice;

        if (isSameWords && isSameFiles && isSameDaily && isSameProfile) {
          if (cloudRecord.lastSyncAtMs > currentSyncTs) {
            setLastCloudSyncAtMs(cloudRecord.lastSyncAtMs);
          }
          return;
        }

        const mergedUser: UserAccount = {
          ...snap.currentUser,
          username: cloudRecord.user.username,
          ...(cloudRecord.user.avatarDataUrl
            ? { avatarDataUrl: cloudRecord.user.avatarDataUrl }
            : {}),
        };
        const mergedData: SyncedUserData = {
          words: nextWords,
          savedFiles: nextFiles,
          savedPodcasts: nextPodcasts,
          savedCustomPodcasts: nextCustomPodcasts,
          savedStories: nextStories,
          selectedVoice: nextVoice,
          dailyProgress: nextDaily,
        };

        skipNextSyncRef.current = true;
        skipNextCloudSyncRef.current = true;
        saveActiveAccountToStorage(mergedUser);
        saveEmailLocalData(mergedUser, mergedData);
        setCurrentUser(mergedUser);
        setWords(nextWords);
        setSavedFiles(nextFiles);
        setSavedPodcasts(nextPodcasts);
        setSavedCustomPodcasts(nextCustomPodcasts);
        setSavedStories(nextStories);
        setSelectedVoice(nextVoice);
        setDailyProgress(nextDaily);
        setCloudSyncError(null);
        if (cloudRecord.lastSyncAtMs) {
          setLastCloudSyncAtMs(cloudRecord.lastSyncAtMs);
        }
        const activeProvider: 'google' | 'email' = firebaseUser.providerData?.some(
          (p) => p.providerId === 'google.com'
        )
          ? 'google'
          : 'email';
        const resolvedStats = computeStudyLevelStats(nextWords, nextDaily);
        setSavedAccounts(
          upsertSavedAccountRegistry(mergedUser, {
            provider: activeProvider,
            xp: resolvedStats.xp,
            wordsCount: nextWords.length,
            levelNumber: resolvedStats.levelNumber,
            touchTimestamp: false,
            lastSyncAtMs: cloudRecord.lastSyncAtMs,
            fromCloud: true,
          })
        );
      },
      (err) => {
        setCloudSyncError(
          formatFirestoreErrorForUi(err, 'تعذر مزامنة التحديثات المباشرة عبر البريد الإلكتروني.')
        );
      }
    );

    return () => unsubscribe();
  }, [isCloudSynced, firebaseUser, currentUser?.email, currentUser?.id]);

  // Flush pending offline changes & sync automatically on connectivity / app focus
  useEffect(() => {
    const syncOnResume = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const snap = latestStateRef.current;

      const canCloudSyncNow = Boolean(
        firebaseUser &&
          snap.currentUser &&
          (!snap.currentUser.email ||
            !firebaseUser.email ||
            firebaseUser.email.toLowerCase() === snap.currentUser.email.toLowerCase())
      );

      if (canCloudSyncNow && firebaseUser && snap.currentUser) {
        if (!hasPendingAccountSync(snap.currentUser) && !hasPendingProfileSync(snap.currentUser)) {
          return;
        }
        void syncAccountAndLeaderboardToCloud(firebaseUser, snap.currentUser, {
          words: snap.words,
          savedFiles: snap.savedFiles,
          savedPodcasts: snap.savedPodcasts,
          savedCustomPodcasts: snap.savedCustomPodcasts,
          savedStories: snap.savedStories,
          selectedVoice: snap.selectedVoice,
          dailyProgress: snap.dailyProgress,
        })
          .then((res) => {
            if (res.synced && snap.currentUser) {
              const syncTs = res.lastSyncAtMs ?? Date.now();
              setPendingAccountSync(snap.currentUser, false);
              setPendingProfileSync(snap.currentUser, false);
              setCloudSyncError(null);
              setLastCloudSyncAtMs(syncTs);
              void refreshSubscribersCount();
            }
          })
          .catch((err) => {
            setCloudSyncError(
              formatFirestoreErrorForUi(err, 'فشلت مزامنة التغييرات بعد عودة الاتصال.')
            );
          });
        return;
      }

      // Sync active email account on focus / online / periodic interval
      if (snap.currentUser) {
        const activeToken = snap.authToken;
        if (activeToken && hasPendingAccountSync(snap.currentUser)) {
          const syncedUser = snap.currentUser;
          void fetch('/api/user/data', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
              Authorization: `Bearer ${activeToken}`,
            },
            credentials: 'include',
            body: JSON.stringify({
              words: snap.words,
              savedFiles: snap.savedFiles,
              savedPodcasts: snap.savedPodcasts,
              savedCustomPodcasts: snap.savedCustomPodcasts,
              savedStories: snap.savedStories,
              selectedVoice: snap.selectedVoice,
              dailyProgress: snap.dailyProgress,
            }),
          })
            .then(async (res) => {
              if (!res.ok) return;
              const payload = (await res.json().catch(() => ({}))) as {
                lastSyncAtMs?: number;
                subscribersCount?: number;
              };
              const syncTs =
                typeof payload.lastSyncAtMs === 'number' ? payload.lastSyncAtMs : Date.now();
              setPendingAccountSync(syncedUser, false);
              setLastCloudSyncAtMs(syncTs);
              setSavedAccounts(
                upsertSavedAccountRegistry(syncedUser, {
                  provider: 'email',
                  lastSyncAtMs: syncTs,
                  fromCloud: true,
                  touchTimestamp: false,
                })
              );
              if (typeof payload.subscribersCount === 'number') {
                setSubscribersCount((prev) => Math.max(prev ?? 0, payload.subscribersCount!));
              }
            })
            .catch(() => undefined);
          return;
        }

        const headers: Record<string, string> = {};
        if (activeToken) {
          headers.Authorization = `Bearer ${activeToken}`;
        }
        void fetch('/api/auth/me', {
          headers,
          credentials: 'include',
        })
          .then((res) => (res.ok ? res.json() : null))
          .then(
            (
              payload: {
                user?: UserAccount | null;
                token?: string;
                data?: SyncedUserData;
                lastSyncAtMs?: number;
                subscribersCount?: number;
              } | null
            ) => {
              if (typeof payload?.subscribersCount === 'number') {
                setSubscribersCount((prev) => Math.max(prev ?? 0, payload.subscribersCount!));
              }
              if (!payload?.user || !payload.data) return;
              const curr = latestStateRef.current;
              if (!curr.currentUser) return;
              const sameAccount =
                curr.currentUser.id === payload.user.id ||
                (Boolean(curr.currentUser.email) &&
                  Boolean(payload.user.email) &&
                  curr.currentUser.email!.toLowerCase() === payload.user.email!.toLowerCase());
              if (!sameAccount) return;

              if (!curr.authToken && payload.token) {
                setAuthToken(payload.token);
              }

              const effectiveToken = payload.token || curr.authToken;
              if (hasPendingProfileSync(curr.currentUser) && effectiveToken) {
                const pendingUser = curr.currentUser;
                void fetch('/api/user/profile', {
                  method: 'PUT',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    Authorization: `Bearer ${effectiveToken}`,
                  },
                  credentials: 'include',
                  body: JSON.stringify({
                    username: pendingUser.username,
                    avatarDataUrl: pendingUser.avatarDataUrl,
                  }),
                })
                  .then((r) => {
                    if (r.ok) {
                      setPendingProfileSync(pendingUser, false);
                    }
                  })
                  .catch(() => undefined);
              }

              if (hasPendingAccountSync(curr.currentUser) && effectiveToken) {
                const syncedUser = curr.currentUser;
                void fetch('/api/user/data', {
                  method: 'PUT',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    Authorization: `Bearer ${effectiveToken}`,
                  },
                  credentials: 'include',
                  body: JSON.stringify({
                    words: curr.words,
                    savedFiles: curr.savedFiles,
                    savedPodcasts: curr.savedPodcasts,
                    savedCustomPodcasts: curr.savedCustomPodcasts,
                    savedStories: curr.savedStories,
                    selectedVoice: curr.selectedVoice,
                    dailyProgress: curr.dailyProgress,
                  }),
                })
                  .then(async (r) => {
                    if (!r.ok) return;
                    const putData = (await r.json().catch(() => ({}))) as {
                      lastSyncAtMs?: number;
                    };
                    setPendingAccountSync(syncedUser, false);
                    setLastCloudSyncAtMs(putData.lastSyncAtMs ?? Date.now());
                  })
                  .catch(() => undefined);
                return;
              }

              const nextWords = Array.isArray(payload.data.words) ? payload.data.words : [];
              const nextFiles = Array.isArray(payload.data.savedFiles)
                ? payload.data.savedFiles
                : [];
              const nextPodcasts = Array.isArray(payload.data.savedPodcasts)
                ? payload.data.savedPodcasts
                : curr.savedPodcasts;
              const nextCustomPodcasts = Array.isArray(payload.data.savedCustomPodcasts)
                ? payload.data.savedCustomPodcasts
                : curr.savedCustomPodcasts;
              const nextStories = Array.isArray(payload.data.savedStories)
                ? payload.data.savedStories
                : curr.savedStories;
              const nextVoice = payload.data.selectedVoice || 'Kore';
              const nextDaily = payload.data.dailyProgress ?? {
                completedDates: [],
                streak: 0,
                totalCompleted: 0,
              };
              const nextServerUser: UserAccount = {
                ...curr.currentUser,
                username: payload.user.username || curr.currentUser.username,
                ...(payload.user.avatarDataUrl
                  ? { avatarDataUrl: payload.user.avatarDataUrl }
                  : {}),
              };
              const isSameProfile =
                nextServerUser.username === curr.currentUser.username &&
                nextServerUser.avatarDataUrl === curr.currentUser.avatarDataUrl;
              const isSameData =
                JSON.stringify(nextWords) === JSON.stringify(curr.words) &&
                JSON.stringify(nextFiles) === JSON.stringify(curr.savedFiles) &&
                JSON.stringify(nextPodcasts) === JSON.stringify(curr.savedPodcasts) &&
                JSON.stringify(nextCustomPodcasts) === JSON.stringify(curr.savedCustomPodcasts) &&
                JSON.stringify(nextStories) === JSON.stringify(curr.savedStories) &&
                JSON.stringify(nextDaily) === JSON.stringify(curr.dailyProgress) &&
                nextVoice === curr.selectedVoice;

              if (isSameProfile && isSameData) {
                return;
              }

              const serverTs =
                typeof payload.lastSyncAtMs === 'number'
                  ? payload.lastSyncAtMs
                  : typeof payload.data.updatedAtMs === 'number'
                    ? payload.data.updatedAtMs
                    : Date.now();

              skipNextSyncRef.current = true;
              if (!isSameProfile) {
                saveActiveAccountToStorage(nextServerUser);
                setCurrentUser(nextServerUser);
              }
              saveEmailLocalData(nextServerUser, {
                words: nextWords,
                savedFiles: nextFiles,
                savedPodcasts: nextPodcasts,
                savedCustomPodcasts: nextCustomPodcasts,
                savedStories: nextStories,
                selectedVoice: nextVoice,
                dailyProgress: nextDaily,
                updatedAtMs: serverTs,
              });
              if (!isSameData) {
                setWords(nextWords);
                setSavedFiles(nextFiles);
                setSavedPodcasts(nextPodcasts);
                setSavedCustomPodcasts(nextCustomPodcasts);
                setSavedStories(nextStories);
                setSelectedVoice(nextVoice);
                setDailyProgress(nextDaily);
              }
              setLastCloudSyncAtMs(serverTs);
              const resolvedStats = computeStudyLevelStats(nextWords, nextDaily);
              setSavedAccounts(
                upsertSavedAccountRegistry(nextServerUser, {
                  provider: 'email',
                  xp: resolvedStats.xp,
                  wordsCount: nextWords.length,
                  levelNumber: resolvedStats.levelNumber,
                  touchTimestamp: false,
                  lastSyncAtMs: serverTs,
                  fromCloud: true,
                })
              );
            }
          )
          .catch(() => undefined);
      }
    };

    const handleVisibilityResume = () => {
      if (document.visibilityState === 'visible') {
        syncOnResume();
      }
    };

    const emailSyncInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncOnResume();
      }
    }, 30_000);

    window.addEventListener('online', syncOnResume);
    window.addEventListener('focus', syncOnResume);
    document.addEventListener('visibilitychange', handleVisibilityResume);
    return () => {
      window.clearInterval(emailSyncInterval);
      window.removeEventListener('online', syncOnResume);
      window.removeEventListener('focus', syncOnResume);
      document.removeEventListener('visibilitychange', handleVisibilityResume);
    };
  }, [firebaseUser, authToken, refreshSubscribersCount]);

  // Theme class toggle + persistence
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(AUTO_COLOR_STORAGE_KEY, String(autoColorCards));
    } catch {
      // ignore
    }
  }, [autoColorCards]);

  useEffect(() => {
    try {
      localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(reminderSettings));
    } catch {
      // ignore
    }
  }, [reminderSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(GUEST_PROFILE_STORAGE_KEY, JSON.stringify(guestProfile));
    } catch {
      // ignore
    }
  }, [guestProfile]);

  const studyStats = useMemo(
    () => computeStudyLevelStats(words, dailyProgress),
    [words, dailyProgress]
  );

  // Keep saved accounts registry updated with latest words count, XP & level
  // and mirror active user stats to /api/leaderboard/sync for cross-provider ranking
  useEffect(() => {
    if (!currentUser) return;
    const providerHint =
      isCloudSynced && firebaseUser?.providerData?.some((p) => p.providerId === 'google.com')
        ? 'google'
        : undefined;
    setSavedAccounts(
      upsertSavedAccountRegistry(currentUser, {
        ...(providerHint ? { provider: providerHint } : {}),
        xp: studyStats.xp,
        wordsCount: words.length,
        levelNumber: studyStats.levelNumber,
        touchTimestamp: false,
      })
    );

    const activeUser = currentUser;
    const snapshotStats = studyStats;
    const syncTimer = window.setTimeout(() => {
      void syncUserLeaderboardEntryToServer(activeUser, snapshotStats).then(() =>
        refreshSubscribersCount()
      );
    }, 650);
    return () => window.clearTimeout(syncTimer);
  }, [
    currentUser,
    words.length,
    studyStats,
    isCloudSynced,
    firebaseUser,
    syncUserLeaderboardEntryToServer,
    refreshSubscribersCount,
  ]);

  const displayName = currentUser?.username || guestProfile.username;
  const displayAvatar = currentUser?.avatarDataUrl || guestProfile.avatarDataUrl;

  const fireStudyReminder = useCallback(
    async (isTest = false) => {
      const dueCount = words.filter((w) => w.status === 'learning').length;
      const title = isTest
        ? 'معاينة تنبيه المراجعة اليومي — English Card'
        : 'حان وقت ممارسة كلماتك اليومية!';
      const body =
        words.length > 0
          ? `لديك ${dueCount > 0 ? dueCount : words.length} كلمة جاهزة للمراجعة بالبطاقات الآن لتقوية ذاكرتك.`
          : 'افتح قسم القاموس أو إضافة الكلمات لبدء رحلة التعلم اليومية.';

      setActiveReminderAlert({ title, body });

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        const notificationOptions: NotificationOptions = {
          body,
          icon: appIconUrl,
          badge: appIconUrl,
          tag: 'english-card-study-reminder',
        };
        try {
          if ('serviceWorker' in navigator) {
            const registration = await navigator.serviceWorker.ready;
            await registration.showNotification(title, {
              ...notificationOptions,
              data: { url: window.location.origin },
            });
            return;
          }
        } catch {
          // fallback to standard Notification API below
        }
        try {
          new Notification(title, notificationOptions);
        } catch {
          // fallback banner is already displayed
        }
      }
    },
    [words]
  );

  // Daily study multi-time reminder scheduler (runs every 20 seconds when enabled)
  useEffect(() => {
    if (!reminderSettings.enabled) return;

    const scheduledTimes =
      Array.isArray(reminderSettings.times) && reminderSettings.times.length > 0
        ? reminderSettings.times
        : [reminderSettings.time];

    const checkSchedule = () => {
      const now = new Date();
      const yyyy = now.getFullYear();
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      const todayStr = `${yyyy}-${mm}-${dd}`;
      const hh = String(now.getHours()).padStart(2, '0');
      const min = String(now.getMinutes()).padStart(2, '0');
      const currentTime = `${hh}:${min}`;

      const existingKeys = new Set(reminderSettings.lastFiredKeys ?? []);
      // Legacy single-slot migration compatibility
      if (reminderSettings.lastFiredDate === todayStr && !reminderSettings.lastFiredKeys?.length) {
        existingKeys.add(`${todayStr}@${reminderSettings.time}`);
      }

      const dueSlots = scheduledTimes.filter((slot) => {
        const slotKey = `${todayStr}@${slot}`;
        return currentTime >= slot && !existingKeys.has(slotKey);
      });

      if (dueSlots.length > 0) {
        void fireStudyReminder(false);
        const addedKeys = dueSlots.map((slot) => `${todayStr}@${slot}`);
        const mergedKeys = Array.from(new Set([...existingKeys, ...addedKeys])).slice(-40);
        setReminderSettings((prev) => ({
          ...prev,
          lastFiredDate: todayStr,
          lastFiredKeys: mergedKeys,
        }));
      }
    };

    checkSchedule();
    const intervalId = window.setInterval(checkSchedule, 20000);
    return () => window.clearInterval(intervalId);
  }, [
    reminderSettings.enabled,
    reminderSettings.time,
    reminderSettings.times,
    reminderSettings.lastFiredDate,
    reminderSettings.lastFiredKeys,
    fireStudyReminder,
  ]);

  async function handleSaveProfile(patch: { username: string; avatarDataUrl?: string }) {
    const cleanName = patch.username.trim();
    if (cleanName.length < 2) {
      throw new Error('يجب أن يكون الاسم الظاهر حرفين على الأقل.');
    }

    if (currentUser) {
      let updatedUser: UserAccount = {
        ...currentUser,
        username: cleanName,
        avatarDataUrl: patch.avatarDataUrl,
      };

      let effectiveToken = authToken;
      if (!effectiveToken) {
        try {
          const meRes = await fetch('/api/auth/me', { credentials: 'include' });
          if (meRes.ok) {
            const mePayload = (await meRes.json().catch(() => null)) as {
              user?: UserAccount | null;
              token?: string;
            } | null;
            if (
              mePayload?.token &&
              mePayload.user &&
              (mePayload.user.id === currentUser.id ||
                (mePayload.user.email &&
                  currentUser.email &&
                  mePayload.user.email.toLowerCase() === currentUser.email.toLowerCase()))
            ) {
              effectiveToken = mePayload.token;
              setAuthToken(mePayload.token);
            }
          }
        } catch {
          // continue cleanly
        }
      }

      if (effectiveToken) {
        const res = await fetch('/api/user/profile', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            Authorization: `Bearer ${effectiveToken}`,
          },
          credentials: 'include',
          body: JSON.stringify({
            username: cleanName,
            avatarDataUrl: patch.avatarDataUrl,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          user?: UserAccount;
          token?: string;
          lastSyncAtMs?: number;
          subscribersCount?: number;
          error?: string;
        };
        if (!res.ok || !data.user) {
          throw new Error(data.error || 'تعذر حفظ تعديلات الملف الشخصي.');
        }
        updatedUser = data.user;
        if (data.token) {
          setAuthToken(data.token);
        }
        setPendingProfileSync(updatedUser, false);
        if (typeof data.lastSyncAtMs === 'number') {
          setLastCloudSyncAtMs(data.lastSyncAtMs);
        }
        if (typeof data.subscribersCount === 'number') {
          setSubscribersCount((prev) => Math.max(prev ?? 0, data.subscribersCount!));
        }
      } else {
        const oldKey = getEmailStorageKey(currentUser);
        const newKey = getEmailStorageKey(updatedUser);
        if (oldKey && newKey && oldKey !== newKey) {
          saveEmailLocalData(updatedUser, {
            words,
            savedFiles,
            savedPodcasts,
            savedCustomPodcasts,
            savedStories,
            selectedVoice,
            dailyProgress,
          });
        }
        setPendingProfileSync(updatedUser, true);
      }

      saveActiveAccountToStorage(updatedUser);
      setCurrentUser(updatedUser);
      setSavedAccounts(
        upsertSavedAccountRegistry(updatedUser, {
          provider: isCloudSynced ? 'google' : 'email',
          xp: studyStats.xp,
          wordsCount: words.length,
          levelNumber: studyStats.levelNumber,
          touchTimestamp: false,
        })
      );
      void syncUserLeaderboardEntryToServer(updatedUser, studyStats).then(() =>
        refreshSubscribersCount()
      );
      if (isCloudSynced && firebaseUser) {
        await syncAccountAndLeaderboardToCloud(firebaseUser, updatedUser, {
          words,
          savedFiles,
          savedPodcasts,
          savedCustomPodcasts,
          savedStories,
          selectedVoice,
          dailyProgress,
        }).then((res) => {
          if (res.synced) {
            setPendingProfileSync(updatedUser, false);
            void refreshSubscribersCount();
          }
        });
      }
      return;
    }

    setGuestProfile({
      username: cleanName,
      avatarDataUrl: patch.avatarDataUrl,
    });
  }

  const existingWordsLower = useMemo(
    () => new Set(words.map((w) => w.word.trim().toLowerCase())),
    [words]
  );

  const decks = useMemo(() => {
    const set = new Set<string>();
    for (const w of words) {
      if (w.deck.trim()) set.add(w.deck.trim());
    }
    return Array.from(set);
  }, [words]);

  function handleRecordSavedFile(record: Omit<SavedSourceFile, 'id' | 'createdAt'>) {
    const now = Date.now();
    const created: SavedSourceFile = {
      ...record,
      id: `file-${now}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
    };
    setSavedFiles((prev) => [created, ...prev].slice(0, 100));
  }

  function handleDeleteSavedFile(id: string) {
    setSavedFiles((prev) => prev.filter((f) => f.id !== id));
  }

  function handleSaveExtractedWords(candidates: ExtractedWordCandidate[], deckName: string): number {
    const now = Date.now();
    const prevLower = new Set(words.map((w) => w.word.trim().toLowerCase()));
    const nextNew: VocabWord[] = [];

    candidates.forEach((c, idx) => {
      const lower = c.word.trim().toLowerCase();
      if (!lower || prevLower.has(lower)) return;
      prevLower.add(lower);
      nextNew.push({
        ...c,
        id: `w-${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        deck: deckName,
        status: 'learning',
        reviewCount: 0,
        correctCount: 0,
        createdAt: now + idx,
      });
    });

    if (nextNew.length > 0) {
      setWords((prev) => [...nextNew, ...prev]);
      void publishSharedWords(nextNew, false);
    }

    setSharedFlashcardWords(null);
    setCustomFlashcardIds(null);
    setFlashcardDeckFilter(deckName);
    return nextNew.length;
  }

  function handleSaveSharedToPersonal(items: SharedVocabWord[]): number {
    const now = Date.now();
    const prevLower = new Set(words.map((w) => w.word.trim().toLowerCase()));
    const nextNew: VocabWord[] = [];

    items.forEach((c, idx) => {
      const lower = c.word.trim().toLowerCase();
      if (!lower || prevLower.has(lower)) return;
      prevLower.add(lower);
      nextNew.push({
        word: c.word,
        arabicMeaning: c.arabicMeaning,
        partOfSpeech: c.partOfSpeech,
        phonetic: c.phonetic,
        exampleEn: c.exampleEn,
        exampleAr: c.exampleAr,
        level: c.level,
        id: `w-${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        deck: 'المكتبة',
        status: 'learning',
        reviewCount: 0,
        correctCount: 0,
        createdAt: now + idx,
      });
    });

    if (nextNew.length > 0) {
      setWords((prev) => [...nextNew, ...prev]);
    }
    return nextNew.length;
  }

  function handleAddManualWord(
    newItem: Omit<VocabWord, 'id' | 'reviewCount' | 'correctCount' | 'createdAt'>
  ) {
    const now = Date.now();
    const created: VocabWord = {
      ...newItem,
      id: `manual-${now}-${Math.random().toString(36).slice(2, 6)}`,
      reviewCount: 0,
      correctCount: 0,
      createdAt: now,
    };
    setWords((prev) => [created, ...prev]);
    void publishSharedWords([created], true).then((saved) => {
      const enriched = saved[0];
      if (!enriched) return;
      setWords((prev) =>
        prev.map((w) =>
          w.id === created.id
            ? {
                ...w,
                level: enriched.level,
                phonetic: w.phonetic || enriched.phonetic,
                exampleEn: w.exampleEn || enriched.exampleEn,
                exampleAr: w.exampleAr || enriched.exampleAr,
              }
            : w
        )
      );
    });
  }

  function handleUpdateWord(id: string, patch: Partial<VocabWord>) {
    setWords((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)));
    setSharedFlashcardWords((prev) =>
      prev ? prev.map((w) => (w.id === id ? { ...w, ...patch } : w)) : null
    );
  }

  function handleDeleteWord(id: string) {
    setWords((prev) => prev.filter((w) => w.id !== id));
  }

  function handleRateWord(id: string, outcome: 'repeat' | 'review' | 'mastered') {
    const now = Date.now();
    setWords((prev) =>
      prev.map((w) => {
        if (w.id !== id) return w;
        return {
          ...w,
          status: outcome === 'mastered' ? 'mastered' : 'learning',
          needsRepetition: outcome === 'mastered' ? false : w.needsRepetition,
          reviewCount: w.reviewCount + 1,
          correctCount: outcome === 'repeat' ? w.correctCount : w.correctCount + 1,
          lastReviewedAt: now,
        };
      })
    );
  }

  function handleCompleteDailyChallenge(dateKey: string) {
    setDailyProgress((prev) => {
      if (prev.completedDates.includes(dateKey)) {
        return { ...prev, totalCompleted: prev.totalCompleted + 1 };
      }
      const nextDates = [...prev.completedDates, dateKey].sort();
      let streak = 1;
      const cursor = new Date(`${dateKey}T00:00:00Z`);
      while (true) {
        cursor.setUTCDate(cursor.getUTCDate() - 1);
        const prevStr = cursor.toISOString().slice(0, 10);
        if (nextDates.includes(prevStr)) {
          streak += 1;
        } else {
          break;
        }
      }
      return {
        completedDates: nextDates,
        streak,
        totalCompleted: prev.totalCompleted + 1,
      };
    });
  }

  function handleAuthSuccess(params: {
    user: UserAccount;
    token: string;
    data: SyncedUserData;
    subscribersCount?: number;
    mergeGuestWords?: boolean;
    skipCloudSignOut?: boolean;
  }) {
    // Preserve any latest edits for the previous account before switching
    if (
      currentUser &&
      (currentUser.id !== params.user.id ||
        (currentUser.email &&
          params.user.email &&
          currentUser.email.toLowerCase() !== params.user.email.toLowerCase()))
    ) {
      saveEmailLocalData(currentUser, {
        words,
        savedFiles,
        savedPodcasts,
        savedCustomPodcasts,
        savedStories,
        selectedVoice,
        dailyProgress,
      });
    }

    // Isolate Firebase Google session if logging into a different email account
    if (
      !params.skipCloudSignOut &&
      firebaseUser &&
      firebaseUser.email &&
      params.user.email &&
      firebaseUser.email.toLowerCase() !== params.user.email.toLowerCase()
    ) {
      void signOutCloud();
      setFirebaseUser(null);
      lastHandledCloudUidRef.current = null;
    }

    if (params.user.email) {
      try {
        localStorage.setItem(LAST_LOGIN_EMAIL_KEY, params.user.email.toLowerCase());
      } catch {
        // ignore
      }
    }

    const serverData: SyncedUserData = {
      words: Array.isArray(params.data.words) ? params.data.words : [],
      savedFiles: Array.isArray(params.data.savedFiles) ? params.data.savedFiles : [],
      savedPodcasts: Array.isArray(params.data.savedPodcasts) ? params.data.savedPodcasts : [],
      savedCustomPodcasts: Array.isArray(params.data.savedCustomPodcasts)
        ? params.data.savedCustomPodcasts
        : [],
      savedStories: Array.isArray(params.data.savedStories) ? params.data.savedStories : [],
      selectedVoice: params.data.selectedVoice || 'Kore',
      dailyProgress: params.data.dailyProgress ?? {
        completedDates: [],
        streak: 0,
        totalCompleted: 0,
      },
    };
    const localEmailBackup = loadEmailLocalData(params.user);
    const serverHasData =
      serverData.words.length > 0 ||
      (serverData.savedFiles?.length ?? 0) > 0 ||
      (serverData.savedPodcasts?.length ?? 0) > 0 ||
      (serverData.savedCustomPodcasts?.length ?? 0) > 0 ||
      (serverData.savedStories?.length ?? 0) > 0;
    const localHasData =
      Boolean(localEmailBackup) &&
      (localEmailBackup!.words.length > 0 ||
        (localEmailBackup!.savedFiles?.length ?? 0) > 0 ||
        (localEmailBackup!.savedPodcasts?.length ?? 0) > 0 ||
        (localEmailBackup!.savedCustomPodcasts?.length ?? 0) > 0 ||
        (localEmailBackup!.savedStories?.length ?? 0) > 0);
    const useBackup = localHasData && (!serverHasData || hasPendingAccountSync(params.user));
    let resolvedData = useBackup ? localEmailBackup! : serverData;
    let shouldPushSync = useBackup;

    if (
      params.mergeGuestWords &&
      (words.length > 0 ||
        savedFiles.length > 0 ||
        savedPodcasts.length > 0 ||
        savedCustomPodcasts.length > 0 ||
        savedStories.length > 0)
    ) {
      const seenWords = new Set(resolvedData.words.map((w) => w.word.trim().toLowerCase()));
      const extraWords = words.filter((w) => {
        const key = w.word.trim().toLowerCase();
        if (!key || seenWords.has(key)) return false;
        seenWords.add(key);
        return true;
      });
      const seenFiles = new Set((resolvedData.savedFiles ?? []).map((f) => f.id));
      const extraFiles = savedFiles.filter((f) => !seenFiles.has(f.id));
      const seenPodcasts = new Set((resolvedData.savedPodcasts ?? []).map((p) => p.id));
      const extraPodcasts = savedPodcasts.filter((p) => !seenPodcasts.has(p.id));
      const seenCustom = new Set((resolvedData.savedCustomPodcasts ?? []).map((p) => p.id));
      const extraCustom = savedCustomPodcasts.filter((p) => !seenCustom.has(p.id));
      const seenStories = new Set((resolvedData.savedStories ?? []).map((s) => s.id));
      const extraStories = savedStories.filter((s) => !seenStories.has(s.id));
      if (
        extraWords.length > 0 ||
        extraFiles.length > 0 ||
        extraPodcasts.length > 0 ||
        extraCustom.length > 0 ||
        extraStories.length > 0
      ) {
        resolvedData = {
          ...resolvedData,
          words: [...extraWords, ...resolvedData.words],
          savedFiles: [...extraFiles, ...(resolvedData.savedFiles ?? [])],
          savedPodcasts: [...extraPodcasts, ...(resolvedData.savedPodcasts ?? [])].slice(0, 25),
          savedCustomPodcasts: [
            ...extraCustom,
            ...(resolvedData.savedCustomPodcasts ?? []),
          ].slice(0, 25),
          savedStories: [...extraStories, ...(resolvedData.savedStories ?? [])].slice(0, 30),
        };
        shouldPushSync = true;
      }
    }

    skipNextSyncRef.current = !shouldPushSync;
    setPendingAccountSync(params.user, shouldPushSync);
    setPendingProfileSync(params.user, false);
    saveActiveAccountToStorage(params.user);
    saveEmailLocalData(params.user, resolvedData);

    const nowSyncTs = Date.now();
    const nextStats = computeStudyLevelStats(resolvedData.words, resolvedData.dailyProgress);
    setSavedAccounts(
      upsertSavedAccountRegistry(params.user, {
        provider: 'email',
        xp: nextStats.xp,
        wordsCount: resolvedData.words.length,
        levelNumber: nextStats.levelNumber,
        touchTimestamp: true,
        lastSyncAtMs: nowSyncTs,
        fromCloud: Boolean(params.token),
      })
    );

    setCurrentUser(params.user);
    setAuthToken(params.token || null);
    setWords(resolvedData.words);
    setSavedFiles(resolvedData.savedFiles ?? []);
    setSavedPodcasts(resolvedData.savedPodcasts ?? []);
    setSavedCustomPodcasts(resolvedData.savedCustomPodcasts ?? []);
    setSavedStories(resolvedData.savedStories ?? []);
    setSelectedVoice(resolvedData.selectedVoice || 'Kore');
    setDailyProgress(resolvedData.dailyProgress);
    setCustomFlashcardIds(null);
    setCloudSyncError(null);
    setLastCloudSyncAtMs(params.token ? nowSyncTs : null);
    fetchSharedWords();
    void syncUserLeaderboardEntryToServer(params.user, nextStats).then(() =>
      refreshSubscribersCount()
    );

    const activeFb = auth.currentUser;
    if (
      params.user.email &&
      activeFb &&
      activeFb.email?.toLowerCase() === params.user.email.toLowerCase()
    ) {
      void fetchCloudUserProfileByEmail(params.user.email, activeFb)
        .then((cloudRec) => {
          if (!cloudRec) return;
          setLastCloudSyncAtMs(cloudRec.lastSyncAtMs);
          setCloudSyncError(null);
          if (cloudRec.data.words.length > resolvedData.words.length) {
            const seen = new Set(cloudRec.data.words.map((w) => w.word.trim().toLowerCase()));
            const localExtra = resolvedData.words.filter(
              (w) => !seen.has(w.word.trim().toLowerCase())
            );
            const mergedData: SyncedUserData = {
              ...cloudRec.data,
              words: [...localExtra, ...cloudRec.data.words],
              savedPodcasts:
                (cloudRec.data.savedPodcasts?.length ?? 0) > 0
                  ? cloudRec.data.savedPodcasts
                  : resolvedData.savedPodcasts ?? [],
              savedCustomPodcasts:
                (cloudRec.data.savedCustomPodcasts?.length ?? 0) > 0
                  ? cloudRec.data.savedCustomPodcasts
                  : resolvedData.savedCustomPodcasts ?? [],
              savedStories:
                (cloudRec.data.savedStories?.length ?? 0) > 0
                  ? cloudRec.data.savedStories
                  : resolvedData.savedStories ?? [],
            };
            saveEmailLocalData(params.user, mergedData);
            setWords(mergedData.words);
            setSavedFiles(mergedData.savedFiles ?? []);
            setSavedPodcasts(mergedData.savedPodcasts ?? []);
            setSavedCustomPodcasts(mergedData.savedCustomPodcasts ?? []);
            setSavedStories(mergedData.savedStories ?? []);
            setSelectedVoice(mergedData.selectedVoice || 'Kore');
            setDailyProgress(mergedData.dailyProgress);
          }
        })
        .catch(() => undefined);
    }
  }

  async function handleEmailAuthWithCloud(params: {
    mode?: 'enter' | 'login' | 'register';
    email: string;
    password: string;
    mergeGuestWords: boolean;
    importCurrentWords: boolean;
    guestData: SyncedUserData;
  }): Promise<{
    closeModal: boolean;
    isNewAccount?: boolean;
  }> {
    const cleanEmail = params.email.trim().toLowerCase();
    const shouldIncludeInitialData = params.importCurrentWords || params.mergeGuestWords;
    isHandlingGoogleInteractiveRef.current = true;
    try {
      const response = await fetch('/api/auth/enter', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify({
          email: cleanEmail,
          password: params.password,
          initialData: shouldIncludeInitialData ? params.guestData : undefined,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        user?: UserAccount;
        token?: string;
        data?: SyncedUserData;
        isNewAccount?: boolean;
        subscribersCount?: number;
        error?: string;
      };

      if (!response.ok || !data.user || !data.token || !data.data) {
        throw new Error(data.error || 'تعذر فتح الحساب. يرجى التأكد من البريد والرمز السري.');
      }

      handleAuthSuccess({
        user: data.user,
        token: data.token,
        data: data.data,
        subscribersCount: data.subscribersCount,
        mergeGuestWords: !data.isNewAccount && params.mergeGuestWords,
        skipCloudSignOut: true,
      });

      // Silently link to Firebase immediately without requiring email verification
      if (params.password.length >= 6) {
        void linkOrSignInWithEmailCloud({
          email: cleanEmail,
          password: params.password,
          mode: data.isNewAccount ? 'register' : 'login',
          displayName: data.user.username,
          createIfMissingOnLogin: true,
        })
          .then((fbLink) => {
            if (fbLink.user) {
              setFirebaseUser(fbLink.user);
              lastHandledCloudUidRef.current = fbLink.user.uid;
              return applyFirebaseCloudUser(fbLink.user, false, { throwOnError: false });
            }
            return undefined;
          })
          .catch(() => undefined);
      }

      return {
        closeModal: true,
        isNewAccount: Boolean(data.isNewAccount),
      };
    } finally {
      isHandlingGoogleInteractiveRef.current = false;
    }
  }

  async function handleGoogleSignIn(mergeGuestWords: boolean, loginHint?: string) {
    isHandlingGoogleInteractiveRef.current = true;
    try {
      const fbUser = await signInWithGoogleCloud(loginHint);
      setFirebaseUser(fbUser);
      lastHandledCloudUidRef.current = fbUser.uid;
      await applyFirebaseCloudUser(fbUser, mergeGuestWords, { throwOnError: true });
    } finally {
      isHandlingGoogleInteractiveRef.current = false;
    }
  }

  async function handleManualCloudSyncNow(): Promise<{
    synced: boolean;
    offline?: boolean;
    error?: string;
    lastSyncAtMs?: number;
  }> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        synced: false,
        offline: true,
        error: 'أنت غير متصل بالإنترنت حالياً. البيانات محفوظة محلياً وستتم المزامنة عند عودة الاتصال.',
      };
    }

    if (isCloudSynced && firebaseUser && currentUser) {
      try {
        const res = await syncAccountAndLeaderboardToCloud(firebaseUser, currentUser, {
          words,
          savedFiles,
          savedPodcasts,
          savedCustomPodcasts,
          savedStories,
          selectedVoice,
          dailyProgress,
        });
        if (res.synced) {
          const syncTs = res.lastSyncAtMs ?? Date.now();
          setPendingAccountSync(currentUser, false);
          setPendingProfileSync(currentUser, false);
          setCloudSyncError(null);
          setLastCloudSyncAtMs(syncTs);
          const activeProvider: 'google' | 'email' = firebaseUser.providerData?.some(
            (p) => p.providerId === 'google.com'
          )
            ? 'google'
            : 'email';
          setSavedAccounts(
            upsertSavedAccountRegistry(currentUser, {
              provider: activeProvider,
              xp: studyStats.xp,
              wordsCount: words.length,
              levelNumber: studyStats.levelNumber,
              touchTimestamp: false,
              lastSyncAtMs: syncTs,
              fromCloud: true,
            })
          );
          if (authToken) {
            void fetch('/api/user/data', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                Authorization: `Bearer ${authToken}`,
              },
              credentials: 'include',
              body: JSON.stringify({
                words,
                savedFiles,
                savedPodcasts,
                savedCustomPodcasts,
                savedStories,
                selectedVoice,
                dailyProgress,
              }),
            }).catch(() => undefined);
          }
          await syncUserLeaderboardEntryToServer(currentUser, studyStats);
          await refreshSubscribersCount();
        } else if (res.error) {
          setCloudSyncError(res.error);
        }
        return res;
      } catch (err) {
        const msg = formatFirestoreErrorForUi(err, 'فشلت مزامنة الحساب مع Firestore.');
        setCloudSyncError(msg);
        throw new Error(msg);
      }
    }

    if (currentUser) {
      let effectiveToken = authToken;
      if (!effectiveToken) {
        try {
          const meRes = await fetch('/api/auth/me', { credentials: 'include' });
          if (meRes.ok) {
            const mePayload = (await meRes.json().catch(() => null)) as {
              user?: UserAccount | null;
              token?: string;
            } | null;
            if (
              mePayload?.token &&
              mePayload.user &&
              (mePayload.user.id === currentUser.id ||
                (mePayload.user.email &&
                  currentUser.email &&
                  mePayload.user.email.toLowerCase() === currentUser.email.toLowerCase()))
            ) {
              effectiveToken = mePayload.token;
              setAuthToken(mePayload.token);
            }
          }
        } catch {
          // continue cleanly
        }
      }

      if (effectiveToken) {
        const res = await fetch('/api/user/data', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            Authorization: `Bearer ${effectiveToken}`,
          },
          credentials: 'include',
          body: JSON.stringify({
            words,
            savedFiles,
            savedPodcasts,
            savedCustomPodcasts,
            savedStories,
            selectedVoice,
            dailyProgress,
          }),
        });
        if (!res.ok) {
          return {
            synced: false,
            error: 'تعذر تحديث بيانات البريد على الخادم حالياً.',
          };
        }
        const putPayload = (await res.json().catch(() => ({}))) as {
          lastSyncAtMs?: number;
          subscribersCount?: number;
        };
        const syncTs =
          typeof putPayload.lastSyncAtMs === 'number' ? putPayload.lastSyncAtMs : Date.now();
        setPendingAccountSync(currentUser, false);
        setPendingProfileSync(currentUser, false);
        setCloudSyncError(null);
        setLastCloudSyncAtMs(syncTs);
        saveEmailLocalData(currentUser, {
          words,
          savedFiles,
          savedPodcasts,
          savedCustomPodcasts,
          savedStories,
          selectedVoice,
          dailyProgress,
          updatedAtMs: syncTs,
        });
        setSavedAccounts(
          upsertSavedAccountRegistry(currentUser, {
            provider: 'email',
            xp: studyStats.xp,
            wordsCount: words.length,
            levelNumber: studyStats.levelNumber,
            touchTimestamp: false,
            lastSyncAtMs: syncTs,
            fromCloud: true,
          })
        );
        if (typeof putPayload.subscribersCount === 'number') {
          setSubscribersCount((prev) => Math.max(prev ?? 0, putPayload.subscribersCount!));
        }
        fetchSharedWords();
        await syncUserLeaderboardEntryToServer(currentUser, studyStats);
        await refreshSubscribersCount();
        return { synced: true, lastSyncAtMs: syncTs };
      }
    }

    return {
      synced: false,
      error: 'أعد الدخول بالبريد أو اضغط Google لتنشيط المزامنة السحابية الفورية.',
    };
  }

  async function handleCheckAppUpdateAndSync(forceReload = false): Promise<{
    updated: boolean;
    synced: boolean;
    message: string;
  }> {
    let synced = false;
    if (currentUser && (isCloudSynced || authToken)) {
      const syncRes = await handleManualCloudSyncNow().catch(() => ({ synced: false }));
      synced = Boolean(syncRes.synced);
    }

    const updated = forceCheckAppUpdateRef.current
      ? await forceCheckAppUpdateRef.current({ forceReload }).catch(() => false)
      : false;

    if (updated) {
      return {
        updated: true,
        synced,
        message: 'تم اكتشاف نسخة أحدث وجارٍ تحديث التطبيق الآن...',
      };
    }

    return {
      updated: false,
      synced,
      message: synced
        ? 'التطبيق على أحدث نسخة وتمت مزامنة بيانات بريدك وحفظها بنجاح.'
        : 'التطبيق يعمل بالفعل على أحدث نسخة متصلة.',
    };
  }

  async function handleSwitchAccount(target: SavedAccountRegistryItem) {
    if (currentUser) {
      saveEmailLocalData(currentUser, {
        words,
        savedFiles,
        savedPodcasts,
        savedCustomPodcasts,
        savedStories,
        selectedVoice,
        dailyProgress,
      });
      if (isCloudSynced && firebaseUser) {
        await syncAccountAndLeaderboardToCloud(firebaseUser, currentUser, {
          words,
          savedFiles,
          savedPodcasts,
          savedCustomPodcasts,
          savedStories,
          selectedVoice,
          dailyProgress,
        }).catch(() => undefined);
      }
    }

    let cloudRecord = null;
    const isVerifiedOwnerOfTarget = Boolean(
      firebaseUser &&
        target.email &&
        firebaseUser.email?.toLowerCase() === target.email.toLowerCase()
    );
    if (target.email && isVerifiedOwnerOfTarget) {
      try {
        cloudRecord = await fetchCloudUserProfileByEmail(target.email, firebaseUser);
        setCloudSyncError(null);
      } catch (err) {
        const msg = formatFirestoreErrorForUi(
          err,
          'تعذر استرجاع بيانات الحساب من Firestore.'
        );
        setCloudSyncError(msg);
        throw new Error(msg);
      }
    }

    const nextUser: UserAccount = cloudRecord?.user ?? {
      id: target.id,
      ...(target.email ? { email: target.email } : {}),
      username: target.username,
      ...(target.avatarDataUrl ? { avatarDataUrl: target.avatarDataUrl } : {}),
      createdAt: Date.now(),
    };

    const localData = loadEmailLocalData(nextUser);
    const resolvedData: SyncedUserData = cloudRecord
      ? localData && localData.words.length > cloudRecord.data.words.length
        ? localData
        : {
            ...cloudRecord.data,
            savedPodcasts:
              (cloudRecord.data.savedPodcasts?.length ?? 0) > 0
                ? cloudRecord.data.savedPodcasts
                : localData?.savedPodcasts ?? [],
            savedCustomPodcasts:
              (cloudRecord.data.savedCustomPodcasts?.length ?? 0) > 0
                ? cloudRecord.data.savedCustomPodcasts
                : localData?.savedCustomPodcasts ?? [],
            savedStories:
              (cloudRecord.data.savedStories?.length ?? 0) > 0
                ? cloudRecord.data.savedStories
                : localData?.savedStories ?? [],
          }
      : localData ?? {
          words: [],
          savedFiles: [],
          savedPodcasts: [],
          savedCustomPodcasts: [],
          savedStories: [],
          selectedVoice: 'Kore' as VoiceName,
          dailyProgress: { completedDates: [], streak: 0, totalCompleted: 0 },
        };

    const isDifferentTarget =
      Boolean(currentUser) &&
      currentUser!.id !== target.id &&
      (!currentUser!.email ||
        !target.email ||
        currentUser!.email.toLowerCase() !== target.email.toLowerCase());

    if (isDifferentTarget) {
      // Clear previous user's HTTP-only session cookie so reloading never restores the old account
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        credentials: 'include',
      }).catch(() => undefined);
    }

    skipNextSyncRef.current = true;
    skipNextCloudSyncRef.current = true;
    saveActiveAccountToStorage(nextUser);
    saveEmailLocalData(nextUser, resolvedData);
    if (nextUser.email) {
      try {
        localStorage.setItem(LAST_LOGIN_EMAIL_KEY, nextUser.email.toLowerCase());
      } catch {
        // ignore
      }
    }

    const nextStats = computeStudyLevelStats(resolvedData.words, resolvedData.dailyProgress);
    setAuthToken(isDifferentTarget ? null : authToken);
    setCurrentUser(nextUser);
    setWords(resolvedData.words);
    setSavedFiles(resolvedData.savedFiles ?? []);
    setSavedPodcasts(resolvedData.savedPodcasts ?? []);
    setSavedCustomPodcasts(resolvedData.savedCustomPodcasts ?? []);
    setSavedStories(resolvedData.savedStories ?? []);
    setSelectedVoice(resolvedData.selectedVoice || 'Kore');
    setDailyProgress(resolvedData.dailyProgress);
    setCustomFlashcardIds(null);
    setLastCloudSyncAtMs(cloudRecord?.lastSyncAtMs ?? target.lastSyncAtMs ?? null);
    setSavedAccounts(
      upsertSavedAccountRegistry(nextUser, {
        provider: target.provider,
        xp: nextStats.xp,
        wordsCount: resolvedData.words.length,
        levelNumber: nextStats.levelNumber,
        touchTimestamp: true,
        ...(cloudRecord?.lastSyncAtMs ? { lastSyncAtMs: cloudRecord.lastSyncAtMs } : {}),
        ...(cloudRecord ? { fromCloud: true } : {}),
      })
    );

    if (target.provider === 'google') {
      const fbCurrent = auth.currentUser;
      if (
        fbCurrent &&
        target.email &&
        fbCurrent.email?.toLowerCase() === target.email.toLowerCase()
      ) {
        setFirebaseUser(fbCurrent);
        lastHandledCloudUidRef.current = fbCurrent.uid;
        await applyFirebaseCloudUser(fbCurrent, false, { throwOnError: true });
      } else {
        await handleGoogleSignIn(false, target.email);
      }
    } else if (
      firebaseUser &&
      (!target.email || firebaseUser.email?.toLowerCase() !== target.email.toLowerCase())
    ) {
      await signOutCloud();
      setFirebaseUser(null);
      lastHandledCloudUidRef.current = null;
    }
  }

  async function handleDeleteAccount() {
    // Cloud first: if it fails, the account stays and the user can retry.
    await deleteCloudAccount();
    const res = await fetch('/api/auth/delete-account', {
      method: 'POST',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      credentials: 'include',
    });
    if (!res.ok && res.status !== 401) throw new Error('delete failed');
    localStorage.clear();
    window.location.reload();
  }

  async function handleLogout() {
    if (currentUser) {
      saveEmailLocalData(currentUser, {
        words,
        savedFiles,
        savedPodcasts,
        savedCustomPodcasts,
        savedStories,
        selectedVoice,
        dailyProgress,
      });
    }
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        credentials: 'include',
      });
    } catch {
      // continue local state reset
    }
    await signOutCloud();
    lastHandledCloudUidRef.current = null;
    setFirebaseUser(null);
    // Clear ONLY active session pointer; keep each email's local & server data intact
    saveActiveAccountToStorage(null);
    setCurrentUser(null);
    setAuthToken(null);
    setWords(loadGuestWords());
    setSavedFiles(loadGuestSavedFiles());
    setSavedPodcasts(loadGuestSavedPodcasts());
    setSavedCustomPodcasts(loadGuestSavedCustomPodcasts());
    setSavedStories(loadGuestSavedStories());
    setSelectedVoice(loadGuestVoice());
    setDailyProgress(loadGuestDailyProgress());
    setCustomFlashcardIds(null);
    fetchSharedWords();
  }

  function handleExportBackupJson() {
    const todayStr = new Date().toISOString().slice(0, 10);
    const payload = {
      app: 'English Card',
      backupVersion: 1,
      exportedAt: new Date().toISOString(),
      account: currentUser
        ? {
            id: currentUser.id,
            email: currentUser.email ?? null,
            username: currentUser.username,
            avatarDataUrl: currentUser.avatarDataUrl,
            createdAt: currentUser.createdAt,
          }
        : {
            email: null,
            username: guestProfile.username,
            avatarDataUrl: guestProfile.avatarDataUrl,
          },
      xp: studyStats.xp,
      studyStats,
      words,
      savedFiles,
      savedPodcasts,
      savedCustomPodcasts,
      savedStories,
      selectedVoice,
      dailyProgress,
      preferences: {
        theme,
        autoColorCards,
        reminderSettings,
        guestProfile,
      },
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `english-card-backup-${todayStr}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleImportBackupJson(rawJson: string): Promise<{
    wordsCount: number;
    xp: number;
    syncedToEmail: string | null;
  }> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      throw new Error('تعذر قراءة الملف: تأكد أنه ملف JSON صالح للنسخة الاحتياطية.');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('تنسيق ملف النسخة الاحتياطية غير صالح.');
    }

    const record = parsed as Record<string, unknown>;
    if (!Array.isArray(record.words)) {
      throw new Error('ملف النسخة الاحتياطية لا يحتوي على قائمة الكلمات المحفوظة.');
    }

    const validPos = new Set(['noun', 'verb', 'adjective', 'adverb', 'phrase', 'other']);
    const validLevels = new Set(['beginner', 'intermediate', 'advanced']);
    const validVoices: VoiceName[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];

    const restoredWords: VocabWord[] = [];
    const seenWords = new Set<string>();
    const now = Date.now();

    record.words.forEach((rawItem, idx) => {
      if (!rawItem || typeof rawItem !== 'object') return;
      const w = rawItem as Record<string, unknown>;
      const wordText = typeof w.word === 'string' ? w.word.trim() : '';
      const arabicMeaning = typeof w.arabicMeaning === 'string' ? w.arabicMeaning.trim() : '';
      if (!wordText || !arabicMeaning) return;
      const dedupeKey = wordText.toLowerCase();
      if (seenWords.has(dedupeKey)) return;
      seenWords.add(dedupeKey);

      const posRaw = typeof w.partOfSpeech === 'string' ? w.partOfSpeech : 'other';
      const levelRaw = typeof w.level === 'string' ? w.level : 'beginner';
      const statusRaw = w.status === 'mastered' ? 'mastered' : 'learning';

      restoredWords.push({
        id:
          typeof w.id === 'string' && w.id.trim()
            ? w.id.trim()
            : `restored-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        word: wordText,
        arabicMeaning,
        partOfSpeech: (validPos.has(posRaw) ? posRaw : 'other') as VocabWord['partOfSpeech'],
        phonetic: typeof w.phonetic === 'string' ? w.phonetic : '',
        ...(typeof w.phoneticUs === 'string' ? { phoneticUs: w.phoneticUs } : {}),
        ...(typeof w.phoneticUk === 'string' ? { phoneticUk: w.phoneticUk } : {}),
        ...(typeof w.spellingUk === 'string' ? { spellingUk: w.spellingUk } : {}),
        exampleEn: typeof w.exampleEn === 'string' ? w.exampleEn : '',
        exampleAr: typeof w.exampleAr === 'string' ? w.exampleAr : '',
        level: (validLevels.has(levelRaw) ? levelRaw : 'beginner') as VocabWord['level'],
        deck:
          typeof w.deck === 'string' && w.deck.trim() ? w.deck.trim() : 'مفرداتي المستعادة',
        status: statusRaw,
        reviewCount:
          typeof w.reviewCount === 'number' && Number.isFinite(w.reviewCount) && w.reviewCount >= 0
            ? Math.round(w.reviewCount)
            : 0,
        correctCount:
          typeof w.correctCount === 'number' &&
          Number.isFinite(w.correctCount) &&
          w.correctCount >= 0
            ? Math.round(w.correctCount)
            : 0,
        createdAt:
          typeof w.createdAt === 'number' && Number.isFinite(w.createdAt) ? w.createdAt : now,
        ...(typeof w.lastReviewedAt === 'number' && Number.isFinite(w.lastReviewedAt)
          ? { lastReviewedAt: w.lastReviewedAt }
          : {}),
        ...(typeof w.needsRepetition === 'boolean' ? { needsRepetition: w.needsRepetition } : {}),
        ...(typeof w.dictationMistakes === 'number' && Number.isFinite(w.dictationMistakes)
          ? { dictationMistakes: Math.max(0, Math.round(w.dictationMistakes)) }
          : {}),
        ...(w.usageContext && typeof w.usageContext === 'object'
          ? { usageContext: w.usageContext as VocabWord['usageContext'] }
          : {}),
      });
    });

    const restoredSavedFiles: SavedSourceFile[] = Array.isArray(record.savedFiles)
      ? record.savedFiles
          .filter((item): item is SavedSourceFile => Boolean(item && typeof item === 'object'))
          .map((f, idx) => ({
            id:
              typeof f.id === 'string' && f.id.trim()
                ? f.id.trim()
                : `file-restored-${now}-${idx}`,
            title: typeof f.title === 'string' && f.title.trim() ? f.title.trim() : 'ملف محفوظ',
            mode: f.mode === 'image' || f.mode === 'file' ? f.mode : 'text',
            ...(typeof f.fileSizeBytes === 'number' ? { fileSizeBytes: f.fileSizeBytes } : {}),
            sourceSummary: typeof f.sourceSummary === 'string' ? f.sourceSummary : '',
            ...(typeof f.preservedLayoutText === 'string'
              ? { preservedLayoutText: f.preservedLayoutText }
              : {}),
            wordsCount: typeof f.wordsCount === 'number' ? f.wordsCount : 0,
            createdAt: typeof f.createdAt === 'number' ? f.createdAt : now,
          }))
      : [];

    const rawVoice = record.selectedVoice;
    const restoredVoice: VoiceName =
      typeof rawVoice === 'string' && validVoices.includes(rawVoice as VoiceName)
        ? (rawVoice as VoiceName)
        : selectedVoice;

    const rawDaily =
      record.dailyProgress && typeof record.dailyProgress === 'object'
        ? (record.dailyProgress as Record<string, unknown>)
        : null;
    const restoredDailyProgress: DailyChallengeProgress = rawDaily
      ? {
          completedDates: Array.isArray(rawDaily.completedDates)
            ? rawDaily.completedDates.filter((d): d is string => typeof d === 'string')
            : [],
          streak:
            typeof rawDaily.streak === 'number' && Number.isFinite(rawDaily.streak)
              ? Math.max(0, Math.round(rawDaily.streak))
              : 0,
          totalCompleted:
            typeof rawDaily.totalCompleted === 'number' &&
            Number.isFinite(rawDaily.totalCompleted)
              ? Math.max(0, Math.round(rawDaily.totalCompleted))
              : 0,
        }
      : { completedDates: [], streak: 0, totalCompleted: 0 };

    const restoredPodcasts = Array.isArray(record.savedPodcasts)
      ? (record.savedPodcasts as PodcastArticle[]).slice(0, 25)
      : savedPodcasts;
    const restoredCustomPodcasts = Array.isArray(record.savedCustomPodcasts)
      ? (record.savedCustomPodcasts as SavedCustomPodcastItem[]).slice(0, 25)
      : savedCustomPodcasts;
    const restoredStories = Array.isArray(record.savedStories)
      ? (record.savedStories as EnglishStory[]).slice(0, 30)
      : savedStories;

    const restoredData: SyncedUserData = {
      words: restoredWords,
      savedFiles: restoredSavedFiles,
      savedPodcasts: restoredPodcasts,
      savedCustomPodcasts: restoredCustomPodcasts,
      savedStories: restoredStories,
      selectedVoice: restoredVoice,
      dailyProgress: restoredDailyProgress,
    };

    // Restore optional UI & reminder preferences
    const rawPrefs =
      record.preferences && typeof record.preferences === 'object'
        ? (record.preferences as Record<string, unknown>)
        : null;
    if (rawPrefs) {
      if (rawPrefs.theme === 'light' || rawPrefs.theme === 'dark') {
        setTheme(rawPrefs.theme);
        try {
          localStorage.setItem(THEME_STORAGE_KEY, rawPrefs.theme);
        } catch {
          // ignore
        }
      }
      if (typeof rawPrefs.autoColorCards === 'boolean') {
        setAutoColorCards(rawPrefs.autoColorCards);
        try {
          localStorage.setItem(AUTO_COLOR_STORAGE_KEY, String(rawPrefs.autoColorCards));
        } catch {
          // ignore
        }
      }
      if (rawPrefs.reminderSettings && typeof rawPrefs.reminderSettings === 'object') {
        const nextRem = rawPrefs.reminderSettings as ReminderSettings;
        if (typeof nextRem.enabled === 'boolean' && typeof nextRem.time === 'string') {
          setReminderSettings(nextRem);
          try {
            localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(nextRem));
          } catch {
            // ignore
          }
        }
      }
      if (rawPrefs.guestProfile && typeof rawPrefs.guestProfile === 'object') {
        const nextGuest = rawPrefs.guestProfile as GuestProfile;
        if (typeof nextGuest.username === 'string' && nextGuest.username.trim().length >= 2) {
          const cleanGuest: GuestProfile = {
            username: nextGuest.username.trim(),
            ...(typeof nextGuest.avatarDataUrl === 'string'
              ? { avatarDataUrl: nextGuest.avatarDataUrl }
              : {}),
          };
          setGuestProfile(cleanGuest);
          try {
            localStorage.setItem(GUEST_PROFILE_STORAGE_KEY, JSON.stringify(cleanGuest));
          } catch {
            // ignore
          }
        }
      }
    }

    const rawBackupAcc =
      record.account && typeof record.account === 'object'
        ? (record.account as Record<string, unknown>)
        : null;
    const backupEmail =
      rawBackupAcc && typeof rawBackupAcc.email === 'string' && rawBackupAcc.email.trim()
        ? rawBackupAcc.email.trim().toLowerCase()
        : null;
    const backupUsername =
      rawBackupAcc && typeof rawBackupAcc.username === 'string' && rawBackupAcc.username.trim().length >= 2
        ? rawBackupAcc.username.trim()
        : null;
    const backupAvatar =
      rawBackupAcc && typeof rawBackupAcc.avatarDataUrl === 'string'
        ? rawBackupAcc.avatarDataUrl
        : undefined;

    if (currentUser && authToken) {
      // Prevent debounced sync from firing redundantly while we immediately persist
      skipNextSyncRef.current = true;
    }

    // 1. Immediate Page State Restore
    setWords(restoredWords);
    setSavedFiles(restoredSavedFiles);
    setSavedPodcasts(restoredPodcasts);
    setSavedCustomPodcasts(restoredCustomPodcasts);
    setSavedStories(restoredStories);
    setSelectedVoice(restoredVoice);
    setDailyProgress(restoredDailyProgress);
    setCustomFlashcardIds(null);
    setSharedFlashcardWords(null);

    const restoredStats = computeStudyLevelStats(restoredWords, restoredDailyProgress);
    let syncedToEmail: string | null = null;

    // 2. Immediate App LocalStorage Restore
    if (!currentUser) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(restoredWords));
        localStorage.setItem(SAVED_FILES_STORAGE_KEY, JSON.stringify(restoredSavedFiles));
        localStorage.setItem(SAVED_PODCASTS_STORAGE_KEY, JSON.stringify(restoredPodcasts));
        localStorage.setItem(
          SAVED_CUSTOM_PODCASTS_STORAGE_KEY,
          JSON.stringify(restoredCustomPodcasts)
        );
        localStorage.setItem(SAVED_STORIES_STORAGE_KEY, JSON.stringify(restoredStories));
        localStorage.setItem(VOICE_STORAGE_KEY, restoredVoice);
        localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(restoredDailyProgress));
      } catch {
        // ignore storage quota errors
      }
      if (backupEmail) {
        const targetEmailAccount: UserAccount = {
          id: backupEmail,
          email: backupEmail,
          username: backupUsername || backupEmail.split('@')[0],
          ...(backupAvatar ? { avatarDataUrl: backupAvatar } : {}),
          createdAt: now,
        };
        saveEmailLocalData(targetEmailAccount, restoredData);
        setPendingAccountSync(targetEmailAccount, true);
      }
    } else {
      let targetUser: UserAccount = currentUser;
      if (backupUsername) {
        targetUser = {
          ...currentUser,
          username: backupUsername,
          ...(backupAvatar !== undefined ? { avatarDataUrl: backupAvatar } : {}),
        };
        setCurrentUser(targetUser);
      }
      saveActiveAccountToStorage(targetUser);
      saveEmailLocalData(targetUser, restoredData);
      setPendingAccountSync(targetUser, true);

      if (backupEmail && backupEmail !== (currentUser.email || '').toLowerCase()) {
        const backupAccount: UserAccount = {
          id: backupEmail,
          email: backupEmail,
          username: backupUsername || backupEmail.split('@')[0],
          ...(backupAvatar ? { avatarDataUrl: backupAvatar } : {}),
          createdAt: now,
        };
        saveEmailLocalData(backupAccount, restoredData);
        setPendingAccountSync(backupAccount, true);
      }

      // 3. Immediate Email / Cloud Sync
      if (firebaseUser) {
        skipNextCloudSyncRef.current = true;
        try {
          const cloudSyncRes = await syncAccountAndLeaderboardToCloud(
            firebaseUser,
            targetUser,
            restoredData
          );
          if (cloudSyncRes.synced) {
            setPendingAccountSync(targetUser, false);
            setPendingProfileSync(targetUser, false);
            syncedToEmail = targetUser.email || targetUser.username;
          }
        } catch {
          // Offline fallback already saved locally with pending sync flag
        }
      }

      if (authToken) {
        try {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            Authorization: `Bearer ${authToken}`,
          };

          const dataRes = await fetch('/api/user/data', {
            method: 'PUT',
            headers,
            credentials: 'include',
            body: JSON.stringify(restoredData),
          });

          if (dataRes.ok) {
            setPendingAccountSync(targetUser, false);
            syncedToEmail = targetUser.email || targetUser.username;
            fetchSharedWords();
          }

          if (backupUsername) {
            const profileRes = await fetch('/api/user/profile', {
              method: 'PUT',
              headers,
              credentials: 'include',
              body: JSON.stringify({
                username: targetUser.username,
                avatarDataUrl: targetUser.avatarDataUrl,
              }),
            });
            if (profileRes.ok) {
              const profilePayload = (await profileRes.json().catch(() => ({}))) as {
                user?: UserAccount;
                token?: string;
              };
              if (profilePayload.user) {
                saveActiveAccountToStorage(profilePayload.user);
                setCurrentUser(profilePayload.user);
              }
              if (profilePayload.token) {
                setAuthToken(profilePayload.token);
              }
              setPendingProfileSync(targetUser, false);
            }
          }
        } catch {
          // Offline fallback already saved locally with pending sync flag
        }
      }
    }

    return {
      wordsCount: restoredWords.length,
      xp: restoredStats.xp,
      syncedToEmail,
    };
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onPrefetchTab={prefetchTabChunk}
        totalWords={words.length}
        sharedWordsCount={sharedWords.length}
        currentUser={currentUser}
        displayName={displayName}
        displayAvatar={displayAvatar}
        studyStats={studyStats}
        onOpenAccountModal={() => {
          setAccountModalInitialView('account');
          setIsAccountModalOpen(true);
        }}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
      />

      {cloudSyncError && (
        <div
          role="alert"
          className="border-b border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/60 px-4 py-2.5 sm:px-6"
        >
          <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200 font-medium">
              <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>{cloudSyncError}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void refreshSubscribersCount()}
                className="rounded-md border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 cursor-pointer"
              >
                إعادة المحاولة
              </button>
              <button
                type="button"
                onClick={() => setCloudSyncError(null)}
                aria-label="إغلاق رسالة الخطأ"
                className="rounded-md p-1 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {activeReminderAlert && (
        <div
          role="status"
          className="border-b border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/60 px-4 py-3 sm:px-6"
        >
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Bell className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs sm:text-sm font-bold text-blue-950 dark:text-blue-100">
                  {activeReminderAlert.title}
                </p>
                <p className="text-xs text-blue-800 dark:text-blue-300 mt-0.5">
                  {activeReminderAlert.body}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveReminderAlert(null);
                  setActiveTab('flashcards');
                }}
                className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
              >
                ابدأ مراجعة البطاقات
              </button>
              <button
                type="button"
                onClick={() => setActiveReminderAlert(null)}
                aria-label="إغلاق التنبيه"
                className="rounded-lg p-1.5 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1">
        {activeTab === 'extract' && (
          <ExtractorView
            existingWordsLower={existingWordsLower}
            existingDecks={decks}
            selectedVoice={selectedVoice}
            subscribersCount={subscribersCount}
            autoColorCards={autoColorCards}
            onSaveWords={handleSaveExtractedWords}
            onRecordSavedFile={handleRecordSavedFile}
            onGoToFlashcards={() => {
              setSharedFlashcardWords(null);
              setCustomFlashcardIds(null);
              setActiveTab('flashcards');
            }}
            onGoToList={() => setActiveTab('list')}
          />
        )}

        <Suspense fallback={<ViewLoadingFallback />}>
          {activeTab === 'dictionary' && (
            <DictionaryTranslatorView
              existingWordsLower={existingWordsLower}
              selectedVoice={selectedVoice}
              autoColorCards={autoColorCards}
              onSaveWords={handleSaveExtractedWords}
              onGoToFlashcards={() => {
                setSharedFlashcardWords(null);
                setCustomFlashcardIds(null);
                setActiveTab('flashcards');
              }}
            />
          )}

          {activeTab === 'list' && (
            <WordListView
              words={words}
              decks={decks}
              selectedVoice={selectedVoice}
              autoColorCards={autoColorCards}
              onUpdateWord={handleUpdateWord}
              onDeleteWord={handleDeleteWord}
              onAddManualWord={handleAddManualWord}
              onPracticeDeck={(deck, selectedIds) => {
                setSharedFlashcardWords(null);
                if (selectedIds && selectedIds.length > 0) {
                  setCustomFlashcardIds(selectedIds);
                  setFlashcardDeckFilter('all');
                } else {
                  setCustomFlashcardIds(null);
                  setFlashcardDeckFilter(deck);
                }
                setActiveTab('flashcards');
              }}
              onGoToExtract={() => setActiveTab('extract')}
            />
          )}

          {activeTab === 'shared' && (
            <SharedWordsView
              sharedWords={sharedWords}
              personalWords={words}
              isLoading={isLoadingSharedWords}
              isReclassifying={isReclassifyingShared}
              existingWordsLower={existingWordsLower}
              selectedVoice={selectedVoice}
              autoColorCards={autoColorCards}
              accountStorageKey={
                currentUser ? currentUser.email?.toLowerCase() || currentUser.id : 'guest'
              }
              savedPodcasts={savedPodcasts}
              savedCustomPodcasts={savedCustomPodcasts}
              savedStories={savedStories}
              onSavedPodcastsChange={setSavedPodcasts}
              onSavedCustomPodcastsChange={setSavedCustomPodcasts}
              onSavedStoriesChange={setSavedStories}
              onRefresh={fetchSharedWords}
              onReclassifyLevels={handleReclassifySharedWords}
              onSaveToPersonalList={handleSaveSharedToPersonal}
              onSaveExtractedWords={handleSaveExtractedWords}
              onStudyAsFlashcards={(studyItems) => {
                setCustomFlashcardIds(null);
                setSharedFlashcardWords(studyItems);
                setActiveTab('flashcards');
              }}
              onGoToExtract={() => setActiveTab('extract')}
            />
          )}

          {activeTab === 'flashcards' && (
            <FlashcardsView
              words={words}
              decks={decks}
              initialDeckFilter={flashcardDeckFilter}
              customWordIds={customFlashcardIds}
              onClearCustomWordIds={() => setCustomFlashcardIds(null)}
              overrideWords={sharedFlashcardWords}
              overrideLabel="المكتبة"
              onExitOverride={() => setSharedFlashcardWords(null)}
              selectedVoice={selectedVoice}
              autoColorCards={autoColorCards}
              onChangeVoice={setSelectedVoice}
              onRateWord={handleRateWord}
              onUpdateWord={handleUpdateWord}
              onGoToExtract={() => setActiveTab('extract')}
              onGoToQuiz={() => {
                setPracticeSubTab('quiz');
                setActiveTab('practice');
              }}
            />
          )}

          {activeTab === 'practice' && (
            <PracticeHubView
              subTab={practiceSubTab}
              onChangeSubTab={setPracticeSubTab}
              words={words}
              existingWordsLower={existingWordsLower}
              selectedVoice={selectedVoice}
              dailyProgress={dailyProgress}
              onCompleteDaily={handleCompleteDailyChallenge}
              onSaveNewWords={handleSaveExtractedWords}
              onRateWord={handleRateWord}
              onUpdateWord={handleUpdateWord}
              onGoToExtract={() => setActiveTab('extract')}
              chatMessages={chatMessages}
              onChangeChatMessages={setChatMessages}
              chatMode={chatMode}
              onChangeChatMode={setChatMode}
            />
          )}

          {activeTab === 'grammar' && (
            <GrammarView
              selectedVoice={selectedVoice}
              existingWordsLower={existingWordsLower}
              onSaveWords={handleSaveExtractedWords}
              accountStorageKey={
                currentUser ? currentUser.email?.toLowerCase() || currentUser.id : 'guest'
              }
            />
          )}
        </Suspense>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-colors">
        <div className="mx-auto flex max-w-[1200px] flex-col sm:flex-row items-center justify-between gap-2 px-4 py-4 sm:px-6 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
              <img
                src={appIconUrl}
                alt="English Card"
                referrerPolicy="no-referrer"
                className="h-5 w-5 rounded-md object-cover"
              />
              <span>
                <span dir="ltr" className="font-en">English Card</span> — منصة تعلم اللغة الإنجليزية
              </span>
            </span>
            {subscribersCount !== null && (
              <span className="tabular-nums text-slate-600 dark:text-slate-400">
                · المشتركون: <strong className="text-slate-900 dark:text-white">{subscribersCount}</strong>
              </span>
            )}
          </div>
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            تصميم: المهندس علي درويش
          </span>
        </div>
      </footer>

      {/* User-to-User Chat & Voice Drawer (AI Tutor stays strictly inside Practice Hub) */}
      {isCommunityDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 dark:bg-slate-950/70 backdrop-blur-[1px]"
          onClick={() => setIsCommunityDrawerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="تواصل المستخدمين بالصوت والدردشة"
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-4xl flex-col bg-white dark:bg-slate-900 shadow-2xl border-s border-slate-200 dark:border-slate-800"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  المراسلة الشخصية وغرف التواصل — صوت وكتابة
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تواصل شخصياً (1 إلى 1) أو في غرف مباشرة صوتياً ونصياً مع المتعلمين الآخرين
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCommunityDrawerOpen(false)}
                aria-label="إغلاق نافذة التواصل"
                className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 flex flex-col">
              <Suspense fallback={<ViewLoadingFallback />}>
                <DirectMessagingView
                  compact
                  currentUser={currentUser}
                  firebaseUser={firebaseUser}
                  authToken={authToken}
                  isCloudSynced={isCloudSynced}
                  displayName={displayName}
                  displayAvatar={displayAvatar}
                  initialPeer={selectedChatPeer}
                  initialRoomId={initialCommunityRoomId}
                  onGoogleSignIn={() => handleGoogleSignIn(true).then(() => undefined)}
                  onOpenAccountModal={() => {
                    setIsCommunityDrawerOpen(false);
                    setAccountModalInitialView('account');
                    setIsAccountModalOpen(true);
                  }}
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {isAccountModalOpen && (
        <Suspense fallback={null}>
          <AccountModal
            isOpen={isAccountModalOpen}
            initialView={accountModalInitialView}
            onClose={() => setIsAccountModalOpen(false)}
            currentUser={currentUser}
            displayName={displayName}
            displayAvatar={displayAvatar}
            studyStats={studyStats}
            currentGuestData={{
              words,
              savedFiles,
              savedPodcasts,
              savedCustomPodcasts,
              savedStories,
              selectedVoice,
              dailyProgress,
            }}
            subscribersCount={subscribersCount}
            savedAccounts={savedAccounts}
            onAuthSuccess={handleAuthSuccess}
            onEmailAuth={handleEmailAuthWithCloud}
            onSendCloudPasswordReset={sendPasswordResetEmailCloud}
            onGoogleSignIn={handleGoogleSignIn}
            onSwitchAccount={handleSwitchAccount}
            onManualCloudSyncNow={handleManualCloudSyncNow}
            isCloudSynced={isCloudSynced}
            hasServerSession={Boolean(authToken)}
            cloudSyncError={cloudSyncError}
            lastCloudSyncAtMs={lastCloudSyncAtMs}
            onLogout={handleLogout}
            onDeleteAccount={handleDeleteAccount}
            onDeleteSavedFile={handleDeleteSavedFile}
            onOpenSettings={() => setIsSettingsModalOpen(true)}
            unreadPeerUids={unreadPeerUids}
            onCloudEntriesCountChange={(count) => {
              setSubscribersCount((prev) => {
                const next = prev !== null ? Math.max(prev, count) : count;
                try {
                  localStorage.setItem('mufradat_subscribers_count_v1', String(next));
                } catch {
                  // ignore
                }
                return next;
              });
            }}
            onStartDirectChat={(peer) => {
              setSelectedChatPeer({ ...peer });
              setIsCommunityDrawerOpen(true);
            }}
          />
        </Suspense>
      )}

      {isSettingsModalOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            isOpen={isSettingsModalOpen}
            onClose={() => setIsSettingsModalOpen(false)}
            currentUser={currentUser}
            displayName={displayName}
            displayAvatar={displayAvatar}
            studyStats={studyStats}
            wordsCount={words.length}
            theme={theme}
            onChangeTheme={setTheme}
            autoColorCards={autoColorCards}
            onChangeAutoColorCards={setAutoColorCards}
            reminderSettings={reminderSettings}
            onChangeReminderSettings={setReminderSettings}
            onTestReminder={() => fireStudyReminder(true)}
            onSaveProfile={handleSaveProfile}
            onExportBackup={handleExportBackupJson}
            onImportBackup={handleImportBackupJson}
            onOpenAccountModal={() => {
              setAccountModalInitialView('account');
              setIsAccountModalOpen(true);
            }}
            onOpenCommunityChat={() => setIsCommunityDrawerOpen(true)}
            onOpenLeaderboard={() => {
              setAccountModalInitialView('leaderboard');
              setIsAccountModalOpen(true);
            }}
            onCheckAppUpdateAndSync={handleCheckAppUpdateAndSync}
            activeAppVersion={activeAppVersion}
          />
        </Suspense>
      )}
      {isApplyingAppUpdate && (
        <div
          role="status"
          className="fixed bottom-4 end-4 z-50 flex items-center gap-2 rounded-xl border border-blue-400/50 bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-xl"
        >
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span>جارٍ تحديث التطبيق إلى أحدث نسخة...</span>
        </div>
      )}
      {!isApplyingAppUpdate && manualUpdateReadyVersion && (
        <div
          role="status"
          className="fixed bottom-4 end-4 z-50 flex items-center gap-2.5 rounded-xl border border-emerald-400/60 bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xl"
        >
          <RefreshCw className="h-4 w-4 shrink-0" />
          <span>يتوفر تحديث جديد للتطبيق</span>
          <button
            type="button"
            onClick={() => void handleCheckAppUpdateAndSync(true)}
            className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-extrabold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
          >
            تحديث الآن
          </button>
          <button
            type="button"
            aria-label="إغلاق إشعار التحديث"
            onClick={() => setManualUpdateReadyVersion(null)}
            className="rounded-md p-0.5 text-white/80 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}
