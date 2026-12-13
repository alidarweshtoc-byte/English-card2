import {
  buildDualDialectInfo,
  getBuiltInDictionaryEntries,
  searchBuiltInDictionary,
  translateBilingualFree,
  type BilingualDictionaryEntry,
} from './freeLexicon.ts';

export interface SimpleWordInput {
  word: string;
  arabicMeaning?: string;
  partOfSpeech?: string;
}

export interface FallbackSentenceExercise {
  id: string;
  sentenceEn: string;
  sentenceAr: string;
  focusWord: string;
  tokens: string[];
}

export function buildFallbackSentenceExercises(
  words: SimpleWordInput[]
): FallbackSentenceExercise[] {
  const builtIn = getBuiltInDictionaryEntries();
  const byLower = new Map<string, BilingualDictionaryEntry>();
  for (const entry of builtIn) {
    byLower.set(entry.word.toLowerCase(), entry);
  }

  const exercises: FallbackSentenceExercise[] = [];
  const usedSentences = new Set<string>();

  for (const w of words) {
    const cleanWord = String(w.word || '').trim();
    if (!cleanWord) continue;
    const hit = byLower.get(cleanWord.toLowerCase());
    if (hit && hit.exampleEn && !usedSentences.has(hit.exampleEn.toLowerCase())) {
      const tokens = hit.exampleEn.trim().split(/\s+/).filter(Boolean);
      if (tokens.length >= 4 && tokens.length <= 12) {
        usedSentences.add(hit.exampleEn.toLowerCase());
        exercises.push({
          id: `fb-sent-${exercises.length + 1}`,
          sentenceEn: hit.exampleEn.trim(),
          sentenceAr: hit.exampleAr.trim(),
          focusWord: hit.word,
          tokens,
        });
      }
    }
    if (exercises.length >= 6) break;
  }

  // Synthesize natural practice sentences for any remaining user words
  for (const w of words) {
    if (exercises.length >= 6) break;
    const cleanWord = String(w.word || '').trim();
    const meaning = String(w.arabicMeaning || '').trim();
    if (!cleanWord || cleanWord.includes(' ')) continue;

    const alreadyHas = exercises.some(
      (ex) => ex.focusWord.toLowerCase() === cleanWord.toLowerCase()
    );
    if (alreadyHas) continue;

    const pos = String(w.partOfSpeech || '').toLowerCase();
    let sentenceEn = `I practice using ${cleanWord} every single day.`;
    let sentenceAr = meaning
      ? `أتدرّب على استخدام كلمة (${meaning}) كل يوم.`
      : `أتدرّب على استخدام "${cleanWord}" كل يوم.`;

    if (pos === 'verb') {
      sentenceEn = `We try to ${cleanWord.toLowerCase()} clearly during every meeting.`;
      sentenceAr = meaning
        ? `نحاول أن نطبّق (${meaning}) بوضوح في كل اجتماع.`
        : `نحاول استخدام الفعل "${cleanWord}" بوضوح في كل اجتماع.`;
    } else if (pos === 'adjective') {
      sentenceEn = `Her clear explanation was very ${cleanWord.toLowerCase()} today.`;
      sentenceAr = meaning
        ? `كان شرحها الواضح (${meaning}) جداً اليوم.`
        : `كان شرحها الواضح "${cleanWord}" جداً اليوم.`;
    }

    if (!usedSentences.has(sentenceEn.toLowerCase())) {
      usedSentences.add(sentenceEn.toLowerCase());
      exercises.push({
        id: `fb-sent-${exercises.length + 1}`,
        sentenceEn,
        sentenceAr,
        focusWord: cleanWord,
        tokens: sentenceEn.split(/\s+/).filter(Boolean),
      });
    }
  }

  // Top up from the built-in bilingual dictionary (shuffled slice) so we always return 6 clean items
  if (exercises.length < 6) {
    const pool = builtIn.filter((e) => {
      if (!e.exampleEn || usedSentences.has(e.exampleEn.toLowerCase())) return false;
      const len = e.exampleEn.trim().split(/\s+/).length;
      return len >= 5 && len <= 10;
    });
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    for (const entry of shuffled) {
      if (exercises.length >= 6) break;
      const en = entry.exampleEn.trim();
      usedSentences.add(en.toLowerCase());
      exercises.push({
        id: `fb-sent-${exercises.length + 1}`,
        sentenceEn: en,
        sentenceAr: entry.exampleAr.trim(),
        focusWord: entry.word,
        tokens: en.split(/\s+/).filter(Boolean),
      });
    }
  }

  return exercises.slice(0, 6);
}

