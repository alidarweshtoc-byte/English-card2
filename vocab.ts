export type PartOfSpeech = 'noun' | 'verb' | 'adjective' | 'adverb' | 'phrase' | 'other';
export type DifficultyLevel = 'beginner' | 'intermediate' | 'advanced';
export type MasteryStatus = 'learning' | 'mastered';
export type VoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
export type InputMode = 'text' | 'image' | 'file';
export type AppTab =
  | 'extract'
  | 'dictionary'
  | 'list'
  | 'shared'
  | 'flashcards'
  | 'practice'
  | 'grammar';
export type GrammarSubTab = 'idioms' | 'tenses' | 'other_grammar' | 'extra';
export type ThemeMode = 'light' | 'dark';
export type EnglishDialect = 'us' | 'uk';
export type PracticeSubTab =
  | 'daily'
  | 'fill_blank'
  | 'similar_words'
  | 'compose'
  | 'guess'
  | 'reading'
  | 'dictation'
  | 'matching'
  | 'sentences'
  | 'pronunciation'
  | 'quiz'
  | 'chat';
export type ChatMode = 'conversation' | 'grammar' | 'vocab';

export interface DirectChatPeer {
  uid: string;
  username: string;
  avatarDataUrl?: string;
  levelNumber?: number;
  levelTitleAr?: string;
  xp?: number;
}

