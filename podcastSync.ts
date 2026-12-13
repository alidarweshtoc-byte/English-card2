export interface ParsedToken {
  text: string;
  isWord: boolean;
  cleanLower: string;
  isPriority: boolean;
  charStart: number;
  charEnd: number;
  wordIndex: number; // -1 for whitespace/punctuation
}

export interface WordTimingInterval {
  wordIndex: number;
  startRatio: number;
  endRatio: number;
  weight: number;
}

export interface ParsedSentence {
  globalIndex: number;
  paragraphIndex: number;
  text: string;
  tokens: ParsedToken[];
  wordCount: number;
  intervals: WordTimingInterval[];
  totalWeight: number;
}

export interface ParsedParagraph {
  paragraphIndex: number;
  ar?: string;
  sentences: ParsedSentence[];
}

export function splitParagraphIntoPlayableSentences(paragraphText: string): string[] {
  const clean = paragraphText.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const protectedText = clean
    .replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|U\.S|U\.K)\./gi, '$1\u0000')
    .replace(/(\d)\.(\d)/g, '$1\u0001$2');

  const rawMatches = protectedText.match(/[^.!?]+(?:[.!?]+["'”’)]*|$)/g) || [protectedText];
  const restored = rawMatches
    .map((s) => s.replace(/\u0000/g, '.').replace(/\u0001/g, '.').trim())
    .filter(Boolean);

  const finalSentences: string[] = [];
  for (const sentence of restored) {
    if (sentence.length <= 420) {
      finalSentences.push(sentence);
      continue;
    }
    const words = sentence.split(/\s+/);
    let chunk = '';
    for (const w of words) {
      if (chunk.length + w.length + 1 > 260 && chunk.length > 0) {
        finalSentences.push(chunk.trim());
        chunk = w;
      } else {
        chunk = chunk ? `${chunk} ${w}` : w;
      }
    }
    if (chunk.trim()) finalSentences.push(chunk.trim());
  }

  return finalSentences;
}

export function estimateWordWeight(wordText: string, trailingText: string): number {
  const alpha = wordText.toLowerCase().replace(/[^a-z']/g, '');
  if (!alpha) return 1.0;

  const vowelClusters = alpha.match(/[aeiouy]+/g);
  let syllables = vowelClusters ? vowelClusters.length : 1;
  if (alpha.length > 3 && alpha.endsWith('e') && !alpha.endsWith('le')) {
    syllables = Math.max(1, syllables - 1);
  }
  const baseWeight = 0.65 + syllables * 0.72 + alpha.length * 0.09;

  let pauseWeight = 0;
  if (/[,;:]/.test(trailingText)) pauseWeight += 0.55;
  if (/[.!?]/.test(trailingText)) pauseWeight += 0.85;
  if (/[\n—-]/.test(trailingText)) pauseWeight += 0.35;

  return baseWeight + pauseWeight;
}

export function parseSentenceTokens(
  sentenceText: string,
  prioritySet: Set<string>,
  globalIndex: number,
  paragraphIndex: number
): ParsedSentence {
  const tokens: ParsedToken[] = [];
  const tokenRegex = /([A-Za-z0-9]+(?:['’`-][A-Za-z0-9]+)*)|([^A-Za-z0-9]+)/g;

  let wordCounter = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(sentenceText)) !== null) {
    const raw = match[0];
    const isWord = Boolean(match[1]);
    const cleanLower = isWord ? raw.toLowerCase().replace(/[^a-z0-9'-]/g, '') : '';
    let isPriority = false;
    if (isWord && cleanLower) {
      if (prioritySet.has(cleanLower)) {
        isPriority = true;
      } else {
        for (const target of prioritySet) {
          if (
            target.length >= 4 &&
            (cleanLower === target ||
              cleanLower.startsWith(target) ||
              (cleanLower.length >= 4 && target.startsWith(cleanLower)))
          ) {
            isPriority = true;
            break;
          }
        }
      }
    }

    tokens.push({
      text: raw,
      isWord,
      cleanLower,
      isPriority,
      charStart: match.index,
      charEnd: match.index + raw.length,
      wordIndex: isWord ? wordCounter++ : -1,
    });
  }

  const intervals: WordTimingInterval[] = [];
  let totalWeight = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.isWord) continue;
    const nextTok = tokens[i + 1];
    const trailing = nextTok && !nextTok.isWord ? nextTok.text : '';
    const weight = estimateWordWeight(tok.text, trailing);
    intervals.push({
      wordIndex: tok.wordIndex,
      startRatio: totalWeight,
      endRatio: totalWeight + weight,
      weight,
    });
    totalWeight += weight;
  }

  if (totalWeight > 0) {
    for (const item of intervals) {
      item.startRatio /= totalWeight;
      item.endRatio /= totalWeight;
    }
  }

  return {
    globalIndex,
    paragraphIndex,
    text: sentenceText,
    tokens,
    wordCount: wordCounter,
    intervals,
    totalWeight,
  };
}

export function findWordIndexAtProgress(intervals: WordTimingInterval[], progress: number): number {
  if (intervals.length === 0) return -1;
  const clamped = Math.max(0, Math.min(0.9999, progress));
  for (let i = 0; i < intervals.length; i++) {
    if (clamped >= intervals[i].startRatio && clamped <= intervals[i].endRatio) {
      return intervals[i].wordIndex;
    }
  }
  return intervals[intervals.length - 1].wordIndex;
}

export function findWordIndexAtCharOffset(tokens: ParsedToken[], charIndex: number): number {
  let lastWordIdx = -1;
  for (const tok of tokens) {
    if (!tok.isWord) continue;
    if (charIndex >= tok.charStart && charIndex < tok.charEnd) {
      return tok.wordIndex;
    }
    if (tok.charStart <= charIndex) {
      lastWordIdx = tok.wordIndex;
    }
  }
  return lastWordIdx;
}