const TOPIC_CURATED_WORDS: Record<string, string[]> = {
  travel: ['itinerary', 'passport', 'boarding', 'destination', 'luggage', 'accommodation', 'airport', 'ticket'],
  work: ['collaborate', 'deadline', 'agenda', 'conference', 'strategy', 'budget', 'negotiate', 'schedule'],
  food: ['coffee', 'breakfast', 'restaurant', 'delicious', 'recipe', 'healthy', 'water', 'dinner'],
  daily: ['morning', 'practice', 'confidence', 'improve', 'friend', 'family', 'helpful', 'important'],
};

const TOPIC_ARABIC_TITLES: Record<string, string> = {
  travel: 'تحدي السفر والمطارات السريع',
  work: 'تحدي العمل والاجتماعات اليومي',
  food: 'تحدي الطعام والمطاعم اليومي',
  daily: 'تحدي المحادثة اليومية السريع',
};

function makeBlankSentence(sentence: string, word: string): string {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}[a-z]*\\b`, 'i');
  if (re.test(sentence)) {
    return sentence.replace(re, '_____');
  }
  return `The speaker used the word _____ clearly in this context.`;
}

function buildDistractors(
  correct: string,
  pool: string[],
  limit = 3
): string[] {
  const seen = new Set<string>([correct.toLowerCase()]);
  const out: string[] = [];
  for (const cand of pool) {
    const clean = cand.trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}

export function buildFallbackDailyChallenge(params: {
  source?: 'user_words' | 'topic';
  topic?: 'travel' | 'work' | 'food' | 'daily';
  userWords?: SimpleWordInput[];
  level?: string;
  dateKey?: string;
}) {
  const todayStr = params.dateKey || new Date().toISOString().slice(0, 10);
  const topic = params.topic || 'daily';
  const builtIn = getBuiltInDictionaryEntries();
  const byLower = new Map<string, BilingualDictionaryEntry>();
  for (const entry of builtIn) {
    byLower.set(entry.word.toLowerCase(), entry);
  }

  const topicPreferredWords = (TOPIC_CURATED_WORDS[topic] || TOPIC_CURATED_WORDS.daily)
    .map((w) => byLower.get(w))
    .filter((e): e is BilingualDictionaryEntry => Boolean(e));

  const fallbackPool = [
    ...topicPreferredWords,
    ...builtIn.filter((e) => e.exampleEn && e.arabicMeaning).slice(0, 20),
  ];

  // Pick practice items based on user_words or topic
  const chosenForTasks: Array<{
    word: string;
    arabicMeaning: string;
    exampleEn: string;
    exampleAr: string;
  }> = [];

  if (params.source === 'user_words' && Array.isArray(params.userWords) && params.userWords.length >= 3) {
    for (const uw of params.userWords) {
      const w = String(uw.word || '').trim();
      const ar = String(uw.arabicMeaning || '').trim();
      if (!w || !ar) continue;
      const dictHit = byLower.get(w.toLowerCase());
      chosenForTasks.push({
        word: w,
        arabicMeaning: ar,
        exampleEn: dictHit?.exampleEn || `We often use "${w}" when speaking clearly in English.`,
        exampleAr: dictHit?.exampleAr || `نستخدم "${ar}" كثيراً عند التحدث بوضوح.`,
      });
      if (chosenForTasks.length >= 5) break;
    }
  }

  for (const entry of fallbackPool) {
    if (chosenForTasks.length >= 5) break;
    if (chosenForTasks.some((c) => c.word.toLowerCase() === entry.word.toLowerCase())) continue;
    chosenForTasks.push({
      word: entry.word,
      arabicMeaning: entry.arabicMeaning,
      exampleEn: entry.exampleEn,
      exampleAr: entry.exampleAr,
    });
  }

  const allArabicPool = [...chosenForTasks.map((c) => c.arabicMeaning), ...builtIn.slice(0, 20).map((b) => b.arabicMeaning)];
  const allEnglishPool = [...chosenForTasks.map((c) => c.word), ...builtIn.slice(0, 20).map((b) => b.word)];

  const tasks = [
    {
      id: 'fb-task-1',
      type: 'choice' as const,
      promptAr: 'اختر المعنى العربي الصحيح للكلمة التالية:',
      promptEn: chosenForTasks[0].word,
      options: [
        chosenForTasks[0].arabicMeaning,
        ...buildDistractors(chosenForTasks[0].arabicMeaning, allArabicPool, 3),
      ].sort(() => Math.random() - 0.5),
      correctAnswer: chosenForTasks[0].arabicMeaning,
      tipAr: `مثال عملي: ${chosenForTasks[0].exampleEn}`,
    },
    {
      id: 'fb-task-2',
      type: 'choice' as const,
      promptAr: `ما الكلمة الإنجليزية التي تعني: «${chosenForTasks[1].arabicMeaning}»؟`,
      promptEn: chosenForTasks[1].arabicMeaning,
      options: [
        chosenForTasks[1].word,
        ...buildDistractors(chosenForTasks[1].word, allEnglishPool, 3),
      ].sort(() => Math.random() - 0.5),
      correctAnswer: chosenForTasks[1].word,
      tipAr: `المعنى في جملة: ${chosenForTasks[1].exampleAr}`,
    },
    {
      id: 'fb-task-3',
      type: 'fill_blank' as const,
      promptAr: `أكمل الفراغ بالكلمة المناسبة (المعنى: ${chosenForTasks[2].arabicMeaning}):`,
      promptEn: makeBlankSentence(chosenForTasks[2].exampleEn, chosenForTasks[2].word),
      options: [
        chosenForTasks[2].word,
        ...buildDistractors(chosenForTasks[2].word, allEnglishPool, 3),
      ].sort(() => Math.random() - 0.5),
      correctAnswer: chosenForTasks[2].word,
      tipAr: chosenForTasks[2].exampleAr,
    },
    {
      id: 'fb-task-4',
      type: 'fill_blank' as const,
      promptAr: `اختر الكلمة الصحيحة لإكمال الجملة (${chosenForTasks[3].arabicMeaning}):`,
      promptEn: makeBlankSentence(chosenForTasks[3].exampleEn, chosenForTasks[3].word),
      options: [
        chosenForTasks[3].word,
        ...buildDistractors(chosenForTasks[3].word, allEnglishPool, 3),
      ].sort(() => Math.random() - 0.5),
      correctAnswer: chosenForTasks[3].word,
      tipAr: chosenForTasks[3].exampleAr,
    },
    {
      id: 'fb-task-5',
      type: 'speak' as const,
      promptAr: 'انطق هذه الجملة الإنجليزية بصوت مسموع ثم اضغط تأكيد:',
      promptEn: chosenForTasks[4].exampleEn,
      correctAnswer: chosenForTasks[4].exampleEn,
      tipAr: `الترجمة: ${chosenForTasks[4].exampleAr}`,
    },
  ];

  const newWordCandidates = fallbackPool
    .filter((entry) => !(params.userWords || []).some((u) => u.word.toLowerCase() === entry.word.toLowerCase()))
    .slice(0, 3);

  const newWords = (newWordCandidates.length > 0 ? newWordCandidates : fallbackPool.slice(0, 3)).map((entry) => ({
    word: entry.word,
    arabicMeaning: entry.arabicMeaning,
    partOfSpeech: entry.partOfSpeech,
    phonetic: entry.phonetic,
    phoneticUs: entry.phoneticUs,
    phoneticUk: entry.phoneticUk,
    spellingUk: entry.spellingUk,
    exampleEn: entry.exampleEn,
    exampleAr: entry.exampleAr,
    level: entry.level,
  }));

  return {
    dateKey: todayStr,
    titleAr:
      params.source === 'user_words'
        ? 'تحدي المراجعة الذكي من مفرداتك'
        : TOPIC_ARABIC_TITLES[topic] || 'تحدي اليوم السريع',
    themeLabelAr:
      params.source === 'user_words'
        ? 'مفرداتك المحفوظة'
        : TOPIC_ARABIC_TITLES[topic] || 'مفردات يومية',
    tasks,
    newWords,
  };
}

export async function evaluateUserSentenceLocally(params: {
  targetWords: Array<{ word: string; arabicMeaning?: string; partOfSpeech?: string }>;
  userSentence: string;
}) {
  const raw = params.userSentence.trim();
  const lower = raw.toLowerCase();

  const usedWords: string[] = [];
  const missingWords: string[] = [];

  for (const tw of params.targetWords) {
    const clean = tw.word.trim();
    const tokenLower = clean.toLowerCase();
    const firstWord = tokenLower.split(/\s+/)[0] || tokenLower;
    const stem = firstWord.length > 4 ? firstWord.slice(0, -1) : firstWord;

    const hitExact = new RegExp(`\\b${tokenLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(lower);
    const hitStem = stem.length >= 3 && lower.includes(stem);
    if (hitExact || hitStem) {
      usedWords.push(clean);
    } else {
      missingWords.push(clean);
    }
  }

  const wordTokens = raw.split(/\s+/).filter(Boolean);
  const issues: string[] = [];

  if (!/^[A-Z]/.test(raw)) {
    issues.push('ابدأ الجملة بحرف كبير (Capital letter).');
  }
  if (!/[.!?]$/.test(raw)) {
    issues.push('أنهِ الجملة بنقطة (.) أو علامة استفهام/تعجب مناسبة.');
  }
  if (wordTokens.length < 4) {
    issues.push('حاول توسيع الجملة لتكون فكرة واضحة ومكتملة المعنى.');
  }
  if (/\b(i)\b/.test(raw) && !/\bI\b/.test(raw)) {
    issues.push('الضمير "I" يُكتب دائماً بحرف كبير في اللغة الإنجليزية.');
  }
  if (/\ba\s+[aeiou]/i.test(raw)) {
    issues.push('استخدم "an" قبل الكلمات التي تبدأ بصوت علة بدلاً من "a".');
  }
  if (missingWords.length > 0) {
    issues.push(`تأكد من تضمين الكلمات المتبقية في جملتك: ${missingWords.join('، ')}.`);
  }

  const ratioUsed = usedWords.length / Math.max(1, params.targetWords.length);
  let score = Math.round(35 + ratioUsed * 55 - issues.length * 6);
  score = Math.max(25, Math.min(96, score));
  const isValid = missingWords.length === 0 && wordTokens.length >= 4 && score >= 65;

  const naturalAmericanSentence = buildNaturalAmericanComposite(
    raw,
    params.targetWords.map((w) => w.word),
    missingWords.length === 0
  );

  let naturalAmericanAr = '';
  try {
    const tr = await translateBilingualFree({
      text: naturalAmericanSentence,
      direction: 'en-ar',
    });
    if (!tr.isNotFound) {
      naturalAmericanAr = tr.translatedText;
    }
  } catch {
    naturalAmericanAr = '';
  }

  const grammarIssuesAr =
    issues.length === 0
      ? 'جملة ممتازة! استخدمتَ الكلمات المستهدفة بوضوح وتنظيم سليم. يمكنك الاستماع للصياغة الأمريكية المقترحة أدناه لمزيد من الطلاقة.'
      : `أحسنت المحاولة! ${issues.join(' ')}`;

  return {
    isValid,
    score,
    usedWords,
    missingWords,
    grammarIssuesAr,
    naturalAmericanSentence,
    naturalAmericanAr:
      naturalAmericanAr || 'صياغة طبيعية باللهجة الأمريكية تجمع كلماتك المختارة في سياق يومي واضح.',
    tipAr:
      'في الإنجليزية الأمريكية اليومية نفضّل الجمل المباشرة والواضحة التي تربط الفعل بالهدف مباشرة.',
  };
}

