import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Cloud,
  Flame,
  Loader2,
  Medal,
  MessageCircle,
  RefreshCw,
  Sparkles,
  Trophy,
  UserPlus,
} from 'lucide-react';
import { DirectChatPeer, LeaderboardEntry, StudyLevelInfo, UserAccount } from '../types/vocab';
import {
  fetchCloudLeaderboardEntries,
  loadCachedCloudLeaderboard,
  saveCachedCloudLeaderboard,
  subscribeCloudLeaderboard,
} from '../utils/cloudSync';
import { formatFirestoreErrorForUi } from '../utils/firestoreErrors';
import { UserAvatar } from './UserAvatar';

interface LeaderboardViewProps {
  currentUser: UserAccount | null;
  displayName: string;
  displayAvatar?: string;
  studyStats: StudyLevelInfo;
  isCloudSynced?: boolean;
  compact?: boolean;
  unreadPeerUids?: Set<string>;
  onCloudEntriesCountChange?: (totalCount: number) => void;
  onStartDirectChat?: (peer: DirectChatPeer) => void;
  onOpenAccountModal: () => void;
  onOpenSettings: () => void;
}

export function LeaderboardView({
  currentUser,
  displayName,
  displayAvatar,
  studyStats,
  isCloudSynced = false,
  compact = false,
  unreadPeerUids,
  onCloudEntriesCountChange,
  onStartDirectChat,
  onOpenAccountModal,
  onOpenSettings,
}: LeaderboardViewProps) {
  const [serverEntries, setServerEntries] = useState<LeaderboardEntry[]>([]);
  const [cloudEntries, setCloudEntries] = useState<LeaderboardEntry[]>([]);
  const [cachedEntries, setCachedEntries] = useState<LeaderboardEntry[]>(() =>
    loadCachedCloudLeaderboard()
  );
  const [isLoadingServer, setIsLoadingServer] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchLeaderboard = useCallback(async () => {
    setErrorMsg(null);
    setIsLoadingServer(true);
    let firestoreErrMsg: string | null = null;
    try {
      const [serverRes, cloudLbRes] = await Promise.all([
        fetch('/api/leaderboard').catch(() => null),
        fetchCloudLeaderboardEntries(500).catch((err) => {
          firestoreErrMsg = formatFirestoreErrorForUi(
            err,
            'تعذر قراءة قائمة المتصدرين من Firestore.'
          );
          return null;
        }),
      ]);

      if (Array.isArray(cloudLbRes)) {
        setCloudEntries(cloudLbRes);
      }

      if (serverRes) {
        const data = (await serverRes.json().catch(() => ({}))) as {
          entries?: LeaderboardEntry[];
          error?: string;
        };
        if (serverRes.ok) {
          setServerEntries(Array.isArray(data.entries) ? data.entries : []);
        } else if (firestoreErrMsg) {
          throw new Error(firestoreErrMsg);
        }
      }

      if (firestoreErrMsg) {
        setErrorMsg(firestoreErrMsg);
      }
    } catch (err) {
      const fallback = loadCachedCloudLeaderboard();
      if (fallback.length > 0) {
        setCachedEntries(fallback);
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : formatFirestoreErrorForUi(err, 'تعذر تحميل قائمة المتصدرين من Firestore.')
      );
    } finally {
      setIsLoadingServer(false);
    }
  }, []);

  useEffect(() => {
    void fetchLeaderboard();
  }, [fetchLeaderboard, isCloudSynced]);

  useEffect(() => {
    const unsub = subscribeCloudLeaderboard(
      (entriesList) => {
        setCloudEntries(entriesList);
        setErrorMsg(null);
      },
      (err) => {
        setErrorMsg(
          formatFirestoreErrorForUi(err, 'تعذر تحديث قائمة المتصدرين مباشرة من Firestore.')
        );
      },
      500
    );
    return () => unsub();
  }, [isCloudSynced]);



  const entries = useMemo<LeaderboardEntry[]>(() => {
    const list: LeaderboardEntry[] = [];
    const combinedSource =
      cloudEntries.length > 0 || serverEntries.length > 0
        ? [...serverEntries, ...cloudEntries]
        : cachedEntries;

    for (const item of combinedSource) {
      const cleanEmail = item.email ? item.email.trim().toLowerCase() : '';
      const cleanHash = item.emailHash || '';
      const existingIdx = list.findIndex(
        (existing) =>
          existing.id === item.id ||
          (cleanEmail && existing.email && existing.email.trim().toLowerCase() === cleanEmail) ||
          (cleanHash && existing.emailHash && existing.emailHash === cleanHash)
      );

      if (existingIdx === -1) {
        list.push(item);
      } else {
        const existing = list[existingIdx];
        const preferIncoming = item.xp >= existing.xp;
        list[existingIdx] = {
          ...(preferIncoming ? item : existing),
          id: existing.id || item.id,
          ...(cleanEmail || existing.email ? { email: cleanEmail || existing.email } : {}),
          ...(cleanHash || existing.emailHash ? { emailHash: cleanHash || existing.emailHash } : {}),
          avatarDataUrl: item.avatarDataUrl || existing.avatarDataUrl,
          xp: Math.max(existing.xp, item.xp),
          wordsCount: Math.max(existing.wordsCount, item.wordsCount),
          masteredCount: Math.max(existing.masteredCount, item.masteredCount),
          totalReviews: Math.max(existing.totalReviews, item.totalReviews),
          streak: Math.max(existing.streak, item.streak),
        };
      }
    }

    return list
      .sort((a, b) => {
        if (b.xp !== a.xp) return b.xp - a.xp;
        if (b.wordsCount !== a.wordsCount) return b.wordsCount - a.wordsCount;
        return b.masteredCount - a.masteredCount;
      })
      .map((entry, idx) => ({
        ...entry,
        rank: idx + 1,
      }));
  }, [cloudEntries, serverEntries, cachedEntries]);

  useEffect(() => {
    if (cloudEntries.length > 0 || serverEntries.length > 0) {
      saveCachedCloudLeaderboard(entries);
      if (onCloudEntriesCountChange) {
        onCloudEntriesCountChange(entries.length);
      }
    }
  }, [entries, cloudEntries.length, serverEntries.length, onCloudEntriesCountChange]);

  const cloudEntryIds = useMemo(() => new Set(cloudEntries.map((e) => e.id)), [cloudEntries]);

  const isLoading = isLoadingServer && entries.length === 0;

  const isSelfEntry = useCallback(
    (entry: LeaderboardEntry): boolean => {
      if (!currentUser) return false;
      if (entry.id === currentUser.id) return true;
      if (
        entry.email &&
        currentUser.email &&
        entry.email.trim().toLowerCase() === currentUser.email.trim().toLowerCase()
      ) {
        return true;
      }
      return false;
    },
    [currentUser]
  );

  const currentUserEntry = currentUser ? entries.find(isSelfEntry) : undefined;

  const topThree = entries.slice(0, 3);

  return (
    <section
      className={
        compact
          ? 'space-y-5'
          : 'mx-auto max-w-[1200px] px-4 py-8 sm:px-6 space-y-6'
      }
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2 flex-1">
          <div className="flex items-center gap-2.5">
            <Trophy className="h-6 w-6 text-amber-500 shrink-0" />
            <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-black dark:text-white">
              قائمة المتصدرين والمستوى الدراسي
            </h1>
          </div>
          <p className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3 py-2 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
            يُرتَّب المتعلمون حسب نقاط الخبرة (XP) المكتسبة من حفظ الكلمات، المراجعة اليومية، إتقان
            البطاقات، وسلاسل التحديات.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
          {isCloudSynced ? (
            <span className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
              <Cloud className="h-4 w-4" />
              <span>مزامنة سحابية فورية</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-blue-200 dark:border-sky-800 bg-blue-50/70 dark:bg-sky-950/30 px-3.5 py-2 text-xs font-extrabold text-blue-700 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-950/50 cursor-pointer"
            >
              <Cloud className="h-4 w-4" />
              <span>سجّل للمزامنة السحابية</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void fetchLeaderboard()}
            disabled={isLoadingServer}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs sm:text-sm font-extrabold text-black dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 text-blue-600 dark:text-sky-400 ${isLoadingServer ? 'animate-spin' : ''}`} />
            <span>تحديث الترتيب</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs sm:text-sm font-medium text-rose-800 dark:text-rose-200"
        >
          <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Current User Study Level Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <UserAvatar
              username={displayName}
              avatarDataUrl={displayAvatar}
              levelNumber={studyStats.levelNumber}
              size="xl"
              showLevelBadge
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white truncate">
                  {displayName}
                </h2>
                <span className="text-xs font-extrabold text-blue-800 dark:text-sky-300">
                  · المستوى {studyStats.levelNumber} ({studyStats.levelTitleAr})
                </span>
              </div>

              <div className="mt-2 w-full max-w-sm">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 tabular-nums">
                  <span>نقاط الدراسة: {studyStats.xp} XP</span>
                  <span>الهدف التالي: {studyStats.nextLevelXp} XP</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-blue-600 dark:bg-sky-500 transition-all duration-300"
                    style={{ width: `${studyStats.progressPercent}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 text-center tabular-nums">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3 py-2">
                <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400">الكلمات</p>
                <p className="text-sm sm:text-base font-extrabold text-black dark:text-white">
                  {studyStats.wordsCount}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/25 px-3 py-2">
                <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">المتقنة</p>
                <p className="text-sm sm:text-base font-extrabold text-emerald-700 dark:text-emerald-300">
                  {studyStats.masteredCount}
                </p>
              </div>
              <div className="rounded-xl border border-blue-200/80 dark:border-sky-800/60 bg-blue-50/60 dark:bg-sky-950/25 px-3 py-2">
                <p className="text-[11px] font-bold text-blue-800 dark:text-sky-300">المراجعات</p>
                <p className="text-sm sm:text-base font-extrabold text-blue-700 dark:text-sky-300">
                  {studyStats.totalReviews}
                </p>
              </div>
              <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/60 bg-violet-50/60 dark:bg-violet-950/25 px-3 py-2">
                <p className="text-[11px] font-bold text-violet-800 dark:text-violet-300">السلسلة</p>
                <p className="text-sm sm:text-base font-extrabold text-amber-600 dark:text-amber-400">
                  {studyStats.streak}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenSettings}
                className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
              >
                تعديل الصورة والاسم
              </button>
              {!currentUser && (
                <button
                  type="button"
                  onClick={onOpenAccountModal}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-700 cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>سجّل للمنافسة في القائمة</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {currentUserEntry && (
          <p className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            ترتيبك الحالي بين المتعلمين:{' '}
            <strong className="text-blue-700 dark:text-sky-400">
              المركز #{currentUserEntry.rank}
            </strong>{' '}
            من أصل {entries.length} متعلم مسجل.
          </p>
        )}
      </div>

      {/* Top 3 Podium */}
      {topThree.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {topThree.map((item) => {
            const isSelf = isSelfEntry(item);
            const rankColors =
              item.rank === 1
                ? 'border-amber-300 dark:border-amber-700/70 bg-amber-50/70 dark:bg-amber-950/25'
                : item.rank === 2
                  ? 'border-slate-300 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/60'
                  : 'border-orange-200 dark:border-orange-800/60 bg-orange-50/60 dark:bg-orange-950/20';

            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-5 flex items-center gap-4 ${rankColors} ${
                  isSelf ? 'ring-2 ring-blue-500/60' : ''
                }`}
              >
                <div className="flex flex-col items-center shrink-0 w-10 text-center">
                  {item.rank === 1 ? (
                    <Trophy className="h-6 w-6 text-amber-500" />
                  ) : item.rank === 2 ? (
                    <Medal className="h-6 w-6 text-slate-500 dark:text-slate-300" />
                  ) : (
                    <Award className="h-6 w-6 text-orange-600 dark:text-orange-400" />
                  )}
                  <span className="mt-1 text-xs font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                    #{item.rank}
                  </span>
                </div>

                <UserAvatar
                  username={item.username}
                  avatarDataUrl={item.avatarDataUrl}
                  levelNumber={item.levelNumber}
                  size="lg"
                  showLevelBadge
                />

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-base font-extrabold text-black dark:text-white truncate">
                      {item.username}
                      {isSelf && (
                        <span className="ms-1.5 text-xs font-extrabold text-blue-700 dark:text-sky-400">
                          (أنت)
                        </span>
                      )}
                    </p>
                    {onStartDirectChat && !isSelf && (!isCloudSynced || cloudEntryIds.has(item.id)) && (
                      <button
                        type="button"
                        onClick={() =>
                          onStartDirectChat({
                            uid: item.id,
                            username: item.username,
                            avatarDataUrl: item.avatarDataUrl,
                            levelNumber: item.levelNumber,
                            levelTitleAr: item.levelTitleAr,
                            xp: item.xp,
                          })
                        }
                        className="min-h-[34px] relative inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-sky-800 bg-white/90 dark:bg-slate-900/90 px-2.5 py-1 text-[11px] font-extrabold text-blue-700 dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-sky-950/60 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>مراسلة</span>
                        {unreadPeerUids?.has(item.id) && (
                          <span className="h-2 w-2 rounded-full bg-rose-500" aria-label="رسالة جديدة" />
                        )}
                      </button>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                    المستوى {item.levelNumber} · {item.levelTitleAr}
                  </p>
                  <div className="mt-1.5 flex items-center gap-3 text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                    <span className="font-extrabold text-blue-700 dark:text-sky-400">{item.xp} XP</span>
                    <span>·</span>
                    <span className="font-semibold">{item.wordsCount} كلمة</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-0.5 font-bold text-amber-700 dark:text-amber-400">
                      <Flame className="h-3 w-3" />
                      {item.streak}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Leaderboard Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-5 py-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            <h2 className="text-base font-extrabold text-black dark:text-white">
              ترتيب المتعلمين حسب الدراسة والمستوى ({entries.length})
            </h2>
          </div>
          <span className="text-xs font-bold text-violet-800 dark:text-violet-300">
            +10 لكل كلمة · +25 لكل كلمة متقنة · +5 لكل مراجعة
          </span>
        </div>

        {isLoading && entries.length === 0 ? (
          <div className="py-14 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600 mx-auto mb-2" />
            <p className="text-sm text-slate-500 dark:text-slate-400">
              جارٍ تحميل قائمة المتصدرين...
            </p>
          </div>
        ) : errorMsg && entries.length === 0 ? (
          <div className="p-6 text-center text-sm text-rose-700 dark:text-rose-400">
            {errorMsg}
          </div>
        ) : entries.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              لا يوجد متعلمون مسجلون في قائمة المتصدرين بعد — كن أول متصدر!
            </p>
            {!currentUser && (
              <button
                type="button"
                onClick={onOpenAccountModal}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
              >
                تسجيل حساب جديد
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 text-start font-semibold">المركز</th>
                  <th className="py-3 px-4 text-start font-semibold">المتعلم</th>
                  <th className="py-3 px-4 text-start font-semibold">المستوى الدراسي</th>
                  <th className="py-3 px-4 text-center font-semibold">الكلمات</th>
                  <th className="py-3 px-4 text-center font-semibold">المتقنة</th>
                  <th className="py-3 px-4 text-center font-semibold">المراجعات</th>
                  <th className="py-3 px-4 text-center font-semibold">السلسلة</th>
                  <th className="py-3 px-4 text-end font-semibold">النقاط (XP)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                {entries.map((entry) => {
                  const isSelf = isSelfEntry(entry);
                  const canDirectChat = Boolean(
                    onStartDirectChat && !isSelf && (!isCloudSynced || cloudEntryIds.has(entry.id))
                  );
                  const hasUnread = Boolean(unreadPeerUids?.has(entry.id));
                  return (
                    <tr
                      key={entry.id}
                      className={
                        isSelf
                          ? 'bg-blue-50/60 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="py-3.5 px-4 font-bold text-slate-700 dark:text-slate-200">
                        #{entry.rank}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <UserAvatar
                            username={entry.username}
                            avatarDataUrl={entry.avatarDataUrl}
                            size="sm"
                          />
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {entry.username}
                            {isSelf && (
                              <span className="ms-1.5 text-xs text-blue-700 dark:text-sky-400">
                                (أنت)
                              </span>
                            )}
                          </span>
                          {canDirectChat && onStartDirectChat && (
                            <button
                              type="button"
                              onClick={() =>
                                onStartDirectChat({
                                  uid: entry.id,
                                  username: entry.username,
                                  avatarDataUrl: entry.avatarDataUrl,
                                  levelNumber: entry.levelNumber,
                                  levelTitleAr: entry.levelTitleAr,
                                  xp: entry.xp,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/40 px-2.5 py-1 text-xs font-bold text-blue-700 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-950/70 cursor-pointer whitespace-nowrap"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              <span>مراسلة</span>
                              {hasUnread && (
                                <span
                                  className="h-2 w-2 rounded-full bg-rose-500"
                                  aria-label="رسالة جديدة"
                                />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-300">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          المستوى {entry.levelNumber}
                        </span>{' '}
                        · {entry.levelTitleAr}
                      </td>
                      <td className="py-3.5 px-4 text-center text-slate-700 dark:text-slate-300">
                        {entry.wordsCount}
                      </td>
                      <td className="py-3.5 px-4 text-center font-semibold text-emerald-700 dark:text-emerald-400">
                        {entry.masteredCount}
                      </td>
                      <td className="py-3.5 px-4 text-center text-slate-700 dark:text-slate-300">
                        {entry.totalReviews}
                      </td>
                      <td className="py-3.5 px-4 text-center text-amber-600 dark:text-amber-400 font-medium">
                        {entry.streak} يوم
                      </td>
                      <td className="py-3.5 px-4 text-end font-extrabold text-blue-700 dark:text-sky-400">
                        {entry.xp} XP
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
