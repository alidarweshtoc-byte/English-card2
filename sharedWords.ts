import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const SHARED_WORDS_FILE = path.resolve(DATA_DIR, 'shared-words.json');

if (!SHARED_WORDS_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid shared words storage path configuration.');
}

const VALID_POS = new Set(['noun', 'verb', 'adjective', 'adverb', 'phrase', 'other']);
const VALID_LEVELS = new Set(['beginner', 'intermediate', 'advanced']);
const MAX_SHARED_WORDS = 2000;

export interface SharedVocabWordRecord {
  id: string;
  word: string;
  wordLower: string;
  arabicMeaning: string;
  partOfSpeech: 'noun' | 'verb' | 'adjective' | 'adverb' | 'phrase' | 'other';
  phonetic: string;
  exampleEn: string;
  exampleAr: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  deck: string;
  addedBy: string;
  saveCount: number;
  createdAt: number;
  updatedAt: number;
}

interface SharedWordsStore {
  words: SharedVocabWordRecord[];
}

export interface SharedWordCandidateInput {
  word: unknown;
  arabicMeaning: unknown;
  partOfSpeech?: unknown;
  phonetic?: unknown;
  exampleEn?: unknown;
  exampleAr?: unknown;
  level?: unknown;
  deck?: unknown;
}

function ensureStoreFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(SHARED_WORDS_FILE)) {
    const initial: SharedWordsStore = { words: [] };
    fs.writeFileSync(SHARED_WORDS_FILE, JSON.stringify(initial, null, 2), 'utf-8');
  }
}

