import { DifficultyLevel, ExtractedWordCandidate, PartOfSpeech } from '../types/vocab';
import { lookupBuiltInWord } from './offlineDictionary';
import {
  hasReadyLocalAi,
  shouldPreferLocalAiFirst,
  translateWithLocalAi,
} from './localAi';

export interface InspectedWordResult extends ExtractedWordCandidate {
  isOfflineMatch?: boolean;
}

const wordLookupCache = new Map<string, InspectedWordResult>();

export function cleanEnglishToken(raw: string): string {
  return raw.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9'-]+$/g, '').trim();
}

export function lookupWordSynchronously(rawToken: string): InspectedWordResult | null {
  const cleaned = cleanEnglishToken(rawToken);
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  const cached = wordLookupCache.get(lower);
  if (cached) return cached;

  const builtIn = lookupBuiltInWord(lower);
  if (builtIn) {
    const res: InspectedWordResult = {
      word: builtIn.word,
      arabicMeaning: builtIn.arabicMeaning,
      partOfSpeech: builtIn.partOfSpeech,
      phonetic: builtIn.phonetic,
      exampleEn: builtIn.exampleEn,
      exampleAr: builtIn.exampleAr,
      level: builtIn.level,
      isOfflineMatch: true,
    };
    wordLookupCache.set(lower, res);
    return res;
  }

  return null;
}

export async function translateAndInspectWord(
  rawToken: string,
  fallbackLevel: DifficultyLevel = 'intermediate'
): Promise<InspectedWordResult> {
  const cleaned = cleanEnglishToken(rawToken);
  if (!cleaned) {
    throw new Error('كلمة غير صالحة للترجمة.');
  }

  const syncHit = lookupWordSynchronously(cleaned);
  if (syncHit) {
    return syncHit;
  }

  const lower = cleaned.toLowerCase();

  const runLocalLookup = async (): Promise<InspectedWordResult | null> => {
    if (!hasReadyLocalAi()) return null;
    const localRes = await translateWithLocalAi({
      text: cleaned,
      direction: 'en-ar',
      specialty: 'general',
    });
    const card = localRes.suggestedCard;
    if (!card && !localRes.translatedText) return null;
    const resObj: InspectedWordResult = {
      word: card?.word || cleaned,
      arabicMeaning: card?.arabicMeaning || localRes.translatedText || '—',
      partOfSpeech: (card?.partOfSpeech as PartOfSpeech) || 'other',
      phonetic: card?.phonetic || `/${lower}/`,
      exampleEn: card?.exampleEn || '',
      exampleAr: card?.exampleAr || '',
      level: (card?.level as DifficultyLevel) || fallbackLevel,
      isOfflineMatch: true,
    };
    wordLookupCache.set(lower, resObj);
    return resObj;
  };

  if (shouldPreferLocalAiFirst()) {
    const localHit = await runLocalLookup().catch(() => null);
    if (localHit) return localHit;
  }

  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: cleaned,
        direction: 'en-ar',
        specialty: 'general',
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      translatedText?: string;
      suggestedCard?: Partial<ExtractedWordCandidate>;
      matchedEntry?: Partial<ExtractedWordCandidate>;
      error?: string;
    };

    if (!res.ok) {
      throw new Error(data.error || 'تعذر ترجمة هذه الكلمة حالياً.');
    }

    const card = data.matchedEntry || data.suggestedCard;
    const result: InspectedWordResult = {
      word: card?.word || cleaned,
      arabicMeaning: card?.arabicMeaning || data.translatedText || '—',
      partOfSpeech: (card?.partOfSpeech as PartOfSpeech) || 'other',
      phonetic: card?.phonetic || `/${lower}/`,
      exampleEn: card?.exampleEn || '',
      exampleAr: card?.exampleAr || '',
      level: (card?.level as DifficultyLevel) || fallbackLevel,
      isOfflineMatch: false,
    };

    wordLookupCache.set(lower, result);
    return result;
  } catch (err) {
    const localHit = await runLocalLookup().catch(() => null);
    if (localHit) return localHit;
    throw err;
  }
}
