import { User as FirebaseUser } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  DirectChatMessage,
  DirectChatPeer,
  DirectChatThread,
} from '../types/vocab';
import { OperationType, handleFirestoreError } from './firestoreErrors';

const SAFE_AUDIO_DATA_URL_RE =
  /^data:audio\/(webm|ogg|mp4|mpeg|wav);base64,[A-Za-z0-9+/=]+$/;

function sanitizeName(raw: unknown, fallback = 'متعلم'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 50);
  return cleaned || fallback;
}

function sanitizeAvatar(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 60000) return undefined;
  return trimmed;
}

function isOfflineFirestoreError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: unknown; message?: unknown };
  const code = typeof record.code === 'string' ? record.code.toLowerCase() : '';
  const msg = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    msg.includes('client is offline') ||
    msg.includes('network error')
  );
}

export function buildCanonicalChatId(uid1: string, uid2: string): {
  chatId: string;
  participantA: string;
  participantB: string;
  participantIds: [string, string];
} {
  const [participantA, participantB] = uid1 < uid2 ? [uid1, uid2] : [uid2, uid1];
  return {
    chatId: `${participantA}_${participantB}`,
    participantA,
    participantB,
    participantIds: [participantA, participantB],
  };
}

function mapThreadDoc(docSnap: { id: string; data: () => unknown }): DirectChatThread | null {
  const d = docSnap.data() as Record<string, unknown>;
  const participantIdsRaw = Array.isArray(d.participantIds) ? d.participantIds : [];
  if (
    participantIdsRaw.length !== 2 ||
    typeof participantIdsRaw[0] !== 'string' ||
    typeof participantIdsRaw[1] !== 'string'
  ) {
    return null;
  }

  const createdAtMs =
    d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : Date.now();
  const updatedAtMs =
    d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : createdAtMs;

  return {
    chatId: typeof d.chatId === 'string' && d.chatId ? d.chatId : docSnap.id,
    participantIds: [participantIdsRaw[0], participantIdsRaw[1]],
    participantA: typeof d.participantA === 'string' ? d.participantA : participantIdsRaw[0],
    participantB: typeof d.participantB === 'string' ? d.participantB : participantIdsRaw[1],
    nameA: sanitizeName(d.nameA, 'متعلم'),
    nameB: sanitizeName(d.nameB, 'متعلم'),
    ...(typeof d.avatarA === 'string' && d.avatarA ? { avatarA: d.avatarA } : {}),
    ...(typeof d.avatarB === 'string' && d.avatarB ? { avatarB: d.avatarB } : {}),
    lastMessageText: typeof d.lastMessageText === 'string' ? d.lastMessageText : '',
    lastMessageKind: d.lastMessageKind === 'voice' ? 'voice' : 'text',
    lastMessageSenderId:
      typeof d.lastMessageSenderId === 'string' ? d.lastMessageSenderId : '',
    unreadForUid: typeof d.unreadForUid === 'string' ? d.unreadForUid : '',
    createdAtMs,
    updatedAtMs,
  };
}

function mapMessageDoc(docSnap: { id: string; data: () => unknown }): DirectChatMessage | null {
  const d = docSnap.data() as Record<string, unknown>;
  const participantIdsRaw = Array.isArray(d.participantIds) ? d.participantIds : [];
  if (
    participantIdsRaw.length !== 2 ||
    typeof participantIdsRaw[0] !== 'string' ||
    typeof participantIdsRaw[1] !== 'string'
  ) {
    return null;
  }

  const createdAtMs =
    d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : Date.now();
  const rawAudio = typeof d.audioDataUrl === 'string' ? d.audioDataUrl : undefined;
  const safeAudio = rawAudio && SAFE_AUDIO_DATA_URL_RE.test(rawAudio) ? rawAudio : undefined;

  return {
    id: typeof d.id === 'string' && d.id ? d.id : docSnap.id,
    chatId: typeof d.chatId === 'string' ? d.chatId : '',
    participantIds: [participantIdsRaw[0], participantIdsRaw[1]],
    senderId: typeof d.senderId === 'string' ? d.senderId : '',
    recipientId: typeof d.recipientId === 'string' ? d.recipientId : '',
    senderName: sanitizeName(d.senderName, 'متعلم'),
    kind: d.kind === 'voice' ? 'voice' : 'text',
    text: typeof d.text === 'string' ? d.text : '',
    ...(safeAudio ? { audioDataUrl: safeAudio } : {}),
    ...(typeof d.durationSec === 'number' ? { durationSec: d.durationSec } : {}),
    createdAtMs,
  };
}

