export interface DictationDiffSegment {
  kind: 'correct' | 'missing' | 'wrong' | 'extra';
  expectedChar: string;
  typedChar: string;
}

export interface DictationEvaluationResult {
  isCorrect: boolean;
  accuracyPercent: number;
  expectedNormalized: string;
  typedNormalized: string;
  segments: DictationDiffSegment[];
  missingCount: number;
  wrongCount: number;
  extraCount: number;
}

function normalizeDictationText(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^[.,!?;:"'()\[\]]+|[.,!?;:"'()\[\]]+$/g, '')
    .trim();
}

/**
 * Computes character-level Levenshtein alignment between expected English text and user dictation input.
 * Produces clear highlights for correct, missing, mistyped (wrong), and extra characters.
 */
export function evaluateDictationSpelling(
  expectedRaw: string,
  typedRaw: string
): DictationEvaluationResult {
  const expectedNormalized = normalizeDictationText(expectedRaw);
  const typedNormalized = normalizeDictationText(typedRaw);

  const expectedChars = Array.from(expectedNormalized);
  const typedChars = Array.from(typedNormalized);

  const m = expectedChars.length;
  const n = typedChars.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const same = expectedChars[i - 1].toLowerCase() === typedChars[j - 1].toLowerCase();
      const cost = same ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1, // deletion from expected (missing letter)
        dp[i][j - 1] + 1, // insertion by user (extra letter)
        dp[i - 1][j - 1] + cost // match or substitution
      );
    }
  }

  const segments: DictationDiffSegment[] = [];
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const same = expectedChars[i - 1].toLowerCase() === typedChars[j - 1].toLowerCase();
      const cost = same ? 0 : 1;
      if (dp[i][j] === dp[i - 1][j - 1] + cost) {
        segments.push({
          kind: same ? 'correct' : 'wrong',
          expectedChar: expectedChars[i - 1],
          typedChar: typedChars[j - 1],
        });
        i -= 1;
        j -= 1;
        continue;
      }
    }

    if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      segments.push({
        kind: 'missing',
        expectedChar: expectedChars[i - 1],
        typedChar: '',
      });
      i -= 1;
    } else if (j > 0) {
      segments.push({
        kind: 'extra',
        expectedChar: '',
        typedChar: typedChars[j - 1],
      });
      j -= 1;
    }
  }

  segments.reverse();

  let missingCount = 0;
  let wrongCount = 0;
  let extraCount = 0;
  let correctCount = 0;

  for (const seg of segments) {
    if (seg.kind === 'correct') correctCount += 1;
    else if (seg.kind === 'missing') missingCount += 1;
    else if (seg.kind === 'wrong') wrongCount += 1;
    else if (seg.kind === 'extra') extraCount += 1;
  }

  const isCorrect =
    expectedNormalized.length > 0 &&
    missingCount === 0 &&
    wrongCount === 0 &&
    extraCount === 0;

  const denom = Math.max(m, n, 1);
  const accuracyPercent = Math.max(
    0,
    Math.min(100, Math.round(((denom - dp[m][n]) / denom) * 100))
  );

  return {
    isCorrect,
    accuracyPercent,
    expectedNormalized,
    typedNormalized,
    segments,
    missingCount,
    wrongCount,
    extraCount,
  };
}

export interface SentenceWordDiffSegment {
  kind: 'correct' | 'missing' | 'wrong' | 'extra';
  expectedWord: string;
  typedWord: string;
  charDiff?: DictationDiffSegment[];
}

export interface SentenceDictationResult {
  isCorrect: boolean;
  accuracyPercent: number;
  expectedSentence: string;
  typedSentence: string;
  wordSegments: SentenceWordDiffSegment[];
  correctWordsCount: number;
  totalExpectedWords: number;
  missingWordsCount: number;
  wrongWordsCount: number;
  extraWordsCount: number;
}

function tokenizeSentenceWords(raw: string): string[] {
  return raw
    .trim()
    .replace(/[.,!?;:"“”()\[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/**
 * Evaluates full-sentence dictation word-by-word using Levenshtein alignment,
 * plus character-level diff for any misspelled word.
 */
export function evaluateSentenceWordDictation(
  expectedRaw: string,
  typedRaw: string
): SentenceDictationResult {
  const expectedWords = tokenizeSentenceWords(expectedRaw);
  const typedWords = tokenizeSentenceWords(typedRaw);

  const m = expectedWords.length;
  const n = typedWords.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const same = expectedWords[i - 1].toLowerCase() === typedWords[j - 1].toLowerCase();
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (same ? 0 : 1)
      );
    }
  }

  const wordSegments: SentenceWordDiffSegment[] = [];
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const same = expectedWords[i - 1].toLowerCase() === typedWords[j - 1].toLowerCase();
      const cost = same ? 0 : 1;
      if (dp[i][j] === dp[i - 1][j - 1] + cost) {
        wordSegments.push({
          kind: same ? 'correct' : 'wrong',
          expectedWord: expectedWords[i - 1],
          typedWord: typedWords[j - 1],
          ...(same
            ? {}
            : { charDiff: evaluateDictationSpelling(expectedWords[i - 1], typedWords[j - 1]).segments }),
        });
        i -= 1;
        j -= 1;
        continue;
      }
    }

    if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      wordSegments.push({
        kind: 'missing',
        expectedWord: expectedWords[i - 1],
        typedWord: '',
      });
      i -= 1;
    } else if (j > 0) {
      wordSegments.push({
        kind: 'extra',
        expectedWord: '',
        typedWord: typedWords[j - 1],
      });
      j -= 1;
    }
  }

  wordSegments.reverse();

  let correctWordsCount = 0;
  let missingWordsCount = 0;
  let wrongWordsCount = 0;
  let extraWordsCount = 0;

  for (const seg of wordSegments) {
    if (seg.kind === 'correct') correctWordsCount += 1;
    else if (seg.kind === 'missing') missingWordsCount += 1;
    else if (seg.kind === 'wrong') wrongWordsCount += 1;
    else if (seg.kind === 'extra') extraWordsCount += 1;
  }

  const isCorrect =
    m > 0 && missingWordsCount === 0 && wrongWordsCount === 0 && extraWordsCount === 0;
  const denom = Math.max(m, n, 1);
  const accuracyPercent = Math.max(0, Math.min(100, Math.round(((denom - dp[m][n]) / denom) * 100)));

  return {
    isCorrect,
    accuracyPercent,
    expectedSentence: expectedRaw.trim(),
    typedSentence: typedRaw.trim(),
    wordSegments,
    correctWordsCount,
    totalExpectedWords: m,
    missingWordsCount,
    wrongWordsCount,
    extraWordsCount,
  };
}

