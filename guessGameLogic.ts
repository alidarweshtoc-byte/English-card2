import { VocabWord } from '../types/vocab';

export interface RadialMeaningChoice {
  id: string;
  arabicMeaning: string;
  isCorrect: boolean;
}

const FALLBACK_DISTRACTOR_MEANINGS: string[] = [
  'السفر والترحال',
  'التعاون المشترك',
  'التركيز والانتباه',
  'اتخاذ القرار',
  'التطور المستمر',
  'إنجاز المهمة',
  'الفرصة المناسبة',
  'الحل السريع',
  'التجربة الجديدة',
  'المعرفة الواسعة',
  'النجاح المهني',
  'التخطيط المسبق',
  'الاستقرار النفسي',
  'الوضوح والدقة',
  'المثابرة اليومية',
  'الإبداع والابتكار',
];

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function normalizeMeaning(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Builds an ordered session queue of word IDs, prioritizing words flagged for repetition
 * (`needsRepetition`), followed by words still in `learning`, then `mastered` words.
 */
export function buildInitialGuessQueue(words: VocabWord[], maxWords = 10): string[] {
  if (words.length === 0) return [];

  const repeatFirst = shuffleArray(words.filter((w) => Boolean(w.needsRepetition)));
  const learningNext = shuffleArray(
    words.filter((w) => !w.needsRepetition && w.status === 'learning')
  );
  const masteredRest = shuffleArray(
    words.filter((w) => !w.needsRepetition && w.status === 'mastered')
  );

  return [...repeatFirst, ...learningNext, ...masteredRest]
    .slice(0, Math.max(1, maxWords))
    .map((w) => w.id);
}

/**
 * Picks circular Arabic meaning options around the center English word:
 * exactly 1 correct meaning + `(choiceCount - 1)` distinct distractors.
 */
export function buildRadialChoices(
  target: VocabWord,
  pool: VocabWord[],
  choiceCount: 3 | 4 | 6 = 6
): RadialMeaningChoice[] {
  const targetMeaningNorm = normalizeMeaning(target.arabicMeaning);
  const usedMeanings = new Set<string>([targetMeaningNorm]);
  const distractors: RadialMeaningChoice[] = [];

  const candidateWords = shuffleArray(pool.filter((w) => w.id !== target.id));
  for (const w of candidateWords) {
    if (distractors.length >= choiceCount - 1) break;
    const cleanMeaning = w.arabicMeaning.trim();
    const norm = normalizeMeaning(cleanMeaning);
    if (!cleanMeaning || usedMeanings.has(norm)) continue;
    usedMeanings.add(norm);
    distractors.push({
      id: `opt-${w.id}`,
      arabicMeaning: cleanMeaning,
      isCorrect: false,
    });
  }

  if (distractors.length < choiceCount - 1) {
    const fallbackPool = shuffleArray(FALLBACK_DISTRACTOR_MEANINGS);
    for (let i = 0; i < fallbackPool.length && distractors.length < choiceCount - 1; i += 1) {
      const meaning = fallbackPool[i];
      const norm = normalizeMeaning(meaning);
      if (usedMeanings.has(norm)) continue;
      usedMeanings.add(norm);
      distractors.push({
        id: `fallback-${i}-${norm.slice(0, 6)}`,
        arabicMeaning: meaning,
        isCorrect: false,
      });
    }
  }

  const correctOption: RadialMeaningChoice = {
    id: `opt-${target.id}-correct`,
    arabicMeaning: target.arabicMeaning.trim(),
    isCorrect: true,
  };

  return shuffleArray([correctOption, ...distractors]);
}

/**
 * Re-inserts a missed word into the active queue a couple of cards ahead so the learner
 * immediately practices and repeats words they did not know.
 */
export function enqueueWordForRepetition(
  queue: string[],
  currentIndex: number,
  wordId: string,
  offset = 2
): string[] {
  const upcomingSlice = queue.slice(currentIndex + 1);
  if (upcomingSlice.includes(wordId)) {
    return queue;
  }
  const nextQueue = [...queue];
  const insertAt = Math.min(nextQueue.length, currentIndex + 1 + Math.max(1, offset));
  nextQueue.splice(insertAt, 0, wordId);
  return nextQueue;
}