function buildNaturalAmericanComposite(
  userRaw: string,
  words: string[],
  userUsedAll: boolean
): string {
  const cleanUser = userRaw.replace(/\bi\b/g, 'I').trim();
  const capitalized = cleanUser.charAt(0).toUpperCase() + cleanUser.slice(1);
  const punctuated = /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;

  if (userUsedAll && cleanUser.split(/\s+/).length >= 5) {
    return punctuated;
  }

  if (words.length === 1) {
    return `We often discuss ${words[0].toLowerCase()} in our everyday conversations.`;
  }
  if (words.length === 2) {
    return `During today's conversation, we focused on ${words[0].toLowerCase()} and ${words[1].toLowerCase()} clearly.`;
  }
  return `To communicate effectively, try connecting ${words[0].toLowerCase()}, ${words[1].toLowerCase()}, and ${words[2].toLowerCase()} in one clear idea.`;
}

export async function buildFallbackTutorReply(params: {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  chatMode: 'conversation' | 'grammar' | 'vocab';
  userWords?: SimpleWordInput[];
  userWeakWords?: SimpleWordInput[];
  dialect?: 'us' | 'uk';
  scenario?: string;
}): Promise<string> {
  const lastUserMsg =
    [...params.messages].reverse().find((m) => m.role === 'user')?.text.trim() || '';
  const hasArabic = /[\u0600-\u06FF]/.test(lastUserMsg);

  const sampleWord =
    params.userWeakWords?.[0] ||
    params.userWords?.[Math.floor(Math.random() * Math.max(1, params.userWords?.length || 1))] ||
    { word: 'confidence', arabicMeaning: 'ثقة' };

  // Quick grammar helper answers when asking common Arabic questions
  if (params.chatMode === 'grammar' || hasArabic) {
    const lowerMsg = lastUserMsg.toLowerCase();
    if (lowerMsg.includes('make') && lowerMsg.includes('do')) {
      return `نستخدم do غالباً مع المهام والأنشطة الروتينية (do homework, do a job)، بينما نستخدم make عند صنع أو إنتاج شيء جديد أو قرار (make coffee, make a decision).
Example: I always do my best when I make a new plan.
جرب الآن كتابة جملة قصيرة باستخدام make أو do لأراجعها معك!`;
    }
    if (lowerMsg.includes('present perfect')) {
      return `زمن المضارع التام (Present Perfect: have/has + التصريف الثالث) يربط حدثاً بدأ في الماضي أو انتهى للتو بتأثيره في الحاضر.
Example: I have already practiced ten English words today.
اكتب جملة واحدة عن شيء أنجزته اليوم باستخدام I have...`;
    }
    if (lowerMsg.includes('in') && lowerMsg.includes('on') && lowerMsg.includes('at')) {
      return `باختصار: at للساعات والأماكن المحددة (at 7 PM, at home)، وon للأيام والأسطح (on Monday, on the table)، وin للشهور والسنوات والأماكن المغلقة (in May, in the room).
Example: We meet on Monday at 9 AM in the office.
جرّب كتابة جملة قصيرة عن موعد يومي لك!`;
    }

    // Try translating user input cleanly via freeLexicon
    try {
      const tr = await translateBilingualFree({
        text: lastUserMsg,
        direction: hasArabic ? 'ar-en' : 'en-ar',
      });
      if (!tr.isNotFound && tr.translatedText) {
        if (hasArabic) {
          return `You can express that smoothly in English like this:
"${tr.translatedText}"
Can you try reading this sentence aloud or replying with another idea in English?`;
        }
        return `Great effort! What you wrote means: "${tr.translatedText}".
Now let us keep practicing: how would you use "${sampleWord.word}" (${sampleWord.arabicMeaning || ''}) in your next reply?`;
      }
    } catch {
      // fall through to structured bilingual prompt
    }
  }

  // English conversation reply tailored to scenario & vocab
  const dictMatches = searchBuiltInDictionary({ query: lastUserMsg.split(/\s+/)[0] || '' }).slice(0, 1);
  const wordHint = dictMatches[0]
    ? `By the way, "${dictMatches[0].word}" means (${dictMatches[0].arabicMeaning}).`
    : `Let's practice your word "${sampleWord.word}" (${sampleWord.arabicMeaning || 'كلمة مهمة'}).`;

  const scenarioOpening: Record<string, string> = {
    travel: 'Traveling opens so many chances to speak! Tell me where you would love to fly next and why.',
    work: 'Clear communication at work makes a big difference. What task are you focusing on this week?',
    restaurant: 'Ordering politely sounds very natural: "Could I have a cup of coffee, please?" What would you like to order today?',
    daily: 'Every day gives us small moments to practice English naturally. What was the highlight of your morning?',
  };

  const followUp =
    scenarioOpening[params.scenario || ''] ||
    `That sounds interesting! ${wordHint} Can you reply with one short English sentence about your day?`;

  return `${followUp}\n💡 الترجمة: لنتابع تدريب المحادثة — أجبني بجملة إنجليزية قصيرة وسنكمل التدريب معاً.`;
}

