import { isDesktopApp, isNativeApp } from '../platform';
import { ReportBlock } from './ReportBlock';
import { blockUser, getBlocked } from '../utils/moderation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User as FirebaseUser } from 'firebase/auth';
import {
  Cloud,
  Loader2,
  MessageCircle,
  Mic,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  DirectChatMessage,
  DirectChatPeer,
  DirectChatThread,
  LeaderboardEntry,
  UserAccount,
} from '../types/vocab';
import {
  fetchCloudLeaderboardEntries,
  loadCachedCloudLeaderboard,
  subscribeCloudLeaderboard,
} from '../utils/cloudSync';
import {
  buildCanonicalChatId,
  deleteDirectMessage,
  markDirectChatAsRead,
  sendDirectMessage,
  subscribeDirectChatMessages,
  subscribeUserDirectChats,
} from '../utils/directMessaging';
import { CommunityChatVoice } from './CommunityChatVoice';
import { UserAvatar } from './UserAvatar';

interface DirectMessagingViewProps {
  currentUser: UserAccount | null;
  firebaseUser: FirebaseUser | null;
  authToken: string | null;
  isCloudSynced: boolean;
  displayName: string;
  displayAvatar?: string;
  initialPeer?: DirectChatPeer | null;
  initialRoomId?: string | null;
  compact?: boolean;
  onGoogleSignIn?: () => Promise<void>;
  onOpenAccountModal: () => void;
}

const SAFE_AUDIO_DATA_URL_RE =
  /^data:audio\/(?:webm|ogg|mp4|mpeg|wav);base64,[A-Za-z0-9+/=]+$/i;

function getSafeAudioUrl(url?: string): string | undefined {
  if (!url) return undefined;
  return SAFE_AUDIO_DATA_URL_RE.test(url) ? url : undefined;
}

function formatClockTime(ts: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة التسجيل الصوتي.'));
    reader.readAsDataURL(blob);
  });
}