export function subscribeUserDirectChats(
  currentUid: string,
  onThreads: (threads: DirectChatThread[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!auth.currentUser || !currentUid) {
    return () => undefined;
  }

  const q = query(
    collection(db, 'directChats'),
    where('participantIds', 'array-contains', currentUid),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const threads = snapshot.docs
        .map((docSnap) => mapThreadDoc(docSnap))
        .filter((t): t is DirectChatThread => t !== null)
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      onThreads(threads);
    },
    (error) => {
      if (isOfflineFirestoreError(error)) {
        if (onError) onError(error);
        return;
      }
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, 'directChats');
      }
    }
  );
}

export function subscribeDirectChatMessages(
  chatId: string,
  currentUid: string,
  onMessages: (messages: DirectChatMessage[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!auth.currentUser || !chatId || !currentUid) {
    return () => undefined;
  }

  const path = `directChats/${chatId}/messages`;
  const q = query(
    collection(db, 'directChats', chatId, 'messages'),
    where('participantIds', 'array-contains', currentUid),
    limit(300)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const messages = snapshot.docs
        .map((docSnap) => mapMessageDoc(docSnap))
        .filter((m): m is DirectChatMessage => m !== null)
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onMessages(messages);
    },
    (error) => {
      if (isOfflineFirestoreError(error)) {
        if (onError) onError(error);
        return;
      }
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    }
  );
}

export interface SendDirectMessageParams {
  firebaseUser: FirebaseUser;
  selfUsername: string;
  selfAvatar?: string;
  peer: DirectChatPeer;
  kind: 'text' | 'voice';
  text: string;
  audioDataUrl?: string;
  durationSec?: number;
  threadExists: boolean;
}

