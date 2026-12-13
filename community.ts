import crypto from 'crypto';
import fs from 'fs';
import type { IncomingMessage, Server as HttpServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { findUserById, parseCookieHeader, verifySessionToken } from './accounts.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const COMMUNITY_FILE = path.resolve(DATA_DIR, 'community.json');

if (!COMMUNITY_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid community storage path configuration.');
}

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
]);

const MAX_ROOM_MESSAGES = 45;
const MAX_STORED_ROOMS = 80;
const MAX_AUDIO_BASE64_CHARS = 1_500_000;

export interface CommunityMessageRecord {
  id: string;
  roomId: string;
  senderPeerId: string;
  senderName: string;
  senderAuthenticated: boolean;
  text: string;
  audioDataUrl?: string;
  durationSec?: number;
  createdAt: number;
}

export interface CommunityRoomRecord {
  id: string;
  title: string;
  isPrivate: boolean;
  createdBy: string;
  createdAt: number;
  messages: CommunityMessageRecord[];
}

export interface CommunityRoomSummary {
  id: string;
  title: string;
  isPrivate: boolean;
  createdBy: string;
  createdAt: number;
  onlineCount: number;
  voiceCount: number;
}

export interface CommunityPeerInfo {
  peerId: string;
  displayName: string;
  isAuthenticated: boolean;
  inVoiceCall: boolean;
  isMuted: boolean;
  joinedAt: number;
}

interface CommunityStore {
  rooms: CommunityRoomRecord[];
}

interface ConnectedPeer extends CommunityPeerInfo {
  ws: WebSocket;
  roomId: string | null;
  cookieUserId: string | null;
  isAlive: boolean;
}

const peersBySocket = new Map<WebSocket, ConnectedPeer>();
const roomConnections = new Map<string, Set<ConnectedPeer>>();

function ensureStoreFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(COMMUNITY_FILE)) {
    const initial: CommunityStore = {
      rooms: [
        {
          id: 'general',
          title: 'القاعة العامة لتعلم الإنجليزية',
          isPrivate: false,
          createdBy: 'English Card',
          createdAt: Date.now(),
          messages: [],
        },
      ],
    };
    fs.writeFileSync(COMMUNITY_FILE, JSON.stringify(initial, null, 2), 'utf-8');
  }
}