export function DirectMessagingView({
  currentUser,
  firebaseUser,
  authToken,
  isCloudSynced,
  displayName,
  displayAvatar,
  initialPeer = null,
  initialRoomId = null,
  compact = false,
  onGoogleSignIn: googleSignInProp,
  onOpenAccountModal,
}: DirectMessagingViewProps) {
  const onGoogleSignIn = isNativeApp || isDesktopApp ? undefined : googleSignInProp;
  const [channelMode, setChannelMode] = useState<'direct' | 'rooms'>(
    initialRoomId && !initialPeer ? 'rooms' : 'direct'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [directoryEntries, setDirectoryEntries] = useState<LeaderboardEntry[]>(() =>
    loadCachedCloudLeaderboard()
  );
  const [threads, setThreads] = useState<DirectChatThread[]>([]);
  const [selectedPeer, setSelectedPeer] = useState<DirectChatPeer | null>(initialPeer);
  const [messages, setMessages] = useState<DirectChatMessage[]>([]);
  const [blocked, setBlocked] = useState<string[]>(getBlocked);
  const [isLoadingDirectory, setIsLoadingDirectory] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);

  const [draftText, setDraftText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voice note recording state
  const [isRecordingNote, setIsRecordingNote] = useState(false);
  const [noteSeconds, setNoteSeconds] = useState(0);
  const noteRecorderRef = useRef<MediaRecorder | null>(null);
  const noteChunksRef = useRef<BlobPart[]>([]);
  const noteTimerRef = useRef<number | null>(null);
  const noteDiscardRef = useRef(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialPeer) {
      setSelectedPeer(initialPeer);
      setChannelMode('direct');
    }
  }, [initialPeer]);

  const selfUid = isCloudSynced && firebaseUser ? firebaseUser.uid : null;

  const refreshDirectory = useCallback(async () => {
    if (!isCloudSynced) return;
    setIsLoadingDirectory(true);
    try {
      const entries = await fetchCloudLeaderboardEntries(500);
      if (entries.length > 0) {
        setDirectoryEntries(entries);
      }
    } catch {
      // handled gracefully via cache
    } finally {
      setIsLoadingDirectory(false);
    }
  }, [isCloudSynced]);

  // Subscribe to cloud learner directory and direct chat inbox when synced
  useEffect(() => {
    if (!isCloudSynced || !selfUid) {
      setThreads([]);
      setMessages([]);
      return;
    }

    void refreshDirectory();

    const unsubLb = subscribeCloudLeaderboard(
      (entries) => {
        setDirectoryEntries(entries);
      },
      () => undefined,
      500
    );

    const unsubThreads = subscribeUserDirectChats(
      selfUid,
      (nextThreads) => {
        setThreads(nextThreads);
      },
      () => undefined
    );

    return () => {
      unsubLb();
      unsubThreads();
    };
  }, [isCloudSynced, selfUid, refreshDirectory]);

  const activeChatId = useMemo(() => {
    if (!selfUid || !selectedPeer?.uid || selectedPeer.uid === selfUid) return null;
    return buildCanonicalChatId(selfUid, selectedPeer.uid).chatId;
  }, [selfUid, selectedPeer]);

  const activeThreadExists = useMemo(
    () => Boolean(activeChatId && threads.some((t) => t.chatId === activeChatId)),
    [activeChatId, threads]
  );

  // Subscribe to messages of the currently open 1-to-1 conversation
  useEffect(() => {
    if (!isCloudSynced || !selfUid || !activeChatId) {
      setMessages([]);
      setIsLoadingMessages(false);
      return;
    }

    setIsLoadingMessages(true);
    const unsubMsgs = subscribeDirectChatMessages(
      activeChatId,
      selfUid,
      (nextMessages) => {
        setMessages(nextMessages);
        setIsLoadingMessages(false);
      },
      () => {
        setIsLoadingMessages(false);
      }
    );

    return () => {
      unsubMsgs();
    };
  }, [isCloudSynced, selfUid, activeChatId]);

  // Mark active thread as read when opened or when new incoming message arrives
  useEffect(() => {
    if (!isCloudSynced || !selfUid || !activeChatId) return;
    const activeThread = threads.find((t) => t.chatId === activeChatId);
    if (activeThread && activeThread.unreadForUid === selfUid) {
      void markDirectChatAsRead(activeChatId);
    }
  }, [isCloudSynced, selfUid, activeChatId, threads, messages.length]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeChatId]);

  useEffect(() => {
    return () => {
      if (noteTimerRef.current) window.clearInterval(noteTimerRef.current);
      if (noteRecorderRef.current && noteRecorderRef.current.state === 'recording') {
        noteDiscardRef.current = true;
        noteRecorderRef.current.stop();
      }
    };
  }, []);

  const threadByPeerUid = useMemo(() => {
    const map = new Map<string, DirectChatThread>();
    if (!selfUid) return map;
    for (const thread of threads) {
      const otherUid =
        thread.participantA === selfUid ? thread.participantB : thread.participantA;
      map.set(otherUid, thread);
    }
    return map;
  }, [threads, selfUid]);

  const directoryByUid = useMemo(() => {
    const map = new Map<string, LeaderboardEntry>();
    for (const entry of directoryEntries) {
      map.set(entry.id, entry);
    }
    return map;
  }, [directoryEntries]);

  const conversationList = useMemo(() => {
    if (!selfUid) return [];
    const queryLower = searchQuery.trim().toLowerCase();

    const peersMap = new Map<string, DirectChatPeer>();
    for (const thread of threads) {
      const isSelfA = thread.participantA === selfUid;
      const peerUid = isSelfA ? thread.participantB : thread.participantA;
      const lbMatch = directoryByUid.get(peerUid);
      peersMap.set(peerUid, {
        uid: peerUid,
        username: lbMatch?.username || (isSelfA ? thread.nameB : thread.nameA),
        avatarDataUrl: lbMatch?.avatarDataUrl || (isSelfA ? thread.avatarB : thread.avatarA),
        levelNumber: lbMatch?.levelNumber,
        levelTitleAr: lbMatch?.levelTitleAr,
        xp: lbMatch?.xp,
      });
    }

    for (const entry of directoryEntries) {
      if (entry.id === selfUid) continue;
      if (!peersMap.has(entry.id)) {
        peersMap.set(entry.id, {
          uid: entry.id,
          username: entry.username,
          avatarDataUrl: entry.avatarDataUrl,
          levelNumber: entry.levelNumber,
          levelTitleAr: entry.levelTitleAr,
          xp: entry.xp,
        });
      }
    }

    const items = Array.from(peersMap.values()).filter((peer) => {
      if (!queryLower) return true;
      return peer.username.toLowerCase().includes(queryLower);
    });

    items.sort((a, b) => {
      const ta = threadByPeerUid.get(a.uid)?.updatedAtMs ?? 0;
      const tb = threadByPeerUid.get(b.uid)?.updatedAtMs ?? 0;
      if (ta !== tb) return tb - ta;
      return (b.xp ?? 0) - (a.xp ?? 0);
    });

    return items;
  }, [selfUid, threads, directoryEntries, directoryByUid, threadByPeerUid, searchQuery]);

  async function handleGoogleLoginClick() {
    if (!onGoogleSignIn) {
      onOpenAccountModal();
      return;
    }
    setErrorMsg(null);
    setIsSigningInGoogle(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر Google.');
    } finally {
      setIsSigningInGoogle(false);
    }
  }

  async function handleSendTextMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !isCloudSynced || !selectedPeer || isSending) return;
    const clean = draftText.trim();
    if (!clean) return;

    setErrorMsg(null);
    setIsSending(true);
    try {
      await sendDirectMessage({
        firebaseUser,
        selfUsername: displayName,
        selfAvatar: displayAvatar,
        peer: selectedPeer,
        kind: 'text',
        text: clean,
        threadExists: activeThreadExists,
      });
      setDraftText('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال الرسالة.');
    } finally {
      setIsSending(false);
    }
  }

  async function startVoiceNoteRecording() {
    if (isRecordingNote || !firebaseUser || !isCloudSynced || !selectedPeer) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('المتصفح الحالي لا يدعم تسجيل الرسائل الصوتية.');
      return;
    }

    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: 24000,
        ...(preferredMime ? { mimeType: preferredMime } : {}),
      };
      const recorder = new MediaRecorder(stream, recorderOptions);

      noteChunksRef.current = [];
      noteDiscardRef.current = false;
      const startedAt = Date.now();
      setNoteSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          noteChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        for (const track of stream.getTracks()) track.stop();
        if (noteTimerRef.current) {
          window.clearInterval(noteTimerRef.current);
          noteTimerRef.current = null;
        }
        setIsRecordingNote(false);

        if (noteDiscardRef.current) {
          noteChunksRef.current = [];
          return;
        }

        const baseMime = (recorder.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
        const normalizedMime = baseMime === 'audio/x-m4a' ? 'audio/mp4' : baseMime;
        const blob = new Blob(noteChunksRef.current, { type: normalizedMime });
        noteChunksRef.current = [];

        if (blob.size < 350) {
          setErrorMsg('التسجيل قصير جداً. حاول التحدث لفترة أطول قليلاً.');
          return;
        }

        setIsSending(true);
        try {
          const rawDataUrl = await blobToDataUrl(blob);
          const commaIdx = rawDataUrl.indexOf(',');
          const b64 = commaIdx >= 0 ? rawDataUrl.slice(commaIdx + 1) : '';
          const audioDataUrl = `data:${normalizedMime};base64,${b64}`;
          const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

          await sendDirectMessage({
            firebaseUser,
            selfUsername: displayName,
            selfAvatar: displayAvatar,
            peer: selectedPeer,
            kind: 'voice',
            text: draftText.trim(),
            audioDataUrl,
            durationSec,
            threadExists: activeThreadExists,
          });
          setDraftText('');
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال الرسالة الصوتية.');
        } finally {
          setIsSending(false);
        }
      };

      noteRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingNote(true);

      noteTimerRef.current = window.setInterval(() => {
        setNoteSeconds((s) => {
          if (s + 1 >= 35) {
            recorder.stop();
            return 35;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setErrorMsg('يرجى السماح بصلاحية الميكروفون في المتصفح لتسجيل رسالة صوتية.');
    }
  }

  function stopAndSendVoiceNote() {
    if (noteRecorderRef.current && noteRecorderRef.current.state === 'recording') {
      noteDiscardRef.current = false;
      noteRecorderRef.current.stop();
    }
  }

  function discardVoiceNote() {
    if (noteRecorderRef.current && noteRecorderRef.current.state === 'recording') {
      noteDiscardRef.current = true;
      noteRecorderRef.current.stop();
    }
  }

  async function handleDeleteMessage(msgId: string) {
    if (!activeChatId) return;
    setErrorMsg(null);
    try {
      await deleteDirectMessage(activeChatId, msgId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حذف الرسالة.');
    }
  }

  const unreadTotalCount = useMemo(() => {
    if (!selfUid) return 0;
    return threads.filter((t) => t.unreadForUid === selfUid).length;
  }, [threads, selfUid]);

  return (
    <section className={compact ? 'flex h-full flex-col' : 'mx-auto max-w-[1200px] px-2.5 sm:px-6 py-4 sm:py-8 space-y-5'}>
      {!compact && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="flex items-center gap-2.5">
              <MessageCircle className="h-6 w-6 text-blue-600 dark:text-sky-400 shrink-0" />
              <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-black dark:text-white">
                المراسلة الشخصية بالصوت والكتابة
              </h1>
            </div>
            <p className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3 py-2 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
              تواصل شخصياً مع المتعلمين الآخرين بالرسائل النصية أو التسجيلات الصوتية المحفوظة سحابياً، أو انضم لغرف التواصل المباشر.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setChannelMode('direct')}
              className={`min-h-[42px] flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                channelMode === 'direct'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <UserCheck className="h-4 w-4" />
              <span>الرسائل الشخصية (1 إلى 1)</span>
              {unreadTotalCount > 0 && (
                <span className="ms-1 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                  {unreadTotalCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setChannelMode('rooms')}
              className={`min-h-[42px] flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                channelMode === 'rooms'
                  ? 'bg-violet-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Users className="h-4 w-4" />
              <span>غرف التواصل المباشر</span>
            </button>
          </div>
        </div>
      )}

      {compact && (
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 px-3 py-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setChannelMode('direct')}
            className={`min-h-[42px] flex-1 flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
              channelMode === 'direct'
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span>رسائل شخصية (1 إلى 1)</span>
            {unreadTotalCount > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white tabular-nums">
                {unreadTotalCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setChannelMode('rooms')}
            className={`min-h-[42px] flex-1 flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
              channelMode === 'rooms'
                ? 'bg-violet-600 text-white'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>غرف جماعية وصوت</span>
          </button>
        </div>
      )}

      {channelMode === 'rooms' ? (
        <CommunityChatVoice
          compact={compact}
          currentUser={currentUser}
          authToken={authToken}
          initialRoomId={initialRoomId}
          onOpenAccountModal={onOpenAccountModal}
        />
      ) : !isCloudSynced || !firebaseUser ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-10 text-center space-y-4">
          <Cloud className="mx-auto h-10 w-10 text-blue-600 dark:text-sky-400" />
          <h2 className="text-lg sm:text-xl font-extrabold text-black dark:text-white">
            سجّل الدخول بحساب Google لتفعيل المراسلة الشخصية السحابية
          </h2>
          <p className="mx-auto max-w-md rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 p-3.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
            ترتبط الرسائل الشخصية بالصوت والكتابة بهويتك السحابية لضمان الخصوصية ووصول رسائلك للمستخدم المحدد حتى لو كان غير متصل حالياً.
          </p>
          {errorMsg && (
            <p className="text-xs font-bold text-rose-700 dark:text-rose-400">{errorMsg}</p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleGoogleLoginClick()}
              disabled={isSigningInGoogle}
              className="min-h-[46px] inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
            >
              {isSigningInGoogle ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Cloud className="h-4 w-4" />
              )}
              <span>المتابعة عبر حساب Google</span>
            </button>
            <button
              type="button"
              onClick={() => setChannelMode('rooms')}
              className="min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-sm font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              أو افتح غرف التواصل الفوري
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden ${
            compact ? 'flex-1 min-h-0' : 'min-h-[540px]'
          }`}
        >
          {/* Sidebar: Users Directory & Active Threads */}
          <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-e border-slate-200 dark:border-slate-800 flex flex-col bg-slate-50/60 dark:bg-slate-900/80 max-h-[300px] lg:max-h-[600px]">
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-black dark:text-white">
                  المستخدمون والمحادثات ({conversationList.length})
                </span>
                <button
                  type="button"
                  onClick={() => void refreshDirectory()}
                  disabled={isLoadingDirectory}
                  aria-label="تحديث قائمة المستخدمين"
                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1.5 text-slate-600 dark:text-slate-300 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoadingDirectory ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث عن مستخدم لمراسلته..."
                  className="min-h-[40px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 ps-9 pe-3 py-2 text-xs font-semibold text-black dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
              {conversationList.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  لا يوجد مستخدمون آخرون متاحون حالياً للمراسلة. عند مزامنة أي مستخدم لحسابه سيظهر هنا تلقائياً.
                </div>
              ) : (
                conversationList.filter((p) => !blocked.includes(p.uid)).map((peer) => {
                  const thread = threadByPeerUid.get(peer.uid);
                  const isSelected = selectedPeer?.uid === peer.uid;
                  const isUnread = Boolean(thread && thread.unreadForUid === selfUid);

                  return (
                    <button
                      key={peer.uid}
                      type="button"
                      onClick={() => {
                        setSelectedPeer(peer);
                        setErrorMsg(null);
                      }}
                      className={`w-full flex items-center gap-3 px-3.5 py-3 text-start transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50 dark:bg-blue-950/50'
                          : 'hover:bg-white dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <UserAvatar
                        username={peer.username}
                        avatarDataUrl={peer.avatarDataUrl}
                        levelNumber={peer.levelNumber}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {peer.username}
                          </span>
                          {thread ? (
                            <span className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                              {formatClockTime(thread.updatedAtMs)}
                            </span>
                          ) : peer.levelNumber ? (
                            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                              م{peer.levelNumber}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {thread
                              ? thread.lastMessageText || 'محادثة شخصية'
                              : peer.levelTitleAr || 'متعلم مسجل — ابدأ المراسلة'}
                          </p>
                          {isUnread && (
                            <span className="shrink-0 rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              جديد
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Active 1-to-1 Chat Stage */}
          <div className="lg:col-span-8 flex flex-col min-h-[380px] max-h-[600px]">
            {!selectedPeer ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <MessageCircle className="h-10 w-10 text-slate-300 dark:text-slate-700 mb-3" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  اختر مستخدماً لبدء المراسلة الشخصية
                </h3>
                <p className="mt-1.5 max-w-sm text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  يمكنك إرسال رسائل كتابية أو تسجيلات صوتية مباشرة لأي مستخدم مسجل، وستُحفظ المحادثة بأمان بينكما.
                </p>
              </div>
            ) : (
              <>
                {/* Peer Header */}
                <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-4 py-3 bg-white dark:bg-slate-900">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      username={selectedPeer.username}
                      avatarDataUrl={selectedPeer.avatarDataUrl}
                      levelNumber={selectedPeer.levelNumber}
                      size="md"
                    />
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                        {selectedPeer.username}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {selectedPeer.levelNumber
                          ? `المستوى ${selectedPeer.levelNumber}${selectedPeer.levelTitleAr ? ` · ${selectedPeer.levelTitleAr}` : ''}`
                          : 'محادثة شخصية مشفرة عبر السحابة'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Messages Feed */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40 dark:bg-slate-950/60">
                  {isLoadingMessages && messages.length === 0 ? (
                    <div className="h-full flex items-center justify-center py-10">
                      <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
                      <Mic className="h-7 w-7 text-slate-300 dark:text-slate-700 mb-2" />
                      <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                        ابدأ محادثتك الشخصية مع {selectedPeer.username}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        اكتب رسالة أو اضغط على زر الميكروفون لإرسال رسالة صوتية.
                      </p>
                    </div>
                  ) : (
                    messages.filter((msg) => !blocked.includes(msg.senderId)).map((msg) => {
                      const isSelf = msg.senderId === selfUid;
                      const safeAudio = getSafeAudioUrl(msg.audioDataUrl);

                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isSelf ? 'items-start' : 'items-end'}`}
                        >
                          <div
                            className={`group max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${
                              isSelf
                                ? 'bg-blue-600 text-white'
                                : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            <div
                              className={`mb-1 flex items-center justify-between gap-3 text-[11px] ${
                                isSelf ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              <span className="font-semibold">
                                {isSelf ? 'أنت' : msg.senderName} · {formatClockTime(msg.createdAtMs)}
                              </span>
                              {isSelf && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteMessage(msg.id)}
                                  title="حذف الرسالة"
                                  aria-label="حذف الرسالة"
                                  className="opacity-70 hover:opacity-100 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>

                            {msg.text && (
                              <p className="whitespace-pre-wrap break-words leading-relaxed">
                                {msg.text}
                              </p>
                            )}

                            {safeAudio && (
                              <div className={msg.text ? 'mt-2' : ''}>
                                <audio
                                  controls
                                  preload="metadata"
                                  src={safeAudio}
                                  className="h-8 max-w-[235px]"
                                />
                                {msg.durationSec && (
                                  <p
                                    className={`mt-1 text-[10px] tabular-nums ${
                                      isSelf
                                        ? 'text-blue-100'
                                        : 'text-slate-400 dark:text-slate-500'
                                    }`}
                                  >
                                    رسالة صوتية ({msg.durationSec} ث)
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                          {!isSelf && (
                            <ReportBlock
                              sender={msg.senderName}
                              senderId={msg.senderId}
                              text={msg.text || ''}
                              onBlock={(id) => {
                                setBlocked(blockUser(id));
                                setSelectedPeer(null);
                              }}
                            />
                          )}
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {errorMsg && (
                  <div className="border-t border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-2 text-xs text-red-700 dark:text-red-300">
                    {errorMsg}
                  </div>
                )}

                {/* Composer */}
                <form
                  onSubmit={handleSendTextMessage}
                  className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center gap-2"
                >
                  {isRecordingNote ? (
                    <div className="flex flex-1 items-center justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2">
                      <span className="text-xs font-semibold text-red-700 dark:text-red-300 tabular-nums">
                        جارٍ تسجيل رسالة صوتية... {noteSeconds}ث
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={discardVoiceNote}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer flex items-center gap-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>إلغاء</span>
                        </button>
                        <button
                          type="button"
                          onClick={stopAndSendVoiceNote}
                          className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer flex items-center gap-1"
                        >
                          <Square className="h-3 w-3 fill-current" />
                          <span>إرسال الصوت</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={() => void startVoiceNoteRecording()}
                        aria-label="تسجيل رسالة صوتية شخصية"
                        title="تسجيل رسالة صوتية شخصية"
                        className="h-11 w-11 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-700 dark:hover:text-sky-300 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        <Mic className="h-4 w-4" />
                      </button>

                      <input
                        type="text"
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        placeholder={`اكتب رسالة شخصية إلى ${selectedPeer.username}...`}
                        maxLength={1000}
                        className="min-h-[44px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm font-semibold text-black dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
                      />

                      <button
                        type="submit"
                        disabled={!draftText.trim() || isSending}
                        className="min-h-[44px] flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-600 transition-colors cursor-pointer shrink-0"
                      >
                        {isSending ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Send className="h-4 w-4" />
                        )}
                        <span>إرسال</span>
                      </button>
                    </>
                  )}
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
