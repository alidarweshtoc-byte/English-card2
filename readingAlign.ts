import type {
  ReadingAlignedToken,
  ReadingWordCorrection,
} from '../types/vocab.ts';

interface ParsedTargetToken {
  displayWord: string;
  normalized: string;
  punctuationAfter: string;
}

function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9']/g, '')
    .replace(/^'+|'+$/g, '');
}

function splitTargetTokens(text: string): ParsedTargetToken[] {
  const rawParts = text.trim().split(/\s+/).filter(Boolean);
  const result: ParsedTargetToken[] = [];

  for (const part of rawParts) {
    const match = part.match(/^([^A-Za-z0-9']*)([A-Za-z0-9'’`-]+?)([^A-Za-z0-9']*)$/);
    if (match) {
      const leading = match[1] || '';
      const core = match[2] || part;
      const trailing = match[3] || '';
      const norm = normalizeToken(core);
      if (norm) {
        result.push({
          displayWord: `${leading}${core}`,
          normalized: norm,
          punctuationAfter: trailing,
        });
        continue;
      }
    }

    const fallbackNorm = normalizeToken(part);
    if (fallbackNorm) {
      result.push({
        displayWord: part,
        normalized: fallbackNorm,
        punctuationAfter: '',
      });
    }
  }

  return result;
}

function splitSpokenTokens(transcript: string): Array<{ display: string; normalized: string }> {
  return transcript
    .trim()
    .split(/\s+/)
    .map((part) => ({
      display: part.replace(/^[.,!?;:"“”()\[\]]+|[.,!?;:"“”()\[\]]+$/g, ''),
      normalized: normalizeToken(part),
    }))
    .filter((item) => item.normalized.length > 0);
}

/**
 * Aligns expected reading passage words against the spoken transcript using Levenshtein DP.
 * Identifies correctly pronounced words, mispronounced words ('wrong'), and skipped words ('missing').
 */
export function alignSpokenReading(
  targetText: string,
  transcript: string
): {
  alignedTokens: ReadingAlignedToken[];
  corrections: ReadingWordCorrection[];
  extraSpokenWords: string[];
  score: number;
  matched: boolean;
} {
  const expected = splitTargetTokens(targetText);
  const spoken = splitSpokenTokens(transcript);

  const m = expected.length;
  const n = spoken.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const same = expected[i - 1].normalized === spoken[j - 1].normalized;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (same ? 0 : 1)
      );
    }
  }

  const alignedTokens: ReadingAlignedToken[] = [];
  const extraSpokenWords: string[] = [];

  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const same = expected[i - 1].normalized === spoken[j - 1].normalized;
      const cost = same ? 0 : 1;
      if (dp[i][j] === dp[i - 1][j - 1] + cost) {
        alignedTokens.push({
          kind: same ? 'correct' : 'wrong',
          expectedWord: expected[i - 1].displayWord,
          spokenWord: spoken[j - 1].display || spoken[j - 1].normalized,
          punctuationAfter: expected[i - 1].punctuationAfter,
        });
        i -= 1;
        j -= 1;
        continue;
      }
    }

    if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      alignedTokens.push({
        kind: 'missing',
        expectedWord: expected[i - 1].displayWord,
        spokenWord: '',
        punctuationAfter: expected[i - 1].punctuationAfter,
      });
      i -= 1;
    } else if (j > 0) {
      extraSpokenWords.push(spoken[j - 1].display || spoken[j - 1].normalized);
      j -= 1;
    }
  }

  alignedTokens.reverse();
  extraSpokenWords.reverse();

  let correctCount = 0;
  const corrections: ReadingWordCorrection[] = [];

  for (const tok of alignedTokens) {
    if (tok.kind === 'correct') {
      correctCount += 1;
    } else {
      corrections.push({
        expectedWord: tok.expectedWord,
        spokenAs: tok.spokenWord,
        kind: tok.kind,
        correctionTipAr:
          tok.kind === 'missing'
            ? `لم تُنطق كلمة "${tok.expectedWord}" بوضوح — استمع إليها وأعد قراءتها بوضوح.`
            : `نطقتها "${tok.spokenWord}" بدلاً من "${tok.expectedWord}" — اضغط للاستماع إلى النطق الصحيح.`,
      });
    }
  }

  const total = Math.max(m, 1);
  const rawPenalty = extraSpokenWords.length * 0.5;
  const score = Math.max(
    0,
    Math.min(100, Math.round(((correctCount - rawPenalty) / total) * 100))
  );
  const matched = m > 0 && corrections.length === 0;

  return {
    alignedTokens,
    corrections,
    extraSpokenWords,
    score,
    matched,
  };
}
