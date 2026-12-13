import { ReportBlock } from './ReportBlock';
import { blockUser, getBlocked } from '../utils/moderation';
import { wsUrl } from '../platform';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Lock,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Plus,
  RefreshCw,
  Send,
  Square,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  CommunityMessage,
  CommunityPeer,
  CommunityRoomSummary,
  UserAccount,
} from '../types/vocab';

interface CommunityChatVoiceProps {
  currentUser: UserAccount | null;
  authToken: string | null;
  initialRoomId?: string | null;
  compact?: boolean;
  onOpenAccountModal?: () => void;
}

const SAFE_AUDIO_DATA_URL_RE =
  /^data:audio\/(?:webm|ogg|mp4|mpeg|wav);base64,[A-Za-z0-9+/=]+$/i;

function getSafeAudioUrl(url?: string): string | undefined {
  if (!url) return undefined;
  return SAFE_AUDIO_DATA_URL_RE.test(url) ? url : undefined;
}

function formatClockTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة التسجيل الصوتي.'));
    reader.readAsDataURL(blob);
  });
}

export function CommunityChatVoice({
  currentUser,
  authToken,
  initialRoomId = null,
  compact = false,
  onOpenAccountModal,
}: CommunityChatVoiceProps) {
  const [rooms, setRooms] = useState<CommunityRoomSummary[]>([]);
  const [activeRoom, setActiveRoom] = useState<CommunityRoomSummary | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string>(initialRoomId || 'general');
  const [peers, setPeers] = useState<CommunityPeer[]>([]);
  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [blocked, setBlocked] = useState<string[]>(getBlocked);
  const [selfPeerId, setSelfPeerId] = useState<string | null>(null);
  const [guestName, setGuestName] = useState<string>('متعلم جديد');

  // Connection & feedback state
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'reconnecting'>(
    'connecting'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Room creation & code-join UI
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newRoomTitle, setNewRoomTitle] = useState('');
  const [newRoomPrivate, setNewRoomPrivate] = useState(false);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');

  // Text chat composer
  const [draftText, setDraftText] = useState('');

  // Recorded voice-note state
  const [isRecordingNote, setIsRecordingNote] = useState(false);
  const [noteSeconds, setNoteSeconds] = useState(0);
  const noteRecorderRef = useRef<MediaRecorder | null>(null);
  const noteChunksRef = useRef<BlobPart[]>([]);
  const noteTimerRef = useRef<number | null>(null);
  const noteDiscardRef = useRef(false);

  // Live WebRTC voice call state
  const [inVoiceCall, setInVoiceCall] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const inVoiceCallRef = useRef(false);
  const localStreamRef = useRef<MediaStream | null>(null);
  const rtcPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const remoteAudioContainerRef = useRef<HTMLDivElement | null>(null);
  const remoteAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const activeRoomIdRef = useRef(activeRoomId);
  const guestNameRef = useRef(guestName);
  const authTokenRef = useRef(authToken);

  activeRoomIdRef.current = activeRoomId;
  guestNameRef.current = guestName;
  authTokenRef.current = authToken;
  inVoiceCallRef.current = inVoiceCall;

  const fetchRooms = useCallback(async () => {
    try {
      const res = await fetch('/api/community/rooms');
      if (!res.ok) return;
      const data = (await res.json()) as { rooms?: CommunityRoomSummary[] };
      if (Array.isArray(data.rooms)) {
        setRooms(data.rooms);
      }
    } catch {
      // silent transient error
    }
  }, []);

  useEffect(() => {
    void fetchRooms();
  }, [fetchRooms]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const cleanupVoiceCall = useCallback((notifyServer: boolean) => {
    if (notifyServer && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'voice:leave' }));
    }
    inVoiceCallRef.current = false;
    setInVoiceCall(false);
    setIsMuted(false);

    for (const [, pc] of rtcPeersRef.current.entries()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    rtcPeersRef.current.clear();
    pendingIceRef.current.clear();

    for (const [, audioEl] of remoteAudiosRef.current.entries()) {
      try {
        audioEl.pause();
        audioEl.srcObject = null;
        audioEl.remove();
      } catch {
        // ignore
      }
    }
    remoteAudiosRef.current.clear();

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
  }, []);

  const createRtcConnection = useCallback((remotePeerId: string): RTCPeerConnection => {
    const existing = rtcPeersRef.current.get(remotePeerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        pc.addTrack(track, localStreamRef.current);
      }
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'rtc:ice-candidate',
            toPeerId: remotePeerId,
            candidate: event.candidate.toJSON(),
          })
        );
      }
    };

    pc.ontrack = (event) => {
      const [stream] = event.streams;
      if (!stream) return;
      let audioEl = remoteAudiosRef.current.get(remotePeerId);
      if (!audioEl) {
        audioEl = document.createElement('audio');
        audioEl.autoplay = true;
        audioEl.setAttribute('playsinline', 'true');
        remoteAudiosRef.current.set(remotePeerId, audioEl);
        remoteAudioContainerRef.current?.appendChild(audioEl);
      }
      audioEl.srcObject = stream;
      void audioEl.play().catch(() => {
        // autoplay gesture fallback handled by user interaction starting call
      });
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        pc.close();
        rtcPeersRef.current.delete(remotePeerId);
        const audioEl = remoteAudiosRef.current.get(remotePeerId);
        if (audioEl) {
          audioEl.srcObject = null;
          audioEl.remove();
          remoteAudiosRef.current.delete(remotePeerId);
        }
      }
    };

    rtcPeersRef.current.set(remotePeerId, pc);
    return pc;
  }, []);

  const flushPendingIce = useCallback(async (remotePeerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(remotePeerId);
    if (!queued || queued.length === 0) return;
    pendingIceRef.current.delete(remotePeerId);
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale ICE candidate
      }
    }
  }, []);

  const sendRoomJoin = useCallback((ws: WebSocket, roomId: string) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'room:join',
        roomId,
        displayName: guestNameRef.current,
        token: authTokenRef.current || undefined,
      })
    );
  }, []);

  // Connect WebSocket to /ws/community with automatic reconnection
  useEffect(() => {
    let disposed = false;
    let attempt = 0;

    function connect() {
      if (disposed) return;
      setWsStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(wsUrl('/ws/community'));
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        attempt = 0;
        setWsStatus('connected');
        setErrorMsg(null);
        sendRoomJoin(ws, activeRoomIdRef.current);
      };

      ws.onmessage = async (event) => {
        if (disposed) return;
        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = typeof payload.type === 'string' ? payload.type : '';

        if (type === 'error') {
          setErrorMsg(
            typeof payload.message === 'string' ? payload.message : 'حدث خطأ في الاتصال.'
          );
          return;
        }

        if (type === 'room:init') {
          const room = payload.room as CommunityRoomSummary;
          const incomingMessages = Array.isArray(payload.messages)
            ? (payload.messages as CommunityMessage[])
            : [];
          const incomingPeers = Array.isArray(payload.peers)
            ? (payload.peers as CommunityPeer[])
            : [];

          setActiveRoom(room);
          setActiveRoomId(room.id);
          setSelfPeerId(typeof payload.selfPeerId === 'string' ? payload.selfPeerId : null);
          setPeers(incomingPeers);

          // Idempotent merge to prevent duplicates across reconnects
          setMessages((prev) => {
            if (prev.length === 0 || prev[0]?.roomId !== room.id) {
              return incomingMessages;
            }
            const byId = new Map<string, CommunityMessage>();
            for (const m of incomingMessages) byId.set(m.id, m);
            for (const m of prev) {
              if (!byId.has(m.id)) byId.set(m.id, m);
            }
            return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
          });
          void fetchRooms();
          return;
        }

        if (type === 'room:peers') {
          const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
          if (roomId === activeRoomIdRef.current && Array.isArray(payload.peers)) {
            setPeers(payload.peers as CommunityPeer[]);
          }
          return;
        }

        if (type === 'message:created') {
          const incoming = payload.message as CommunityMessage | undefined;
          if (!incoming || incoming.roomId !== activeRoomIdRef.current) return;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          return;
        }

        if (type === 'voice:peer-joined') {
          const remotePeerId = typeof payload.peerId === 'string' ? payload.peerId : '';
          if (!remotePeerId || !inVoiceCallRef.current || !localStreamRef.current) return;
          try {
            const pc = createRtcConnection(remotePeerId);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            ws.send(
              JSON.stringify({
                type: 'rtc:offer',
                toPeerId: remotePeerId,
                sdp: pc.localDescription,
              })
            );
          } catch {
            // ignore peer setup race
          }
          return;
        }

        if (type === 'voice:peer-left') {
          const remotePeerId = typeof payload.peerId === 'string' ? payload.peerId : '';
          const pc = rtcPeersRef.current.get(remotePeerId);
          if (pc) {
            pc.close();
            rtcPeersRef.current.delete(remotePeerId);
          }
          const audioEl = remoteAudiosRef.current.get(remotePeerId);
          if (audioEl) {
            audioEl.srcObject = null;
            audioEl.remove();
            remoteAudiosRef.current.delete(remotePeerId);
          }
          return;
        }

        if (type === 'rtc:offer') {
          const fromPeerId = typeof payload.fromPeerId === 'string' ? payload.fromPeerId : '';
          const sdp = payload.sdp as RTCSessionDescriptionInit | undefined;
          if (!fromPeerId || !sdp || !inVoiceCallRef.current) return;
          try {
            const pc = createRtcConnection(fromPeerId);
            await pc.setRemoteDescription(new RTCSessionDescription(sdp));
            await flushPendingIce(fromPeerId, pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            ws.send(
              JSON.stringify({
                type: 'rtc:answer',
                toPeerId: fromPeerId,
                sdp: pc.localDescription,
              })
            );
          } catch {
            // ignore malformed signaling
          }
          return;
        }

        if (type === 'rtc:answer') {
          const fromPeerId = typeof payload.fromPeerId === 'string' ? payload.fromPeerId : '';
          const sdp = payload.sdp as RTCSessionDescriptionInit | undefined;
          if (!fromPeerId || !sdp) return;
          const pc = rtcPeersRef.current.get(fromPeerId);
          if (!pc) return;
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(sdp));
            await flushPendingIce(fromPeerId, pc);
          } catch {
            // ignore
          }
          return;
        }

        if (type === 'rtc:ice-candidate') {
          const fromPeerId = typeof payload.fromPeerId === 'string' ? payload.fromPeerId : '';
          const candidate = payload.candidate as RTCIceCandidateInit | undefined;
          if (!fromPeerId || !candidate) return;
          const pc = rtcPeersRef.current.get(fromPeerId);
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch {
              // ignore
            }
          } else {
            const list = pendingIceRef.current.get(fromPeerId) || [];
            list.push(candidate);
            pendingIceRef.current.set(fromPeerId, list);
          }
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        cleanupVoiceCall(false);
        setWsStatus('reconnecting');
        const delayMs = Math.min(8000, 1000 * Math.pow(1.6, attempt));
        attempt += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delayMs);
      };
    }

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (noteTimerRef.current) {
        window.clearInterval(noteTimerRef.current);
      }
      cleanupVoiceCall(false);
      wsRef.current?.close();
    };
  }, [cleanupVoiceCall, createRtcConnection, fetchRooms, flushPendingIce, sendRoomJoin]);

  // Re-join room with updated authoritative username when user signs in/out
  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      sendRoomJoin(wsRef.current, activeRoomIdRef.current);
    }
  }, [currentUser?.username, authToken, sendRoomJoin]);

  function switchRoom(nextRoomId: string) {
    const clean = nextRoomId.trim();
    if (!clean) return;
    setErrorMsg(null);
    cleanupVoiceCall(true);
    setActiveRoomId(clean);
    setMessages([]);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      sendRoomJoin(wsRef.current, clean);
    }
  }

  async function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!newRoomTitle.trim() || isCreatingRoom) return;
    setErrorMsg(null);
    setIsCreatingRoom(true);
    try {
      const res = await fetch('/api/community/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        credentials: 'include',
        body: JSON.stringify({
          title: newRoomTitle.trim(),
          isPrivate: newRoomPrivate,
          guestName,
        }),
      });
      const data = (await res.json()) as { room?: CommunityRoomSummary; error?: string };
      if (!res.ok || !data.room) {
        throw new Error(data.error || 'تعذر إنشاء الغرفة.');
      }
      setNewRoomTitle('');
      setNewRoomPrivate(false);
      setShowCreateForm(false);
      await fetchRooms();
      switchRoom(data.room.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إنشاء الغرفة.');
    } finally {
      setIsCreatingRoom(false);
    }
  }

  function handleJoinByCode(e: React.FormEvent) {
    e.preventDefault();
    const clean = joinCodeInput.trim();
    if (!clean) return;
    setJoinCodeInput('');
    switchRoom(clean);
  }

  function handleSendText(e: React.FormEvent) {
    e.preventDefault();
    const clean = draftText.trim();
    if (!clean) return;
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      setErrorMsg('جارٍ إعادة الاتصال بالغرفة...');
      return;
    }
    setErrorMsg(null);
    wsRef.current.send(
      JSON.stringify({
        type: 'chat:send',
        text: clean,
      })
    );
    setDraftText('');
  }

  async function handleStartVoiceCall() {
    if (inVoiceCall) {
      cleanupVoiceCall(true);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('المتصفح لا يدعم المكالمات الصوتية المباشرة.');
      return;
    }
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      setErrorMsg('الاتصال بالغرفة غير جاهز بعد.');
      return;
    }
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      inVoiceCallRef.current = true;
      setInVoiceCall(true);
      setIsMuted(false);
      wsRef.current.send(JSON.stringify({ type: 'voice:join', isMuted: false }));
    } catch {
      setErrorMsg('تعذر الوصول للميكروفون. يرجى السماح بالوصول للميكروفون للمكالمة الصوتية.');
    }
  }

  function handleToggleMute() {
    if (!localStreamRef.current) return;
    const nextMuted = !isMuted;
    for (const track of localStreamRef.current.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    setIsMuted(nextMuted);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'voice:mute', isMuted: nextMuted }));
    }
  }

  async function startVoiceNoteRecording() {
    if (isRecordingNote) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('المتصفح لا يدعم تسجيل الرسائل الصوتية.');
      return;
    }
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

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
        for (const t of stream.getTracks()) t.stop();
        if (noteTimerRef.current) {
          window.clearInterval(noteTimerRef.current);
          noteTimerRef.current = null;
        }
        setIsRecordingNote(false);

        if (noteDiscardRef.current) {
          noteChunksRef.current = [];
          return;
        }

        const mimeType = (recorder.mimeType || 'audio/webm').split(';')[0];
        const blob = new Blob(noteChunksRef.current, { type: mimeType });
        noteChunksRef.current = [];
        if (blob.size < 400) {
          setErrorMsg('التسجيل قصير جداً. حاول التحدث لفترة أطول.');
          return;
        }
        try {
          const base64 = await blobToBase64(blob);
          const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                type: 'chat:send',
                text: draftText.trim(),
                audioBase64: base64,
                audioMimeType: mimeType,
                durationSec,
              })
            );
            setDraftText('');
          }
        } catch {
          setErrorMsg('تعذر إرسال الرسالة الصوتية.');
        }
      };

      noteRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingNote(true);

      noteTimerRef.current = window.setInterval(() => {
        setNoteSeconds((s) => {
          if (s + 1 >= 45) {
            recorder.stop();
            return 45;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setErrorMsg('يرجى السماح بالوصول للميكروفون لتسجيل رسالة صوتية.');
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

  async function copyInviteLink() {
    if (!activeRoom) return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', activeRoom.id);
    const shareText =
      activeRoom.id === 'general'
        ? url.toString()
        : `رمز الغرفة: ${activeRoom.id}\n${url.toString()}`;
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // fallback ignore
    }
  }

  const voiceParticipants = useMemo(() => peers.filter((p) => p.inVoiceCall), [peers]);

  return (
    <div
      className={
        compact
          ? 'flex h-full flex-col bg-white dark:bg-slate-900'
          : 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden'
      }
    >
      {/* Hidden container holding live WebRTC remote audio elements */}
      <div ref={remoteAudioContainerRef} className="hidden" />

      {/* Top Room Header + Create Room / Join Room Bar */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-extrabold text-black dark:text-white truncate">
                {activeRoom?.title || 'تواصل المستخدمين (دردشة وصوت)'}
              </h3>
              {activeRoom && (
                <button
                  type="button"
                  onClick={() => void copyInviteLink()}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-0.5 text-[11px] font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  title="نسخ رمز الغرفة ورابط الدعوة"
                >
                  {copiedCode ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      <span>تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3 text-slate-500 dark:text-slate-400" />
                      <span dir="ltr" className="font-mono">
                        {activeRoom.id}
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>
            <p className="mt-0.5 text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-2 flex-wrap">
              <span>
                {wsStatus === 'connected'
                  ? `متصلون الآن: ${peers.length}`
                  : 'جارٍ الاتصال بالغرفة...'}
              </span>
              {voiceParticipants.length > 0 && (
                <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                  · في المكالمة الصوتية: {voiceParticipants.length}
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="min-h-[42px] flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إنشاء غرفة تواصل</span>
            </button>
          </div>
        </div>

        {/* Create New Room Form */}
        {showCreateForm && (
          <form
            onSubmit={handleCreateRoom}
            className="rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-950 p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                إنشاء غرفة دردشة وصوت جديدة بين المستخدمين
              </span>
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                required
                value={newRoomTitle}
                onChange={(e) => setNewRoomTitle(e.target.value)}
                placeholder="عنوان الغرفة (مثال: تدريب محادثة السفر)"
                maxLength={60}
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs sm:text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isCreatingRoom}
                className="rounded-lg bg-slate-900 dark:bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {isCreatingRoom ? 'جارٍ الإنشاء...' : 'إنشاء وفتح الغرفة'}
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newRoomPrivate}
                onChange={(e) => setNewRoomPrivate(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-600"
              />
              <Lock className="h-3 w-3 text-slate-500 dark:text-slate-400" />
              <span>غرفة خاصة (الدخول برمز الدعوة أو الرابط فقط)</span>
            </label>
          </form>
        )}

        {/* Room Switcher + Join by Code + Guest Display Name */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="اختيار غرفة التواصل"
            value={rooms.some((r) => r.id === activeRoomId) ? activeRoomId : 'custom'}
            onChange={(e) => {
              if (e.target.value !== 'custom') switchRoom(e.target.value);
            }}
            className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none max-w-[220px]"
          >
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} ({r.onlineCount})
              </option>
            ))}
            {!rooms.some((r) => r.id === activeRoomId) && (
              <option value="custom">غرفة خاصة ({activeRoomId})</option>
            )}
          </select>

          <form onSubmit={handleJoinByCode} className="flex items-center gap-1.5">
            <input
              type="text"
              dir="ltr"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value)}
              placeholder="رمز الغرفة..."
              maxLength={12}
              className="min-h-[40px] w-24 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono font-bold uppercase text-black dark:text-white focus:border-blue-600 focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              دخول
            </button>
          </form>

          <button
            type="button"
            onClick={() => void fetchRooms()}
            aria-label="تحديث قائمة الغرف"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-2 text-slate-600 dark:text-slate-300 hover:text-black dark:hover:text-white cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

          {!currentUser && (
            <div className="flex items-center gap-1.5 ms-auto">
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                onBlur={() => {
                  if (wsRef.current?.readyState === WebSocket.OPEN) {
                    sendRoomJoin(wsRef.current, activeRoomIdRef.current);
                  }
                }}
                placeholder="اسمك الظاهر..."
                maxLength={24}
                aria-label="الاسم الظاهر في الغرفة"
                className="min-h-[40px] w-28 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none"
              />
              {onOpenAccountModal && (
                <button
                  type="button"
                  onClick={onOpenAccountModal}
                  className="text-xs font-extrabold text-blue-700 dark:text-sky-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  حساب دائم
                </button>
              )}
            </div>
          )}
        </div>

        {/* Live WebRTC Voice Call Control Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Volume2 className="h-4 w-4 text-violet-700 dark:text-violet-300 shrink-0" />
            <div className="text-xs">
              <span className="font-extrabold text-violet-900 dark:text-violet-200">التواصل الصوتي المباشر</span>
              <span className="ms-1.5 font-semibold text-violet-800 dark:text-violet-300">
                {inVoiceCall
                  ? isMuted
                    ? '(الميكروفون مكتوم)'
                    : '(صوتك متصل بالغرفة)'
                  : '(انضم للتحدث صوتياً مباشرة مع الحضور)'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {inVoiceCall && (
              <button
                type="button"
                onClick={handleToggleMute}
                className={`min-h-[40px] flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                  isMuted
                    ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                <span>{isMuted ? 'إلغاء الكتم' : 'كتم'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleStartVoiceCall()}
              className={`min-h-[42px] flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                inVoiceCall
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              {inVoiceCall ? (
                <>
                  <PhoneOff className="h-3.5 w-3.5" />
                  <span>مغادرة الصوت</span>
                </>
              ) : (
                <>
                  <PhoneCall className="h-3.5 w-3.5" />
                  <span>اتصال صوتي مباشر</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Connected Peers Strip */}
      {peers.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs text-slate-600 dark:text-slate-300">
          <Users className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400 shrink-0" />
          <span className="shrink-0 font-extrabold text-slate-700 dark:text-slate-200">المتصلون:</span>
          {peers.map((p) => (
            <span
              key={p.peerId}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${
                p.peerId === selfPeerId
                  ? 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-sky-200'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <span>{p.displayName}</span>
              {p.inVoiceCall &&
                (p.isMuted ? (
                  <MicOff className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                ) : (
                  <Mic className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                ))}
            </span>
          ))}
        </div>
      )}

      {/* Chat & Voice Messages Feed */}
      <div
        className={`flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40 dark:bg-slate-950/60 ${
          compact ? 'min-h-[260px]' : 'h-[380px]'
        }`}
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8 space-y-2">
            <Users className="h-8 w-8 text-violet-500 dark:text-violet-400" />
            <p className="text-sm font-extrabold text-black dark:text-white">
              ابدأ المحادثة النصية أو الصوتية في هذه الغرفة
            </p>
            <p className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 p-3 text-xs font-bold text-violet-900 dark:text-violet-200 max-w-sm">
              شارك رابط الغرفة أو رمزها مع أصدقائك أو زملائك لممارسة النطق والمحادثة الإنجليزية
              سوياً في الوقت الفعلي.
            </p>
          </div>
        ) : (
          messages.filter((m) => !blocked.includes(m.senderName)).map((m) => {
            const isSelf = selfPeerId !== null && m.senderPeerId === selfPeerId;
            const safeAudio = getSafeAudioUrl(m.audioDataUrl);

            return (
              <div
                key={m.id}
                className={`flex flex-col ${isSelf ? 'items-start' : 'items-end'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${
                    isSelf
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <div
                    className={`mb-1 flex items-center gap-2 text-[11px] ${
                      isSelf ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span className="font-semibold">{isSelf ? 'أنت' : m.senderName}</span>
                    {m.senderAuthenticated && (
                      <span>· حساب موثق</span>
                    )}
                    <span>· {formatClockTime(m.createdAt)}</span>
                  </div>

                  {m.text && (
                    <p className="whitespace-pre-wrap break-words leading-relaxed">{m.text}</p>
                  )}

                  {safeAudio && (
                    <div className={m.text ? 'mt-2' : ''}>
                      <audio controls preload="metadata" src={safeAudio} className="h-8 max-w-[230px]" />
                      {m.durationSec && (
                        <p
                          className={`mt-1 text-[10px] ${
                            isSelf ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          رسالة صوتية ({m.durationSec} ث)
                        </p>
                      )}
                    </div>
                  )}
                </div>
                {!isSelf && (
                  <ReportBlock
                    sender={m.senderName}
                    senderId={m.senderName}
                    text={m.text || ''}
                    onBlock={(id) => setBlocked(blockUser(id))}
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

      {/* Message & Voice Note Composer */}
      <form
        onSubmit={handleSendText}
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
              onClick={() => void startVoiceNoteRecording()}
              aria-label="تسجيل رسالة صوتية"
              title="تسجيل رسالة صوتية للمستخدمين"
              className="h-11 w-11 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-700 dark:hover:text-sky-300 transition-colors cursor-pointer shrink-0"
            >
              <Mic className="h-4 w-4" />
            </button>

            <input
              type="text"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder="اكتب رسالة للمستخدمين..."
              maxLength={600}
              className="min-h-[44px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm font-semibold text-black dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
            />

            <button
              type="submit"
              disabled={!draftText.trim() || wsStatus !== 'connected'}
              className="min-h-[44px] flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-600 transition-colors cursor-pointer shrink-0"
            >
              <Send className="h-4 w-4" />
              <span>إرسال</span>
            </button>
          </>
        )}
      </form>
    </div>
  );
}