function readStore(): SharedWordsStore {
  ensureStoreFile();
  try {
    const raw = fs.readFileSync(SHARED_WORDS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as SharedWordsStore;
    if (Array.isArray(parsed?.words)) {
      return parsed;
    }
  } catch {
    // fallback if file is corrupted
  }
  return { words: [] };
}

function writeStore(store: SharedWordsStore) {
  ensureStoreFile();
  const tempFile = path.resolve(DATA_DIR, `shared-words.${crypto.randomUUID()}.tmp`);
  if (!tempFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid shared words temp path.');
  }
  fs.writeFileSync(tempFile, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tempFile, SHARED_WORDS_FILE);
}

let cachedStore: SharedWordsStore = readStore();

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[<>]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Validates that a word candidate is a genuine English word/short phrase with a real meaning
 * (rejects gibberish, URLs, HTML/scripts, pure symbols, or empty meanings).
 */
const BASIC_A1_A2_WORDS = new Set([
  'about', 'after', 'again', 'air', 'all', 'always', 'and', 'animal', 'answer', 'apple', 'ask',
  'back', 'bad', 'bag', 'ball', 'bank', 'beautiful', 'because', 'bed', 'before', 'begin', 'best',
  'better', 'big', 'bird', 'black', 'blue', 'body', 'book', 'box', 'boy', 'bread', 'breakfast',
  'brother', 'brown', 'bus', 'buy', 'call', 'car', 'cat', 'chair', 'cheap', 'child', 'city',
  'clean', 'close', 'clothes', 'cloud', 'coffee', 'cold', 'color', 'come', 'cook', 'cool',
  'country', 'cup', 'cut', 'dad', 'dark', 'day', 'desk', 'dinner', 'doctor', 'dog', 'door',
  'drink', 'drive', 'early', 'easy', 'eat', 'egg', 'end', 'evening', 'every', 'eye', 'face',
  'family', 'far', 'fast', 'father', 'feel', 'find', 'fine', 'finish', 'fire', 'first', 'fish',
  'floor', 'flower', 'food', 'foot', 'friend', 'fruit', 'full', 'fun', 'game', 'garden', 'get',
  'girl', 'give', 'glass', 'go', 'good', 'great', 'green', 'group', 'hair', 'hand', 'happy',
  'hard', 'hat', 'have', 'head', 'hear', 'hello', 'help', 'here', 'high', 'home', 'hope',
  'hospital', 'hot', 'hotel', 'hour', 'house', 'how', 'hungry', 'idea', 'important', 'inside',
  'job', 'juice', 'keep', 'key', 'kind', 'kitchen', 'know', 'large', 'last', 'late', 'learn',
  'leave', 'left', 'leg', 'lesson', 'letter', 'life', 'light', 'like', 'listen', 'little', 'live',
  'long', 'look', 'love', 'low', 'lunch', 'make', 'man', 'many', 'map', 'market', 'meal', 'meet',
  'milk', 'minute', 'money', 'month', 'moon', 'more', 'morning', 'mother', 'move', 'much',
  'music', 'name', 'near', 'need', 'never', 'new', 'next', 'nice', 'night', 'noise', 'north',
  'nose', 'now', 'number', 'often', 'old', 'open', 'orange', 'outside', 'page', 'paper', 'parent',
  'park', 'part', 'party', 'pay', 'pen', 'people', 'person', 'phone', 'photo', 'picture', 'place',
  'plan', 'plant', 'play', 'please', 'poor', 'price', 'problem', 'put', 'question', 'quick',
  'quiet', 'rain', 'read', 'ready', 'red', 'remember', 'rest', 'rice', 'rich', 'ride', 'right',
  'river', 'road', 'room', 'run', 'sad', 'safe', 'salt', 'same', 'say', 'school', 'sea', 'season',
  'see', 'sell', 'send', 'shoe', 'shop', 'short', 'show', 'sick', 'simple', 'sing', 'sister',
  'sit', 'sleep', 'slow', 'small', 'smile', 'snow', 'some', 'son', 'song', 'soon', 'sorry',
  'sound', 'south', 'speak', 'sport', 'spring', 'stand', 'star', 'start', 'station', 'stay',
  'stop', 'store', 'story', 'street', 'strong', 'student', 'study', 'sugar', 'summer', 'sun',
  'sweet', 'swim', 'table', 'take', 'talk', 'tall', 'tea', 'teach', 'teacher', 'team', 'tell',
  'test', 'thank', 'thing', 'think', 'ticket', 'time', 'tired', 'today', 'together', 'tomorrow',
  'tonight', 'town', 'train', 'travel', 'tree', 'trip', 'true', 'try', 'turn', 'understand',
  'use', 'usually', 'visit', 'wait', 'wake', 'walk', 'wall', 'want', 'warm', 'wash', 'watch',
  'water', 'way', 'weather', 'week', 'welcome', 'well', 'west', 'white', 'why', 'wife', 'win',
  'wind', 'window', 'winter', 'woman', 'word', 'work', 'world', 'write', 'wrong', 'year', 'yellow',
  'yes', 'yesterday', 'young',
]);

export function estimateWordStrengthFallback(rawWord: string): SharedVocabWordRecord['level'] {
  const clean = rawWord.trim().toLowerCase();
  if (!clean) return 'intermediate';
  if (BASIC_A1_A2_WORDS.has(clean)) return 'beginner';

  // Multi-word idiomatic expressions or long Latinate/academic words lean advanced
  const wordParts = clean.split(/\s+/).filter(Boolean);
  if (wordParts.length >= 3) return 'advanced';

  const primary = wordParts[0] || clean;
  if (
    primary.length >= 10 ||
    /(?:ology|graphy|ization|isation|acious|icious|uous|esque|phobia|morphous|paradigm|resilient|ubiquitous)$/i.test(
      primary
    )
  ) {
    return 'advanced';
  }
  if (primary.length <= 4 && !/^(?:cue|era|vex|wry|apt|irk|ebb|kin|zen)$/i.test(primary)) {
    return 'beginner';
  }
  return 'intermediate';
}

export function validateSharedWordCandidate(
  input: SharedWordCandidateInput
):
  | {
      valid: true;
      cleaned: {
        word: string;
        wordLower: string;
        arabicMeaning: string;
        partOfSpeech: SharedVocabWordRecord['partOfSpeech'];
        phonetic: string;
        exampleEn: string;
        exampleAr: string;
        level: SharedVocabWordRecord['level'];
        deck: string;
      };
    }
  | { valid: false; reason: string } {
  const word = sanitizeText(input.word, 80);
  const arabicMeaning = sanitizeText(input.arabicMeaning, 200);

  if (!word || word.length < 1 || word.length > 80) {
    return { valid: false, reason: 'الكلمة الإنجليزية فارغة أو طويلة جداً.' };
  }
  if (!/[A-Za-z]/.test(word)) {
    return { valid: false, reason: 'يجب أن تحتوي الكلمة على حروف إنجليزية.' };
  }
  if (!/^[A-Za-z][A-Za-z0-9\s'’.,?!/-]{0,79}$/.test(word)) {
    return { valid: false, reason: 'صيغة الكلمة الإنجليزية غير صالحة.' };
  }
  if (/https?:\/\/|www\./i.test(word)) {
    return { valid: false, reason: 'لا يُسمح بإدخال روابط.' };
  }
  // Reject obvious keyboard mash like "aaaaaa"
  if (/(.)\1{4,}/i.test(word)) {
    return { valid: false, reason: 'الكلمة تبدو غير حقيقية.' };
  }
  // Single long word without any vowel (excluding common acronyms <= 4 chars)
  if (!word.includes(' ') && word.length >= 6 && !/[aeiouy]/i.test(word)) {
    return { valid: false, reason: 'الكلمة لا تبدو كلمة إنجليزية صحيحة.' };
  }

  if (!arabicMeaning || arabicMeaning.length < 1) {
    return { valid: false, reason: 'المعنى العربي مطلوب.' };
  }
  if (!/[\u0600-\u06FF\p{L}]/u.test(arabicMeaning)) {
    return { valid: false, reason: 'يرجى إدخال معنى صحيح واضح.' };
  }
  if (/(.)\1{5,}/.test(arabicMeaning)) {
    return { valid: false, reason: 'المعنى المدخل يبدو غير صالح.' };
  }

  const posRaw = sanitizeText(input.partOfSpeech, 20).toLowerCase();
  const partOfSpeech = (
    VALID_POS.has(posRaw) ? posRaw : 'other'
  ) as SharedVocabWordRecord['partOfSpeech'];

  const levelRaw = sanitizeText(input.level, 20).toLowerCase();
  const level = (
    VALID_LEVELS.has(levelRaw) ? levelRaw : estimateWordStrengthFallback(word)
  ) as SharedVocabWordRecord['level'];

  const wordLower = word.toLowerCase();
  const phonetic = sanitizeText(input.phonetic, 80) || `/${wordLower}/`;
  const exampleEn = sanitizeText(input.exampleEn, 240);
  const exampleAr = sanitizeText(input.exampleAr, 240);
  const deck = sanitizeText(input.deck, 60) || 'كلمات المستخدمين';

  return {
    valid: true,
    cleaned: {
      word,
      wordLower,
      arabicMeaning,
      partOfSpeech,
      phonetic,
      exampleEn,
      exampleAr,
      level,
      deck,
    },
  };
}

export interface EmailStoredWordSource {
  candidate: SharedWordCandidateInput;
  addedBy: string;
  createdAt?: number;
}

export function listSharedWords(
  query?: string,
  registeredEmailWords?: EmailStoredWordSource[]
): SharedVocabWordRecord[] {
  const mergedMap = new Map<string, SharedVocabWordRecord>();

  for (const record of cachedStore.words) {
    mergedMap.set(record.wordLower, { ...record });
  }

  if (Array.isArray(registeredEmailWords)) {
    for (const entry of registeredEmailWords) {
      const check = validateSharedWordCandidate(entry.candidate);
      if (!check.valid) continue;
      const { cleaned } = check;
      const existing = mergedMap.get(cleaned.wordLower);
      const ts = typeof entry.createdAt === 'number' ? entry.createdAt : Date.now();
      const safeAuthor = sanitizeText(entry.addedBy, 30) || 'مستخدم';

      if (existing) {
        mergedMap.set(cleaned.wordLower, {
          ...existing,
          phonetic:
            existing.phonetic && existing.phonetic !== `/${existing.wordLower}/`
              ? existing.phonetic
              : cleaned.phonetic,
          exampleEn: existing.exampleEn || cleaned.exampleEn,
          exampleAr: existing.exampleAr || cleaned.exampleAr,
          updatedAt: Math.max(existing.updatedAt, ts),
        });
      } else {
        const deterministicId = `email-${crypto
          .createHash('sha1')
          .update(cleaned.wordLower)
          .digest('hex')
          .slice(0, 12)}`;
        mergedMap.set(cleaned.wordLower, {
          id: deterministicId,
          word: cleaned.word,
          wordLower: cleaned.wordLower,
          arabicMeaning: cleaned.arabicMeaning,
          partOfSpeech: cleaned.partOfSpeech,
          phonetic: cleaned.phonetic,
          exampleEn: cleaned.exampleEn,
          exampleAr: cleaned.exampleAr,
          level: cleaned.level,
          deck: cleaned.deck,
          addedBy: safeAuthor,
          saveCount: 1,
          createdAt: ts,
          updatedAt: ts,
        });
      }
    }
  }

  const cleanQuery = (query ?? '').trim().toLowerCase();
  const sorted = Array.from(mergedMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  if (!cleanQuery) return sorted;
  return sorted.filter(
    (item) =>
      item.wordLower.includes(cleanQuery) ||
      item.arabicMeaning.toLowerCase().includes(cleanQuery) ||
      item.exampleEn.toLowerCase().includes(cleanQuery)
  );
}

export function upsertSharedWords(
  items: Array<{
    word: string;
    wordLower: string;
    arabicMeaning: string;
    partOfSpeech: SharedVocabWordRecord['partOfSpeech'];
    phonetic: string;
    exampleEn: string;
    exampleAr: string;
    level: SharedVocabWordRecord['level'];
    deck: string;
  }>,
  addedBy: string
): { addedCount: number; updatedCount: number; savedWords: SharedVocabWordRecord[] } {
  const cleanContributor = sanitizeText(addedBy, 30) || 'مستخدم';
  const now = Date.now();
  let addedCount = 0;
  let updatedCount = 0;
  const savedWords: SharedVocabWordRecord[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const existingIdx = cachedStore.words.findIndex((w) => w.wordLower === item.wordLower);
    if (existingIdx !== -1) {
      const existing = cachedStore.words[existingIdx];
      const merged: SharedVocabWordRecord = {
        ...existing,
        phonetic:
          existing.phonetic && existing.phonetic !== `/${existing.wordLower}/`
            ? existing.phonetic
            : item.phonetic,
        exampleEn: existing.exampleEn || item.exampleEn,
        exampleAr: existing.exampleAr || item.exampleAr,
        saveCount: existing.saveCount + 1,
        updatedAt: now + i,
      };
      cachedStore.words[existingIdx] = merged;
      savedWords.push(merged);
      updatedCount += 1;
    } else {
      const created: SharedVocabWordRecord = {
        id: `shared-${now}-${crypto.randomUUID().slice(0, 8)}`,
        word: item.word,
        wordLower: item.wordLower,
        arabicMeaning: item.arabicMeaning,
        partOfSpeech: item.partOfSpeech,
        phonetic: item.phonetic,
        exampleEn: item.exampleEn,
        exampleAr: item.exampleAr,
        level: item.level,
        deck: item.deck,
        addedBy: cleanContributor,
        saveCount: 1,
        createdAt: now + i,
        updatedAt: now + i,
      };
      cachedStore.words.push(created);
      savedWords.push(created);
      addedCount += 1;
    }
  }

  if (cachedStore.words.length > MAX_SHARED_WORDS) {
    cachedStore.words = [...cachedStore.words]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SHARED_WORDS);
  }

  if (addedCount > 0 || updatedCount > 0) {
    writeStore(cachedStore);
  }

  return { addedCount, updatedCount, savedWords };
}

/**
 * Syncs words from an email account's storage into the shared library without
 * inflating saveCount when the same user saves unrelated progress changes.
 */
export function syncMissingSharedWords(
  items: Array<{
    word: string;
    wordLower: string;
    arabicMeaning: string;
    partOfSpeech: SharedVocabWordRecord['partOfSpeech'];
    phonetic: string;
    exampleEn: string;
    exampleAr: string;
    level: SharedVocabWordRecord['level'];
    deck: string;
  }>,
  addedBy: string
): number {
  const cleanContributor = sanitizeText(addedBy, 30) || 'مستخدم';
  const existingSet = new Set(cachedStore.words.map((w) => w.wordLower));
  const now = Date.now();
  let addedCount = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (existingSet.has(item.wordLower)) continue;
    existingSet.add(item.wordLower);
    cachedStore.words.push({
      id: `email-${crypto
        .createHash('sha1')
        .update(item.wordLower)
        .digest('hex')
        .slice(0, 12)}`,
      word: item.word,
      wordLower: item.wordLower,
      arabicMeaning: item.arabicMeaning,
      partOfSpeech: item.partOfSpeech,
      phonetic: item.phonetic,
      exampleEn: item.exampleEn,
      exampleAr: item.exampleAr,
      level: item.level,
      deck: item.deck,
      addedBy: cleanContributor,
      saveCount: 1,
      createdAt: now + i,
      updatedAt: now + i,
    });
    addedCount += 1;
  }

  if (cachedStore.words.length > MAX_SHARED_WORDS) {
    cachedStore.words = [...cachedStore.words]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SHARED_WORDS);
  }

  if (addedCount > 0) {
    writeStore(cachedStore);
  }
  return addedCount;
}

export function updateSharedWordLevels(
  updates: Array<{ id: string; level: SharedVocabWordRecord['level'] }>
): number {
  const updateMap = new Map<string, SharedVocabWordRecord['level']>();
  for (const u of updates) {
    if (VALID_LEVELS.has(u.level)) {
      updateMap.set(u.id, u.level);
    }
  }
  if (updateMap.size === 0) return 0;

  let changedCount = 0;
  cachedStore.words = cachedStore.words.map((w) => {
    const nextLevel = updateMap.get(w.id);
    if (nextLevel && nextLevel !== w.level) {
      changedCount += 1;
      return { ...w, level: nextLevel };
    }
    return w;
  });

  if (changedCount > 0) {
    writeStore(cachedStore);
  }
  return changedCount;
}