export interface DirectChatThread {
  chatId: string;
  participantIds: [string, string];
  participantA: string;
  participantB: string;
  nameA: string;
  nameB: string;
  avatarA?: string;
  avatarB?: string;
  lastMessageText: string;
  lastMessageKind: 'text' | 'voice';
  lastMessageSenderId: string;
  unreadForUid: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DirectChatMessage {
  id: string;
  chatId: string;
  participantIds: [string, string];
  senderId: string;
  recipientId: string;
  senderName: string;
  kind: 'text' | 'voice';
  text: string;
  audioDataUrl?: string;
  durationSec?: number;
  createdAtMs: number;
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

export interface CommunityPeer {
  peerId: string;
  displayName: string;
  isAuthenticated: boolean;
  inVoiceCall: boolean;
  isMuted: boolean;
  joinedAt: number;
}

export interface CommunityMessage {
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

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: number;
}

export interface WordUsageContext {
  synonym: string;
  collocation: string;
  collocationAr: string;
  dailySituationAr: string;
}

export interface ExtractedWordCandidate {
  word: string;
  arabicMeaning: string;
  partOfSpeech: PartOfSpeech;
  phonetic: string;
  phoneticUs?: string;
  phoneticUk?: string;
  spellingUk?: string;
  exampleEn: string;
  exampleAr: string;
  level: DifficultyLevel;
  usageContext?: WordUsageContext;
}

export interface VocabWord extends ExtractedWordCandidate {
  id: string;
  deck: string;
  status: MasteryStatus;
  reviewCount: number;
  correctCount: number;
  createdAt: number;
  lastReviewedAt?: number;
  needsRepetition?: boolean;
  dictationMistakes?: number;
}

export interface SharedVocabWord extends ExtractedWordCandidate {
  id: string;
  deck: string;
  addedBy: string;
  saveCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface SentenceExerciseItem {
  id: string;
  sentenceEn: string;
  sentenceAr: string;
  focusWord: string;
  tokens: string[];
}

export interface PronunciationEvaluation {
  transcript: string;
  score: number; // 0 to 100
  matched: boolean;
  feedbackAr: string;
}

export interface ReadingSentenceItem {
  en: string;
  ar: string;
}

export interface ReadingPassage {
  id: string;
  titleEn: string;
  titleAr: string;
  mode: 'article' | 'sentences';
  level: DifficultyLevel;
  topic: string;
  sentences: ReadingSentenceItem[];
}

export interface PodcastParagraph {
  en: string;
  ar: string;
}

export interface PodcastArticle {
  id: string;
  titleEn: string;
  titleAr: string;
  summaryAr: string;
  level: DifficultyLevel;
  priorityWords: string[];
  usedPriorityWords: string[];
  paragraphs: PodcastParagraph[];
  createdAt: number;
}

export interface ForeignPodcastSegment {
  startSec: number;
  endSec: number;
  en: string;
  ar: string;
}

export interface ForeignPodcastEpisode {
  id: string;
  sourceType: 'youtube' | 'file';
  youtubeVideoId?: string;
  youtubeUrl?: string;
  titleEn: string;
  titleAr: string;
  authorName?: string;
  thumbnailUrl?: string;
  summaryAr: string;
  segments: ForeignPodcastSegment[];
  extractedWords: ExtractedWordCandidate[];
  createdAt: number;
}

export interface ReadingAlignedToken {
  kind: 'correct' | 'wrong' | 'missing';
  expectedWord: string;
  spokenWord: string;
  punctuationAfter?: string;
  tipAr?: string;
}

export interface ReadingWordCorrection {
  expectedWord: string;
  spokenAs: string;
  kind: 'wrong' | 'missing';
  correctionTipAr: string;
}

export interface ReadingPronunciationResult {
  transcript: string;
  score: number;
  matched: boolean;
  summaryAr: string;
  alignedTokens: ReadingAlignedToken[];
  corrections: ReadingWordCorrection[];
  extraSpokenWords: string[];
}

export interface SentenceComposeEvaluation {
  isValid: boolean;
  score: number;
  usedWords: string[];
  missingWords: string[];
  grammarIssuesAr: string;
  naturalAmericanSentence: string;
  naturalAmericanAr: string;
  tipAr: string;
}

export type ChallengeTopic = 'travel' | 'work' | 'food' | 'daily';

export interface DailyChallengeTask {
  id: string;
  type: 'choice' | 'fill_blank' | 'speak';
  promptAr: string;
  promptEn: string;
  options?: string[];
  correctAnswer: string;
  tipAr: string;
}

export interface DailyChallengeData {
  dateKey: string;
  titleAr: string;
  themeLabelAr: string;
  tasks: DailyChallengeTask[];
  newWords: ExtractedWordCandidate[];
}

export interface DailyChallengeProgress {
  completedDates: string[];
  streak: number;
  totalCompleted: number;
}

export interface UserAccount {
  id: string;
  email?: string;
  username: string;
  avatarDataUrl?: string;
  createdAt: number;
}

export interface StudyLevelInfo {
  wordsCount: number;
  masteredCount: number;
  totalReviews: number;
  streak: number;
  totalCompletedChallenges: number;
  xp: number;
  levelNumber: number;
  levelTitleAr: string;
  progressPercent: number;
  nextLevelXp: number;
}

export interface StoryQuizOption {
  id: string;
  textEn: string;
  textAr: string;
}

export interface StoryQuizQuestion {
  id: string;
  questionEn: string;
  questionAr: string;
  options: StoryQuizOption[];
  correctOptionId: string;
  explanationAr: string;
  evidenceEn: string;
  evidenceAr: string;
}

export interface EnglishStory {
  id: string;
  titleEn: string;
  titleAr: string;
  genreAr: string;
  level: DifficultyLevel;
  readTimeMin: number;
  summaryAr: string;
  paragraphs: Array<{ en: string; ar: string }>;
  vocabulary: ExtractedWordCandidate[];
  quiz: StoryQuizQuestion[];
  isCustomGenerated?: boolean;
  isSavedForLater?: boolean;
  createdAt?: number;
}

export interface SavedCustomPodcastItem {
  id: string;
  titleEn: string;
  titleAr?: string;
  paragraphs: Array<{ en: string; ar?: string }>;
  createdAt: number;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  email?: string;
  emailHash?: string;
  username: string;
  avatarDataUrl?: string;
  xp: number;
  levelNumber: number;
  levelTitleAr: string;
  wordsCount: number;
  masteredCount: number;
  totalReviews: number;
  streak: number;
  lastSyncAtMs?: number;
}

export interface ReminderSettings {
  enabled: boolean;
  time: string; // Primary HH:MM (24-hour)
  times?: string[]; // Multiple daily reminder times HH:MM
  lastFiredDate?: string; // Legacy YYYY-MM-DD
  lastFiredKeys?: string[]; // Tracks fired slots as "YYYY-MM-DD@HH:MM"
}

export interface SavedSourceFile {
  id: string;
  title: string;
  mode: InputMode;
  fileSizeBytes?: number;
  sourceSummary: string;
  preservedLayoutText?: string;
  wordsCount: number;
  createdAt: number;
}

export interface SyncedUserData {
  words: VocabWord[];
  savedFiles?: SavedSourceFile[];
  savedPodcasts?: PodcastArticle[];
  savedCustomPodcasts?: SavedCustomPodcastItem[];
  savedStories?: EnglishStory[];
  selectedVoice: VoiceName;
  dailyProgress: DailyChallengeProgress;
  updatedAtMs?: number;
}

export const POS_ARABIC_LABELS: Record<PartOfSpeech, string> = {
  noun: 'اسم',
  verb: 'فعل',
  adjective: 'صفة',
  adverb: 'ظرف',
  phrase: 'عبارة',
  other: 'كلمة',
};

export const LEVEL_ARABIC_LABELS: Record<DifficultyLevel, string> = {
  beginner: 'مبتدئ',
  intermediate: 'متوسط',
  advanced: 'متقدم',
};

export const TOPIC_LABELS: Record<ChallengeTopic, string> = {
  travel: 'السفر والمطارات',
  work: 'العمل والاجتماعات',
  food: 'الطعام والمطاعم',
  daily: 'المحادثة اليومية',
};

export const VOICE_OPTIONS: Array<{ id: VoiceName; label: string; description: string }> = [
  { id: 'Kore', label: 'Kore — نبرة أنثوية واضحة', description: 'نطق واضح ومتوازن' },
  { id: 'Puck', label: 'Puck — نبرة شبابية نشطة', description: 'حيوي ومناسب للتدريب' },
  { id: 'Charon', label: 'Charon — نبرة رجولية عميقة', description: 'هادئ وواضح المخارج' },
  { id: 'Zephyr', label: 'Zephyr — نبرة دافئة طبيعية', description: 'محادثة يومية سلسة' },
  { id: 'Fenrir', label: 'Fenrir — نبرة حازمة', description: 'سرد واضح ومباشر' },
];

export type DictionarySpecialty =
  | 'general'
  | 'engineering'
  | 'petroleum'
  | 'medical'
  | 'tech'
  | 'business'
  | 'finance'
  | 'law'
  | 'education'
  | 'aviation'
  | 'media';

export const DICTIONARY_SPECIALTIES: Array<{
  id: DictionarySpecialty;
  label: string;
  englishDomain: string;
  descriptionAr: string;
}> = [
  {
    id: 'general',
    label: 'بحث عام (كل القواميس)',
    englishDomain: 'General & Comprehensive All-Domain Dictionary',
    descriptionAr: 'بحث عام شامل في جميع القواميس المدمجة والتخصصات حتى بدون إنترنت',
  },
  {
    id: 'engineering',
    label: 'الهندسة والصناعة',
    englishDomain: 'Engineering, Construction, Electrical & Mechanical Systems',
    descriptionAr: 'مصطلحات المشاريع الهندسية، التصميم، الجودة، السلامة والصيانة',
  },
  {
    id: 'petroleum',
    label: 'النفط والغاز والطاقة',
    englishDomain: 'Petroleum Engineering, Oil & Gas Drilling, Refining & Pipelines',
    descriptionAr: 'مصطلحات الحفر، المكامن، المصافي، الأنابيب وعمليات النفط والغاز',
  },
  {
    id: 'medical',
    label: 'الطب والصحة',
    englishDomain: 'Medicine, Clinical Practice & Healthcare',
    descriptionAr: 'مصطلحات التشخيص، العيادة، الأدوية والرعاية الصحية',
  },
  {
    id: 'tech',
    label: 'التقنية والبرمجة',
    englishDomain: 'Software Engineering, IT & Cybersecurity',
    descriptionAr: 'مصطلحات البرمجة، الخوادم، البيانات والذكاء الاصطناعي',
  },
  {
    id: 'business',
    label: 'الأعمال والإدارة',
    englishDomain: 'Business, Management & Corporate Meetings',
    descriptionAr: 'مفردات الاجتماعات، الإدارة، المشاريع والتفاوض',
  },
  {
    id: 'finance',
    label: 'المالية والمحاسبة',
    englishDomain: 'Finance, Accounting & Banking',
    descriptionAr: 'سياقات الميزانيات، التدقيق، الاستثمار والتدفق المالي',
  },
  {
    id: 'law',
    label: 'القانون والعقود',
    englishDomain: 'Law, Legal Contracts & Compliance',
    descriptionAr: 'مصطلحات العقود، الالتزامات القانونية والتحكيم',
  },
  {
    id: 'education',
    label: 'التعليم والبحث العلمي',
    englishDomain: 'Education, Academic Research & Teaching',
    descriptionAr: 'مفردات الأبحاث، المناهج، المحاضرات والتقييم الأكاديمي',
  },
  {
    id: 'aviation',
    label: 'الطيران والسفر واللوجستيات',
    englishDomain: 'Aviation, Travel, Shipping & Logistics',
    descriptionAr: 'مصطلحات المطارات، الملاحة الجوية، الشحن والسياحة',
  },
  {
    id: 'media',
    label: 'الإعلام والتسويق والتجارة',
    englishDomain: 'Media, Digital Marketing & E-Commerce',
    descriptionAr: 'مصطلحات الحملات الإعلامية، التسويق الرقمي وصناعة المحتوى',
  },
];

export const TEN_IMPORTANT_SPECIALTIES = DICTIONARY_SPECIALTIES.filter(
  (s) => s.id !== 'general'
);

export interface SavedDictionaryFileRecord {
  fileName: string;
  relativePath: string;
  format: 'csv' | 'json';
  specialty: DictionarySpecialty;
  specialtyLabel: string;
  entryCount: number;
  sizeBytes: number;
  createdAt: number;
}