export async function translateParagraphsFallback(paragraphs: string[]): Promise<{
  titleAr: string;
  translations: string[];
}> {
  const translations = await Promise.all(
    paragraphs.map(async (p) => {
      const clean = p.trim().slice(0, 800);
      if (!clean) return '';
      try {
        const res = await translateBilingualFree({ text: clean, direction: 'en-ar' });
        return res.isNotFound ? clean : res.translatedText;
      } catch {
        return clean;
      }
    })
  );
  return {
    titleAr: 'ترجمة النص للتعلم والاستماع',
    translations,
  };
}

export async function buildFallbackPodcastFromWords(params: {
  selectedWords: Array<{ word: string; arabicMeaning?: string }>;
  extraWords?: Array<{ word: string; arabicMeaning?: string }>;
  level?: 'beginner' | 'intermediate' | 'advanced';
  length?: 'medium' | 'long';
  topic?: string;
}) {
  const words = [...params.selectedWords, ...(params.extraWords || [])]
    .map((w) => w.word.trim())
    .filter(Boolean);
  const primary = words.slice(0, 8);
  const w = (idx: number, def: string) => primary[idx] || def;

  const baseParagraphsEn = [
    `Welcome to today's focused English listening session${params.topic ? ` on ${params.topic}` : ''}. When learners pay close attention to words like ${w(0, 'practice')} and ${w(1, 'focus')}, everyday reading becomes much smoother and more enjoyable.`,
    `In real conversations, hearing ${w(2, 'clear')} phrasing helps your ear recognize rhythm and meaning naturally. Notice how using ${w(3, 'useful')} expressions builds lasting confidence step by step.`,
    `Even five minutes of calm listening with ${w(4, 'steady')} repetition strengthens both memory and pronunciation. Whenever you spot ${w(5, 'important')} ideas, pause and repeat the sentence aloud.`,
  ];

  if (params.length === 'long') {
    baseParagraphsEn.push(
      `As you continue reading, connect ${w(6, 'knowledge')} to situations from your own daily life or career. This active habit turns passive vocabulary into natural spoken fluency.`,
      `Keep reviewing these highlighted words over the next few days, and you will soon notice how effortlessly they come to mind when you speak.`
    );
  }

  const translated = await translateParagraphsFallback(baseParagraphsEn);
  const paragraphs = baseParagraphsEn.map((en, idx) => ({
    en,
    ar: translated.translations[idx] || 'فقرة تدريبية تضم مفرداتك المختارة للممارسة والاستماع.',
  }));

  const fullLower = baseParagraphsEn.join(' ').toLowerCase();
  const usedPriorityWords = params.selectedWords
    .map((item) => item.word)
    .filter((word) => fullLower.includes(word.toLowerCase()));

  return {
    id: `pod-local-${Date.now()}`,
    titleEn: params.topic ? `Listening Practice: ${params.topic}` : 'Your Personal Vocabulary Podcast',
    titleAr: params.topic ? `بودكاست تدريبي: ${params.topic}` : 'بودكاست تدريبي بمفرداتك المختارة',
    summaryAr: 'حلقة تدريبية مركّبة فورياً من مفرداتك المختارة مع الترجمة العربية للاستمرار دون توقف.',
    level: params.level || 'intermediate',
    priorityWords: params.selectedWords.map((item) => item.word),
    usedPriorityWords,
    paragraphs,
    createdAt: Date.now(),
  };
}