export async function sendDirectMessage({
  firebaseUser,
  selfUsername,
  selfAvatar,
  peer,
  kind,
  text,
  audioDataUrl,
  durationSec,
  threadExists,
}: SendDirectMessageParams): Promise<void> {
  if (!firebaseUser?.uid) {
    throw new Error('يرجى تسجيل الدخول بحسابك لإرسال الرسائل الشخصية.');
  }
  const selfUid = firebaseUser.uid;
  if (!peer.uid || peer.uid === selfUid) {
    throw new Error('لا يمكن مراسلة هذا الحساب.');
  }

  const cleanText = text.trim().slice(0, 1000);
  if (kind === 'text' && !cleanText) {
    throw new Error('اكتب نص الرسالة أولاً.');
  }

  let cleanAudio: string | undefined;
  if (kind === 'voice') {
    if (!audioDataUrl || !SAFE_AUDIO_DATA_URL_RE.test(audioDataUrl)) {
      throw new Error('بيانات التسجيل الصوتي غير صالحة.');
    }
    if (audioDataUrl.length > 500_000) {
      throw new Error('الرسالة الصوتية طويلة جداً. يرجى تسجيل رسالة أقصر (أقل من 35 ثانية).');
    }
    cleanAudio = audioDataUrl;
  }

  const { chatId, participantA, participantB, participantIds } = buildCanonicalChatId(
    selfUid,
    peer.uid
  );
  const messageId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const cleanSelfName = sanitizeName(
    selfUsername,
    firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'متعلم'
  );
  const cleanPeerName = sanitizeName(peer.username, 'متعلم');
  const cleanSelfAvatar = sanitizeAvatar(selfAvatar ?? firebaseUser.photoURL ?? undefined);
  const cleanPeerAvatar = sanitizeAvatar(peer.avatarDataUrl);

  const isSelfA = selfUid === participantA;
  const nameA = isSelfA ? cleanSelfName : cleanPeerName;
  const nameB = isSelfA ? cleanPeerName : cleanSelfName;
  const avatarA = isSelfA ? cleanSelfAvatar : cleanPeerAvatar;
  const avatarB = isSelfA ? cleanPeerAvatar : cleanSelfAvatar;

  const previewText =
    kind === 'voice'
      ? cleanText
        ? `رسالة صوتية: ${cleanText}`.slice(0, 200)
        : `رسالة صوتية (${Math.max(1, Math.round(durationSec || 1))} ث)`
      : cleanText.slice(0, 200);

  const chatRef = doc(db, 'directChats', chatId);
  const msgRef = doc(db, 'directChats', chatId, 'messages', messageId);

  const msgPayload: Record<string, unknown> = {
    id: messageId,
    chatId,
    participantIds,
    senderId: selfUid,
    recipientId: peer.uid,
    senderName: cleanSelfName,
    kind,
    text: cleanText,
    createdAt: serverTimestamp(),
  };

  if (cleanAudio) {
    msgPayload.audioDataUrl = cleanAudio;
    msgPayload.durationSec = Math.min(120, Math.max(1, Math.round(durationSec || 1)));
  }

  const writeAttempt = async (asUpdate: boolean) => {
    const batch = writeBatch(db);
    if (asUpdate) {
      const updatePayload: Record<string, unknown> = {
        nameA,
        nameB,
        lastMessageText: previewText,
        lastMessageKind: kind,
        lastMessageSenderId: selfUid,
        unreadForUid: peer.uid,
        updatedAt: serverTimestamp(),
      };
      if (avatarA) updatePayload.avatarA = avatarA;
      if (avatarB) updatePayload.avatarB = avatarB;
      batch.update(chatRef, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        chatId,
        participantIds,
        participantA,
        participantB,
        nameA,
        nameB,
        lastMessageText: previewText,
        lastMessageKind: kind,
        lastMessageSenderId: selfUid,
        unreadForUid: peer.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (avatarA) createPayload.avatarA = avatarA;
      if (avatarB) createPayload.avatarB = avatarB;
      batch.set(chatRef, createPayload);
    }
    batch.set(msgRef, msgPayload);
    await batch.commit();
  };

  try {
    await writeAttempt(threadExists);
  } catch (err) {
    if (!threadExists && !isOfflineFirestoreError(err)) {
      // Handle rare simultaneous creation race by retrying as an update
      try {
        await writeAttempt(true);
        return;
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.WRITE, `directChats/${chatId}`);
      }
    }
    if (isOfflineFirestoreError(err)) {
      throw new Error('تعذر إرسال الرسالة لعدم توفر اتصال بالإنترنت.');
    }
    handleFirestoreError(err, OperationType.WRITE, `directChats/${chatId}`);
  }
}

export async function markDirectChatAsRead(chatId: string): Promise<void> {
  if (!auth.currentUser || !chatId) return;
  try {
    await updateDoc(doc(db, 'directChats', chatId), {
      unreadForUid: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isOfflineFirestoreError(err)) return;
    // Do not crash UI if already marked read concurrently
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.toLowerCase().includes('permission')) {
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, `directChats/${chatId}`);
  }
}

export async function deleteDirectMessage(chatId: string, messageId: string): Promise<void> {
  if (!auth.currentUser || !chatId || !messageId) return;
  const path = `directChats/${chatId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'directChats', chatId, 'messages', messageId));
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      throw new Error('تعذر حذف الرسالة دون اتصال بالإنترنت.');
    }
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