function readStore(): CommunityStore {
  ensureStoreFile();
  try {
    const raw = fs.readFileSync(COMMUNITY_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as CommunityStore;
    if (Array.isArray(parsed?.rooms)) {
      const hasGeneral = parsed.rooms.some((r) => r.id === 'general');
      if (!hasGeneral) {
        parsed.rooms.unshift({
          id: 'general',
          title: 'القاعة العامة لتعلم الإنجليزية',
          isPrivate: false,
          createdBy: 'English Card',
          createdAt: Date.now(),
          messages: [],
        });
      }
      return parsed;
    }
  } catch {
    // fallback if corrupted
  }
  return {
    rooms: [
      {
        id: 'general',
        title: 'القاعة العامة لتعلم الإنجليزية',
        isPrivate: false,
        createdBy: 'مفردات',
        createdAt: Date.now(),
        messages: [],
      },
    ],
  };
}

function writeStore(store: CommunityStore) {
  ensureStoreFile();
  const tempFile = path.resolve(DATA_DIR, `community.${crypto.randomUUID()}.tmp`);
  if (!tempFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid community temp path.');
  }
  fs.writeFileSync(tempFile, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tempFile, COMMUNITY_FILE);
}

let cachedStore: CommunityStore = readStore();

function persistStore() {
  if (cachedStore.rooms.length > MAX_STORED_ROOMS) {
    const general = cachedStore.rooms.find((r) => r.id === 'general');
    const others = cachedStore.rooms
      .filter((r) => r.id !== 'general')
      .slice(-MAX_STORED_ROOMS + 1);
    cachedStore.rooms = general ? [general, ...others] : others;
  }
  writeStore(cachedStore);
}

function findRoomById(rawRoomId: string): CommunityRoomRecord | undefined {
  const clean = rawRoomId.trim();
  if (!clean) return undefined;
  if (clean.toLowerCase() === 'general') {
    return cachedStore.rooms.find((r) => r.id === 'general');
  }
  const upper = clean.toUpperCase();
  return cachedStore.rooms.find((r) => r.id.toUpperCase() === upper);
}

function getRoomOnlineCounts(roomId: string): { onlineCount: number; voiceCount: number } {
  const set = roomConnections.get(roomId);
  if (!set) return { onlineCount: 0, voiceCount: 0 };
  let voiceCount = 0;
  for (const peer of set) {
    if (peer.inVoiceCall) voiceCount += 1;
  }
  return { onlineCount: set.size, voiceCount };
}

function toSummary(room: CommunityRoomRecord): CommunityRoomSummary {
  const counts = getRoomOnlineCounts(room.id);
  return {
    id: room.id,
    title: room.title,
    isPrivate: room.isPrivate,
    createdBy: room.createdBy,
    createdAt: room.createdAt,
    onlineCount: counts.onlineCount,
    voiceCount: counts.voiceCount,
  };
}

export function listPublicCommunityRooms(): CommunityRoomSummary[] {
  return cachedStore.rooms.filter((r) => !r.isPrivate).map(toSummary);
}

export function getCommunityRoomSummary(roomId: string): CommunityRoomSummary | null {
  const room = findRoomById(roomId);
  return room ? toSummary(room) : null;
}

export function createCommunityRoom(params: {
  title: string;
  isPrivate?: boolean;
  createdBy?: string;
}): { ok: true; room: CommunityRoomSummary } | { ok: false; error: string } {
  const cleanTitle = typeof params.title === 'string' ? params.title.trim().replace(/\s+/g, ' ') : '';
  if (cleanTitle.length < 2 || cleanTitle.length > 60) {
    return { ok: false, error: 'عنوان الغرفة يجب أن يكون بين حرفين و 60 حرفاً.' };
  }

  const cleanCreator =
    typeof params.createdBy === 'string' && params.createdBy.trim()
      ? params.createdBy.trim().slice(0, 30)
      : 'مستخدم';

  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let attempt = 0; attempt < 12; attempt++) {
    let candidate = '';
    for (let i = 0; i < 6; i++) {
      candidate += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    if (!findRoomById(candidate)) {
      code = candidate;
      break;
    }
  }
  if (!code) {
    code = crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  const newRoom: CommunityRoomRecord = {
    id: code,
    title: cleanTitle,
    isPrivate: Boolean(params.isPrivate),
    createdBy: cleanCreator,
    createdAt: Date.now(),
    messages: [],
  };

  cachedStore.rooms.push(newRoom);
  persistStore();

  return { ok: true, room: toSummary(newRoom) };
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function sanitizeDisplayName(raw: unknown, fallbackSuffix: string): string {
  if (typeof raw !== 'string') return `زائر-${fallbackSuffix}`;
  const cleaned = raw.trim().replace(/[\r\n\t<>]/g, '').replace(/\s+/g, ' ').slice(0, 24);
  return cleaned.length >= 2 ? cleaned : `زائر-${fallbackSuffix}`;
}

function getRoomPeerList(roomId: string): CommunityPeerInfo[] {
  const set = roomConnections.get(roomId);
  if (!set) return [];
  return Array.from(set).map((p) => ({
    peerId: p.peerId,
    displayName: p.displayName,
    isAuthenticated: p.isAuthenticated,
    inVoiceCall: p.inVoiceCall,
    isMuted: p.isMuted,
    joinedAt: p.joinedAt,
  }));
}

function broadcastToRoom(roomId: string, payload: unknown, excludePeerId?: string) {
  const set = roomConnections.get(roomId);
  if (!set) return;
  for (const peer of set) {
    if (excludePeerId && peer.peerId === excludePeerId) continue;
    sendJson(peer.ws, payload);
  }
}

function detachPeerFromCurrentRoom(peer: ConnectedPeer) {
  if (!peer.roomId) return;
  const oldRoomId = peer.roomId;
  const wasInVoice = peer.inVoiceCall;
  peer.roomId = null;
  peer.inVoiceCall = false;
  peer.isMuted = false;

  const set = roomConnections.get(oldRoomId);
  if (set) {
    set.delete(peer);
    if (set.size === 0) {
      roomConnections.delete(oldRoomId);
    } else {
      if (wasInVoice) {
        broadcastToRoom(oldRoomId, { type: 'voice:peer-left', peerId: peer.peerId });
      }
      broadcastToRoom(oldRoomId, {
        type: 'room:peers',
        roomId: oldRoomId,
        peers: getRoomPeerList(oldRoomId),
      });
    }
  }
}

function validateAudioPayload(
  rawBase64: unknown,
  rawMime: unknown
): { ok: true; dataUrl: string } | { ok: false; error: string } {
  if (typeof rawBase64 !== 'string' || typeof rawMime !== 'string') {
    return { ok: false, error: 'بيانات الرسالة الصوتية غير صالحة.' };
  }
  const baseMime = rawMime.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
    return { ok: false, error: 'صيغة الصوت غير مدعومة.' };
  }
  const cleanB64 = rawBase64.replace(/\s+/g, '');
  if (!cleanB64 || cleanB64.length > MAX_AUDIO_BASE64_CHARS || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
    return { ok: false, error: 'حجم الرسالة الصوتية يتجاوز الحد المسموح.' };
  }
  return { ok: true, dataUrl: `data:${baseMime};base64,${cleanB64}` };
}

export function setupCommunityWebSocket(params: {
  httpServer: HttpServer;
  sessionCookieName: string;
}) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 2 * 1024 * 1024,
  });

  params.httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    try {
      const pathname = new URL(req.url || '/', 'http://localhost').pathname;
      if (pathname !== '/ws/community') {
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  const heartbeatInterval = setInterval(() => {
    for (const [ws, peer] of peersBySocket.entries()) {
      if (!peer.isAlive) {
        detachPeerFromCurrentRoom(peer);
        peersBySocket.delete(ws);
        ws.terminate();
        continue;
      }
      peer.isAlive = false;
      ws.ping();
    }
  }, 30_000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const cookies = parseCookieHeader(req.headers.cookie);
    const cookieToken = cookies[params.sessionCookieName];
    const cookieSession = verifySessionToken(cookieToken);
    const cookieUser = cookieSession ? findUserById(cookieSession.uid) : null;

    const peerId = crypto.randomUUID();
    const peer: ConnectedPeer = {
      ws,
      peerId,
      displayName: cookieUser ? cookieUser.username : `زائر-${peerId.slice(0, 4)}`,
      isAuthenticated: Boolean(cookieUser),
      inVoiceCall: false,
      isMuted: false,
      joinedAt: Date.now(),
      roomId: null,
      cookieUserId: cookieUser ? cookieUser.id : null,
      isAlive: true,
    };

    peersBySocket.set(ws, peer);

    ws.on('pong', () => {
      peer.isAlive = true;
    });

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'error', message: 'صيغة الرسالة غير صالحة.' });
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'room:join') {
        const requestedRoomId = typeof msg.roomId === 'string' ? msg.roomId.trim() : 'general';
        const room = findRoomById(requestedRoomId);
        if (!room) {
          sendJson(ws, {
            type: 'error',
            message: 'لم يتم العثور على الغرفة. تأكد من صحة الرمز.',
          });
          return;
        }

        // Resolve authoritative identity (cookie or bearer token takes priority over guest displayName)
        let resolvedAuthUser = peer.cookieUserId ? findUserById(peer.cookieUserId) : null;
        if (!resolvedAuthUser && typeof msg.token === 'string' && msg.token.trim()) {
          const verified = verifySessionToken(msg.token.trim());
          if (verified) {
            resolvedAuthUser = findUserById(verified.uid);
          }
        }

        if (resolvedAuthUser) {
          peer.displayName = resolvedAuthUser.username;
          peer.isAuthenticated = true;
          peer.cookieUserId = resolvedAuthUser.id;
        } else {
          peer.displayName = sanitizeDisplayName(msg.displayName, peer.peerId.slice(0, 4));
          peer.isAuthenticated = false;
        }

        detachPeerFromCurrentRoom(peer);

        peer.roomId = room.id;
        peer.inVoiceCall = false;
        peer.isMuted = false;

        let set = roomConnections.get(room.id);
        if (!set) {
          set = new Set<ConnectedPeer>();
          roomConnections.set(room.id, set);
        }
        set.add(peer);

        sendJson(ws, {
          type: 'room:init',
          room: toSummary(room),
          selfPeerId: peer.peerId,
          selfDisplayName: peer.displayName,
          selfIsAuthenticated: peer.isAuthenticated,
          peers: getRoomPeerList(room.id),
          messages: room.messages,
        });

        broadcastToRoom(
          room.id,
          {
            type: 'room:peers',
            roomId: room.id,
            peers: getRoomPeerList(room.id),
          },
          peer.peerId
        );
        return;
      }

      if (!peer.roomId) {
        sendJson(ws, { type: 'error', message: 'يرجى الانضمام إلى غرفة أولاً.' });
        return;
      }

      const activeRoom = findRoomById(peer.roomId);
      if (!activeRoom) {
        sendJson(ws, { type: 'error', message: 'الغرفة لم تعد متاحة.' });
        return;
      }

      if (type === 'chat:send') {
        const cleanText = typeof msg.text === 'string' ? msg.text.trim().slice(0, 600) : '';
        let audioDataUrl: string | undefined;
        let durationSec: number | undefined;

        if (msg.audioBase64) {
          const audioCheck = validateAudioPayload(msg.audioBase64, msg.audioMimeType);
          if (!audioCheck.ok) {
            const fail = audioCheck as { ok: false; error: string };
            sendJson(ws, { type: 'error', message: fail.error });
            return;
          }
          audioDataUrl = audioCheck.dataUrl;
          if (typeof msg.durationSec === 'number' && Number.isFinite(msg.durationSec)) {
            durationSec = Math.min(120, Math.max(1, Math.round(msg.durationSec)));
          }
        }

        if (!cleanText && !audioDataUrl) {
          sendJson(ws, { type: 'error', message: 'اكتب رسالة أو سجّل صوتاً قبل الإرسال.' });
          return;
        }

        const record: CommunityMessageRecord = {
          id: crypto.randomUUID(),
          roomId: activeRoom.id,
          senderPeerId: peer.peerId,
          senderName: peer.displayName,
          senderAuthenticated: peer.isAuthenticated,
          text: cleanText,
          ...(audioDataUrl ? { audioDataUrl, durationSec } : {}),
          createdAt: Date.now(),
        };

        activeRoom.messages.push(record);
        if (activeRoom.messages.length > MAX_ROOM_MESSAGES) {
          activeRoom.messages = activeRoom.messages.slice(-MAX_ROOM_MESSAGES);
        }
        persistStore();

        broadcastToRoom(activeRoom.id, {
          type: 'message:created',
          roomId: activeRoom.id,
          message: record,
        });
        return;
      }

      if (type === 'voice:join') {
        if (!peer.inVoiceCall) {
          peer.inVoiceCall = true;
          peer.isMuted = Boolean(msg.isMuted);
          broadcastToRoom(
            activeRoom.id,
            { type: 'voice:peer-joined', peerId: peer.peerId, displayName: peer.displayName },
            peer.peerId
          );
          broadcastToRoom(activeRoom.id, {
            type: 'room:peers',
            roomId: activeRoom.id,
            peers: getRoomPeerList(activeRoom.id),
          });
        }
        return;
      }

      if (type === 'voice:leave') {
        if (peer.inVoiceCall) {
          peer.inVoiceCall = false;
          peer.isMuted = false;
          broadcastToRoom(
            activeRoom.id,
            { type: 'voice:peer-left', peerId: peer.peerId },
            peer.peerId
          );
          broadcastToRoom(activeRoom.id, {
            type: 'room:peers',
            roomId: activeRoom.id,
            peers: getRoomPeerList(activeRoom.id),
          });
        }
        return;
      }

      if (type === 'voice:mute') {
        peer.isMuted = Boolean(msg.isMuted);
        broadcastToRoom(activeRoom.id, {
          type: 'room:peers',
          roomId: activeRoom.id,
          peers: getRoomPeerList(activeRoom.id),
        });
        return;
      }

      if (type === 'rtc:offer' || type === 'rtc:answer' || type === 'rtc:ice-candidate') {
        const toPeerId = typeof msg.toPeerId === 'string' ? msg.toPeerId : '';
        if (!toPeerId || toPeerId === peer.peerId || !peer.inVoiceCall) return;

        let validatedSdp: { type: string; sdp: string } | undefined;
        let validatedCandidate: Record<string, unknown> | undefined;

        if (type === 'rtc:offer' || type === 'rtc:answer') {
          const rawSdp = msg.sdp as Record<string, unknown> | undefined;
          if (
            !rawSdp ||
            typeof rawSdp.type !== 'string' ||
            typeof rawSdp.sdp !== 'string' ||
            rawSdp.sdp.length > 32_000
          ) {
            return;
          }
          validatedSdp = { type: rawSdp.type, sdp: rawSdp.sdp };
        } else {
          const rawCand = msg.candidate as Record<string, unknown> | undefined;
          if (!rawCand || typeof rawCand !== 'object' || JSON.stringify(rawCand).length > 4_000) {
            return;
          }
          validatedCandidate = rawCand;
        }

        const roomPeers = roomConnections.get(activeRoom.id);
        if (!roomPeers) return;

        for (const target of roomPeers) {
          if (target.peerId === toPeerId && target.inVoiceCall) {
            sendJson(target.ws, {
              type,
              fromPeerId: peer.peerId,
              ...(validatedSdp ? { sdp: validatedSdp } : {}),
              ...(validatedCandidate ? { candidate: validatedCandidate } : {}),
            });
            break;
          }
        }
      }
    });

    ws.on('close', () => {
      detachPeerFromCurrentRoom(peer);
      peersBySocket.delete(ws);
    });
  });
}