export function buildFallbackStory(params: {
  topic?: string;
  genre?: string;
  level?: 'beginner' | 'intermediate' | 'advanced';
}) {
  const topicText = (params.topic || '').trim();
  const level = params.level || 'intermediate';
  const isSciFi = /فضاء|تكنولوجيا|مستقبل|future|space|tech/i.test(
    `${topicText} ${params.genre || ''}`
  );

  const storyEn = isSciFi
    ? [
        'At midnight, Layla noticed an unexpected signal blinking on the quiet observatory screen. None of the senior engineers had scheduled a transmission at that hour.',
        'Curious and calm, she traced the coordinates to a forgotten weather satellite drifting above the Mediterranean Sea. Its battery was nearly empty, yet it kept repeating a three-word pattern.',
        'Instead of shutting the channel down, Layla decoded the pulse and discovered a clear rescue request from a small research boat that had lost power in heavy fog.',
        'Within twenty minutes, the coast guard reached the crew safely, proving that paying attention to quiet details can save lives when systems seem silent.',
      ]
    : [
        `On a rainy Tuesday evening, Tariq found an unlabeled leather notebook resting beside an old cafe window${topicText ? ` while thinking about ${topicText}` : ''}. Only the first three pages were written in neat blue ink.`,
        'Each note described a different landmark in the city along with a brief riddle about patience and observation. At the bottom of the final page was tomorrow morning’s exact time.',
        'Driven by curiosity, Tariq followed the final clue to the historic central library just as the doors opened. Waiting near the reading hall was the neighborhood’s retired teacher smiling warmly.',
        'The teacher explained that he left the notebook each year to encourage attentive readers to slow down, notice clues around them, and start genuine conversations.',
      ];

  const storyAr = isSciFi
    ? [
        'في منتصف الليل، لاحظت ليلى إشارة غير متوقعة تومض على شاشة المرصد الهادئة. لم يكن أي من المهندسين قد جدوَل إرسالاً في تلك الساعة.',
        'بفضول وهدوء، تتبعت الإحداثيات إلى قمر صناعي قديم للطقس ينجرف فوق البحر المتوسط. كانت بطاريته شبه فارغة، لكنه استمر في تكرار نمط من ثلاث كلمات.',
        'بدلاً من إغلاق القناة، فكّت ليلى شفرة النبضة واكتشفت نداء استغاثة واضحاً من قارب أبحاث صغير فقد طاقته وسط ضباب كثيف.',
        'خلال عشرين دقيقة، وصل خفر السواحل إلى الطاقم بأمان، مما أثبت أن الانتباه للتفاصيل الهادئة قد ينقذ الأرواح عندما تبدو الأنظمة صامتة.',
      ]
    : [
        'في مساء ثلاثاء ممطر، وجد طارق دفتراً جلدياً دون عنوان يستقر بجانب نافذة مقهى قديم. لم تكن سوى الصفحات الثلاث الأولى مكتوبة بحبر أزرق أنيق.',
        'وصفت كل ملاحظة معلماً مختلفاً في المدينة مع لغز قصير عن الصبر وقوة الملاحظة، وفي أسفل الصفحة الأخيرة كان هناك موعد دقيق لصباح الغد.',
        'بدافع الفضول، تتبع طارق الدليل الأخير إلى المكتبة المركزية التاريخية فور فتح الأبواب، وهناك وجد معلم الحي المتقاعد ينتظر قرب قاعة القراءة بابتسامة دافئة.',
        'أوضح المعلم أنه يترك الدفتر كل عام ليشجع القراء المنتبهين على التمهّل، وملاحظة التفاصيل من حولهم، وبدء حوارات حقيقية.',
      ];

  const vocabSeed = isSciFi
    ? [
        { word: 'observatory', ar: 'مرصد', pos: 'noun', ipa: '/əbˈzɜːr.və.tɔːr.i/', exEn: storyEn[0], exAr: storyAr[0] },
        { word: 'transmission', ar: 'إرسال / بث', pos: 'noun', ipa: '/trænzˈmɪʃ.ən/', exEn: storyEn[0], exAr: storyAr[0] },
        { word: 'coordinates', ar: 'إحداثيات', pos: 'noun', ipa: '/koʊˈɔːr.dən.əts/', exEn: storyEn[1], exAr: storyAr[1] },
        { word: 'pattern', ar: 'نمط / تسلسل', pos: 'noun', ipa: '/ˈpæt̬.ərn/', exEn: storyEn[1], exAr: storyAr[1] },
      ]
    : [
        { word: 'unlabeled', ar: 'بدون عنوان / غير موسوم', pos: 'adjective', ipa: '/ʌnˈleɪ.bəld/', exEn: storyEn[0], exAr: storyAr[0] },
        { word: 'observation', ar: 'ملاحظة', pos: 'noun', ipa: '/ˌɑːb.zərˈveɪ.ʃən/', exEn: storyEn[1], exAr: storyAr[1] },
        { word: 'curiosity', ar: 'فضول معرفي', pos: 'noun', ipa: '/ˌkjʊr.iˈɑː.sə.t̬i/', exEn: storyEn[2], exAr: storyAr[2] },
        { word: 'attentive', ar: 'منتبه / يقظ', pos: 'adjective', ipa: '/əˈten.tɪv/', exEn: storyEn[3], exAr: storyAr[3] },
      ];

  const vocabulary = vocabSeed.map((v) => {
    const dual = buildDualDialectInfo(v.word, v.ipa);
    return {
      word: v.word,
      arabicMeaning: v.ar,
      partOfSpeech: v.pos as 'noun' | 'adjective',
      phonetic: dual.phoneticUs,
      phoneticUs: dual.phoneticUs,
      phoneticUk: dual.phoneticUk,
      exampleEn: v.exEn,
      exampleAr: v.exAr,
      level,
    };
  });

  const quiz = isSciFi
    ? [
        {
          id: `fb-story-q1-${Date.now()}`,
          questionEn: 'What led Layla to discover the research boat in trouble?',
          questionAr: 'ما الذي قاد ليلى لاكتشاف القارب البحثي المتعطل؟',
          options: [
            { id: 'a', textEn: 'She decoded a repeating signal from an old satellite', textAr: 'فكّت شفرة إشارة متكررة من قمر صناعي قديم' },
            { id: 'b', textEn: 'She received an email from the harbor captain', textAr: 'استلمت بريداً إلكترونياً من قبطان الميناء' },
            { id: 'c', textEn: 'She saw lighthouse lights through binoculars', textAr: 'رأت أضواء المنارة بالمنظار' },
            { id: 'd', textEn: 'Another engineer called her on the phone', textAr: 'اتصل بها مهندس آخر هاتفياً' },
          ],
          correctOptionId: 'a',
          explanationAr: 'الفقرتان الثانية والثالثة توضحان أن ليلى تتبعت إشارة القمر الصناعي وفكت شفرتها لتجد نداء الاستغاثة.',
          evidenceEn: storyEn[2],
          evidenceAr: storyAr[2],
        },
        {
          id: `fb-story-q2-${Date.now()}`,
          questionEn: 'What does the word "pattern" mean in the story?',
          questionAr: 'ماذا تعني كلمة "pattern" في القصة؟',
          options: [
            { id: 'a', textEn: 'A repeated sequence', textAr: 'نمط أو تسلسل متكرر' },
            { id: 'b', textEn: 'A heavy anchor', textAr: 'مرساة ثقيلة' },
            { id: 'c', textEn: 'A broken window', textAr: 'نافذة مكسورة' },
            { id: 'd', textEn: 'A stormy cloud', textAr: 'سحابة عاصفة' },
          ],
          correctOptionId: 'a',
          explanationAr: 'تشير كلمة pattern إلى النمط المتكرر المكوّن من ثلاث كلمات في الإشارة.',
          evidenceEn: storyEn[1],
          evidenceAr: storyAr[1],
        },
      ]
    : [
        {
          id: `fb-story-q1-${Date.now()}`,
          questionEn: 'Where did the final clue lead Tariq?',
          questionAr: 'إلى أين قاد الدليل الأخير طارق؟',
          options: [
            { id: 'a', textEn: 'To the historic central library', textAr: 'إلى المكتبة المركزية التاريخية' },
            { id: 'b', textEn: 'To a train station', textAr: 'إلى محطة القطارات' },
            { id: 'c', textEn: 'Back to his home', textAr: 'عودةً إلى منزله' },
            { id: 'd', textEn: 'To an airport terminal', textAr: 'إلى صالة المطار' },
          ],
          correctOptionId: 'a',
          explanationAr: 'في الفقرة الثالثة يتبع طارق الدليل الأخير ويصل إلى المكتبة المركزية التاريخية.',
          evidenceEn: storyEn[2],
          evidenceAr: storyAr[2],
        },
        {
          id: `fb-story-q2-${Date.now()}`,
          questionEn: 'Why did the retired teacher leave the notebook?',
          questionAr: 'لماذا كان المعلم المتقاعد يترك الدفتر في المقهى؟',
          options: [
            { id: 'a', textEn: 'To encourage attentive reading and real conversations', textAr: 'لتشجيع القراءة المنتبهة وبدء حوارات حقيقية' },
            { id: 'b', textEn: 'Because he forgot it while rushing', textAr: 'لأنه نسيه بسبب استعجاله' },
            { id: 'c', textEn: 'To sell old books in the cafe', textAr: 'لبيع كتب قديمة في المقهى' },
            { id: 'd', textEn: 'To test library staff', textAr: 'لاختبار موظفي المكتبة' },
          ],
          correctOptionId: 'a',
          explanationAr: 'الفقرة الرابعة تذكر بوضوح هدف المعلم في تشجيع القراء المنتبهين على التمهّل والتواصل.',
          evidenceEn: storyEn[3],
          evidenceAr: storyAr[3],
        },
      ];

  return {
    id: `story-local-${Date.now()}`,
    titleEn: isSciFi ? 'The Midnight Signal' : 'The Notebook by the Window',
    titleAr: isSciFi ? 'إشارة منتصف الليل' : 'الدفتر بجانب النافذة',
    genreAr: params.genre || (isSciFi ? 'غموض وتقنية' : 'غموض وتشويق'),
    level,
    readTimeMin: 3,
    summaryAr: 'قصة إنجليزية مشوقة متكاملة مع الترجمة والمفردات واختبار الفهم.',
    paragraphs: storyEn.map((en, idx) => ({ en, ar: storyAr[idx] })),
    vocabulary,
    quiz,
    isCustomGenerated: true,
  };
}
