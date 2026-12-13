import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BookmarkPlus,
  BookOpenCheck,
  Check,
  CheckCircle2,
  Clock,
  GitBranch,
  Layers,
  ListOrdered,
  Palette,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import {
  AUXILIARY_CONJUGATION_TABLES,
  AntonymPairItem,
  ENGLISH_ANTONYM_TOPICS,
  ENGLISH_IDIOMS_LIST,
  ENGLISH_SYNONYM_TOPICS,
  ENGLISH_TENSES_LIST,
  GrammarIdiomItem,
  IDIOM_CATEGORY_TABS,
  IRREGULAR_PATTERNS_INFO,
  IRREGULAR_VERBS_LIST,
  IdiomCategory,
  IrregularPatternGroup,
  MODAL_CONJUGATION_ROWS,
  ORDERED_TENSE_CONJUGATIONS,
  OTHER_GRAMMAR_LESSONS,
  REGULAR_VERBS_LIST,
  REGULAR_VERB_SPELLING_RULES,
  RegularSpellingRuleGroup,
  SynonymClusterItem,
  TenseGroup,
  TopicColorTheme,
  VERB_PRINCIPAL_PARTS_ORDERED,
} from '../data/grammarData';
import {
  DifficultyLevel,
  EnglishDialect,
  ExtractedWordCandidate,
  GrammarSubTab,
  LEVEL_ARABIC_LABELS,
  VoiceName,
} from '../types/vocab';
import { speakEnglish, stopCurrentSpeech } from '../utils/audioPlayer';

interface GrammarViewProps {
  selectedVoice: VoiceName;
  existingWordsLower?: Set<string>;
  onSaveWords?: (candidates: ExtractedWordCandidate[], deckName: string) => void;
  accountStorageKey?: string;
}

const CUSTOM_IDIOMS_STORAGE_PREFIX = 'mufradat_custom_idioms_v1';

const CATEGORY_LABELS_MAP: Record<IdiomCategory, string> = {
  daily: 'مصطلحات يومية',
  work: 'العمل والنجاح',
  communication: 'التواصل والمشاعر',
  phrasal: 'الأفعال المركبة',
};

const SUB_TABS: Array<{ id: GrammarSubTab; label: string; description: string }> = [
  {
    id: 'idioms',
    label: 'المصطلحات',
    description:
      'أهم المصطلحات والعبارات الإنجليزية مرتبة مع النطق الصوتي والأمثلة وإمكانية إضافة مصطلحاتك الخاصة',
  },
  {
    id: 'tenses',
    label: 'الأزمنة الإنكليزية',
    description: 'الأزمنة الاثنا عشر بالتسلسل الكامل مع الصيغة والشرح والأمثلة',
  },
  {
    id: 'other_grammar',
    label: 'قواعد أخرى',
    description:
      'دروس الكرامر الأساسية، الأفعال القياسية والغير قياسية كاملة، وتصاريف الأفعال بالترتيب',
  },
  {
    id: 'extra',
    label: 'أخرى',
    description:
      'المعاكسات كلها والمرادفات كلها مصنّفة كل موضوع على حده بألوان مميزة ونطق فوري',
  },
];

type OtherGrammarBranchTab = 'lessons' | 'verbs' | 'conjugations';
type VerbKindFilter = 'all' | 'regular' | 'irregular';

const TENSE_GROUP_TABS: Array<{
  id: 'all' | TenseGroup;
  label: string;
  activeClass: string;
  idleClass: string;
}> = [
  {
    id: 'all',
    label: 'كل الأزمنة (12)',
    activeClass: 'bg-indigo-600 text-white border-indigo-700 shadow-xs',
    idleClass:
      'bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100/80',
  },
  {
    id: 'present',
    label: 'المضارع (1–4)',
    activeClass: 'bg-blue-600 text-white border-blue-700 shadow-xs',
    idleClass:
      'bg-blue-50/70 dark:bg-sky-950/30 text-blue-800 dark:text-sky-200 border-blue-200 dark:border-sky-800 hover:bg-blue-100/80',
  },
  {
    id: 'past',
    label: 'الماضي (5–8)',
    activeClass: 'bg-amber-600 text-white border-amber-700 shadow-xs',
    idleClass:
      'bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800 hover:bg-amber-100/80',
  },
  {
    id: 'future',
    label: 'المستقبل (9–12)',
    activeClass: 'bg-emerald-600 text-white border-emerald-700 shadow-xs',
    idleClass:
      'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100/80',
  },
];

const IDIOM_BRANCH_COLORS: Record<'all' | IdiomCategory, { active: string; idle: string }> = {
  all: {
    active: 'bg-blue-600 text-white border-blue-700 shadow-xs',
    idle: 'bg-blue-50/80 dark:bg-sky-950/30 text-blue-800 dark:text-sky-200 border-blue-200 dark:border-sky-800 hover:bg-blue-100/80',
  },
  daily: {
    active: 'bg-teal-600 text-white border-teal-700 shadow-xs',
    idle: 'bg-teal-50/80 dark:bg-teal-950/30 text-teal-800 dark:text-teal-200 border-teal-200 dark:border-teal-800 hover:bg-teal-100/80',
  },
  work: {
    active: 'bg-indigo-600 text-white border-indigo-700 shadow-xs',
    idle: 'bg-indigo-50/80 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100/80',
  },
  communication: {
    active: 'bg-rose-600 text-white border-rose-700 shadow-xs',
    idle: 'bg-rose-50/80 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800 hover:bg-rose-100/80',
  },
  phrasal: {
    active: 'bg-amber-600 text-white border-amber-700 shadow-xs',
    idle: 'bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800 hover:bg-amber-100/80',
  },
};

const TOPIC_THEME_STYLES: Record<
  TopicColorTheme,
  {
    cardBorder: string;
    headerBg: string;
    badge: string;
    titleText: string;
  }
> = {
  blue: {
    cardBorder: 'border-blue-200/90 dark:border-sky-900/70',
    headerBg: 'bg-blue-50/80 dark:bg-sky-950/35 border-b border-blue-200/70 dark:border-sky-900/60',
    badge: 'bg-blue-600 text-white dark:bg-sky-500 dark:text-slate-950',
    titleText: 'text-blue-900 dark:text-sky-200',
  },
  indigo: {
    cardBorder: 'border-indigo-200/90 dark:border-indigo-900/70',
    headerBg: 'bg-indigo-50/80 dark:bg-indigo-950/35 border-b border-indigo-200/70 dark:border-indigo-900/60',
    badge: 'bg-indigo-600 text-white dark:bg-indigo-500 dark:text-white',
    titleText: 'text-indigo-900 dark:text-indigo-200',
  },
  rose: {
    cardBorder: 'border-rose-200/90 dark:border-rose-900/70',
    headerBg: 'bg-rose-50/80 dark:bg-rose-950/35 border-b border-rose-200/70 dark:border-rose-900/60',
    badge: 'bg-rose-600 text-white dark:bg-rose-500 dark:text-white',
    titleText: 'text-rose-900 dark:text-rose-200',
  },
  amber: {
    cardBorder: 'border-amber-200/90 dark:border-amber-900/70',
    headerBg: 'bg-amber-50/80 dark:bg-amber-950/35 border-b border-amber-200/70 dark:border-amber-900/60',
    badge: 'bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950',
    titleText: 'text-amber-900 dark:text-amber-200',
  },
  teal: {
    cardBorder: 'border-teal-200/90 dark:border-teal-900/70',
    headerBg: 'bg-teal-50/80 dark:bg-teal-950/35 border-b border-teal-200/70 dark:border-teal-900/60',
    badge: 'bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950',
    titleText: 'text-teal-900 dark:text-teal-200',
  },
  emerald: {
    cardBorder: 'border-emerald-200/90 dark:border-emerald-900/70',
    headerBg: 'bg-emerald-50/80 dark:bg-emerald-950/35 border-b border-emerald-200/70 dark:border-emerald-900/60',
    badge: 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950',
    titleText: 'text-emerald-900 dark:text-emerald-200',
  },
  violet: {
    cardBorder: 'border-violet-200/90 dark:border-violet-900/70',
    headerBg: 'bg-violet-50/80 dark:bg-violet-950/35 border-b border-violet-200/70 dark:border-violet-900/60',
    badge: 'bg-violet-600 text-white dark:bg-violet-500 dark:text-white',
    titleText: 'text-violet-900 dark:text-violet-200',
  },
};

const SYNONYM_CHIP_COLORS = [
  'border-violet-200 dark:border-violet-800/80 bg-violet-50/85 dark:bg-violet-950/35 text-black dark:text-white hover:bg-violet-100/90 dark:hover:bg-violet-900/45',
  'border-blue-200 dark:border-sky-800/80 bg-blue-50/85 dark:bg-sky-950/35 text-black dark:text-white hover:bg-blue-100/90 dark:hover:bg-sky-900/45',
  'border-amber-200 dark:border-amber-800/80 bg-amber-50/85 dark:bg-amber-950/35 text-black dark:text-white hover:bg-amber-100/90 dark:hover:bg-amber-900/45',
  'border-teal-200 dark:border-teal-800/80 bg-teal-50/85 dark:bg-teal-950/35 text-black dark:text-white hover:bg-teal-100/90 dark:hover:bg-teal-900/45',
];

const IDIOM_CATEGORY_THEME_MAP: Record<IdiomCategory, TopicColorTheme> = {
  daily: 'teal',
  work: 'indigo',
  communication: 'rose',
  phrasal: 'amber',
};

const TENSE_GROUP_THEME_MAP: Record<TenseGroup, TopicColorTheme> = {
  present: 'blue',
  past: 'amber',
  future: 'emerald',
};

const RULE_THEME_CYCLE: TopicColorTheme[] = [
  'blue',
  'emerald',
  'indigo',
  'violet',
  'amber',
  'teal',
  'rose',
];

function getStorageKey(accountStorageKey?: string) {
  return `${CUSTOM_IDIOMS_STORAGE_PREFIX}::${(accountStorageKey || 'guest').trim().toLowerCase()}`;
}

function loadStoredCustomIdioms(storageKey: string): GrammarIdiomItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is GrammarIdiomItem =>
        Boolean(item && typeof item.id === 'string' && typeof item.phrase === 'string' && typeof item.meaningAr === 'string')
    );
  } catch {
    return [];
  }
}

export function GrammarView({
  selectedVoice,
  existingWordsLower,
  onSaveWords,
  accountStorageKey,
}: GrammarViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<GrammarSubTab>('idioms');
  const [dialect, setDialect] = useState<EnglishDialect>('us');
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  // Idioms state & custom idiom creator
  const storageKey = useMemo(() => getStorageKey(accountStorageKey), [accountStorageKey]);
  const [customIdioms, setCustomIdioms] = useState<GrammarIdiomItem[]>(() =>
    loadStoredCustomIdioms(getStorageKey(accountStorageKey))
  );
  const [idiomCategory, setIdiomCategory] = useState<'all' | IdiomCategory>('all');
  const [idiomSearch, setIdiomSearch] = useState('');
  const [justSavedIds, setJustSavedIds] = useState<Set<string>>(() => new Set());

  const [showAddIdiomForm, setShowAddIdiomForm] = useState(false);
  const [newPhrase, setNewPhrase] = useState('');
  const [newMeaningAr, setNewMeaningAr] = useState('');
  const [newPhonetic, setNewPhonetic] = useState('');
  const [newCategory, setNewCategory] = useState<IdiomCategory>('daily');
  const [newLevel, setNewLevel] = useState<DifficultyLevel>('intermediate');
  const [newExampleEn, setNewExampleEn] = useState('');
  const [newExampleAr, setNewExampleAr] = useState('');
  const [alsoSaveToVocab, setAlsoSaveToVocab] = useState(true);
  const [addFormError, setAddFormError] = useState<string | null>(null);
  const [addFormSuccess, setAddFormSuccess] = useState<string | null>(null);

  // Sync custom idioms when signed-in account changes
  useEffect(() => {
    setCustomIdioms(loadStoredCustomIdioms(storageKey));
  }, [storageKey]);

  // Persist custom idioms locally
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(customIdioms));
    } catch {
      // Ignore storage quota errors
    }
  }, [customIdioms, storageKey]);

  // Tenses filters
  const [tenseGroup, setTenseGroup] = useState<'all' | TenseGroup>('all');
  const [selectedTenseId, setSelectedTenseId] = useState<string | null>(null);

  // Other grammar filters & nested branches (Lessons / Regular & Irregular Verbs / Verb Conjugations)
  const [otherGrammarBranch, setOtherGrammarBranch] = useState<OtherGrammarBranchTab>('lessons');
  const [grammarSearch, setGrammarSearch] = useState('');
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);
  const [verbKindFilter, setVerbKindFilter] = useState<VerbKindFilter>('all');
  const [regularRuleFilter, setRegularRuleFilter] = useState<'all' | RegularSpellingRuleGroup>('all');
  const [irregularPatternFilter, setIrregularPatternFilter] = useState<'all' | IrregularPatternGroup>('all');
  const [verbSearch, setVerbSearch] = useState('');
  const [conjugationTenseFilter, setConjugationTenseFilter] = useState<'all' | 'المضارع' | 'الماضي' | 'المستقبل'>('all');

  // Extra (Antonyms & Synonyms) filters
  const [extraMode, setExtraMode] = useState<'both' | 'antonyms' | 'synonyms'>('both');
  const [extraSearch, setExtraSearch] = useState('');
  const [selectedExtraTopicId, setSelectedExtraTopicId] = useState<string>('all');

  const allIdioms = useMemo<GrammarIdiomItem[]>(() => {
    const normalizedCustom = customIdioms.map((item, idx) => ({
      ...item,
      order: ENGLISH_IDIOMS_LIST.length + idx + 1,
      isCustom: true,
    }));
    // Show user-added custom idioms first so newly added items appear right away
    return [...normalizedCustom, ...ENGLISH_IDIOMS_LIST];
  }, [customIdioms]);

  function handleSpeak(id: string, text: string) {
    if (speakingId === id) {
      stopCurrentSpeech();
      setSpeakingId(null);
      return;
    }
    void speakEnglish({
      text,
      voice: selectedVoice,
      dialect,
      rate: speechRate,
      onStart: () => setSpeakingId(id),
      onEnd: () => setSpeakingId((prev) => (prev === id ? null : prev)),
      onError: () => setSpeakingId((prev) => (prev === id ? null : prev)),
    });
  }

  function handleSaveIdiomToDeck(item: GrammarIdiomItem) {
    if (!onSaveWords) return;
    const candidate: ExtractedWordCandidate = {
      word: item.phrase,
      arabicMeaning: item.meaningAr,
      partOfSpeech: 'phrase',
      phonetic: item.phonetic || '',
      exampleEn: item.exampleEn || item.phrase,
      exampleAr: item.exampleAr || item.meaningAr,
      level: item.level,
    };
    onSaveWords([candidate], 'المصطلحات المهمة');
    setJustSavedIds((prev) => new Set(prev).add(item.id));
  }

  function handleSaveExtraPair(pair: AntonymPairItem) {
    if (!onSaveWords) return;
    onSaveWords(
      [
        {
          word: pair.word,
          arabicMeaning: pair.wordAr,
          partOfSpeech: 'other',
          phonetic: '',
          exampleEn: `${pair.word} is the opposite of ${pair.opposite}.`,
          exampleAr: `${pair.wordAr} عكس ${pair.oppositeAr}.`,
          level: pair.level,
        },
        {
          word: pair.opposite,
          arabicMeaning: pair.oppositeAr,
          partOfSpeech: 'other',
          phonetic: '',
          exampleEn: `${pair.opposite} is the opposite of ${pair.word}.`,
          exampleAr: `${pair.oppositeAr} عكس ${pair.wordAr}.`,
          level: pair.level,
        },
      ],
      'المعاكسات والمرادفات'
    );
    setJustSavedIds((prev) => new Set(prev).add(`pair-${pair.id}`));
  }

  function handleSaveSynonymCluster(cluster: SynonymClusterItem) {
    if (!onSaveWords) return;
    const candidates: ExtractedWordCandidate[] = [
      {
        word: cluster.baseWord,
        arabicMeaning: cluster.baseMeaningAr,
        partOfSpeech: 'other',
        phonetic: '',
        exampleEn: cluster.exampleEn || `${cluster.baseWord} (${cluster.synonyms.map((s) => s.word).join(', ')})`,
        exampleAr: cluster.exampleAr || cluster.baseMeaningAr,
        level: cluster.level,
      },
      ...cluster.synonyms.map((syn) => ({
        word: syn.word,
        arabicMeaning: syn.meaningAr,
        partOfSpeech: 'other' as const,
        phonetic: '',
        exampleEn: `${syn.word} is a synonym of ${cluster.baseWord}.`,
        exampleAr: `${syn.meaningAr} (مرادف لـ ${cluster.baseWord}).`,
        level: cluster.level,
      })),
    ];
    onSaveWords(candidates, 'المعاكسات والمرادفات');
    setJustSavedIds((prev) => new Set(prev).add(`cluster-${cluster.id}`));
  }

  function openAddIdiomFormWithPhrase(prefill = '') {
    setNewPhrase(prefill);
    setAddFormError(null);
    setAddFormSuccess(null);
    setShowAddIdiomForm(true);
  }

  function handleAddCustomIdiom(e: FormEvent) {
    e.preventDefault();
    setAddFormError(null);
    setAddFormSuccess(null);

    const phraseClean = newPhrase.trim().replace(/\s+/g, ' ');
    const meaningClean = newMeaningAr.trim();

    if (!phraseClean) {
      setAddFormError('يرجى كتابة المصطلح أو العبارة باللغة الإنجليزية.');
      return;
    }
    if (!meaningClean) {
      setAddFormError('يرجى كتابة المعنى بالعربية.');
      return;
    }

    const lowerPhrase = phraseClean.toLowerCase();
    const existsBuiltIn = ENGLISH_IDIOMS_LIST.some(
      (item) => item.phrase.trim().toLowerCase() === lowerPhrase
    );
    const existsCustom = customIdioms.some(
      (item) => item.phrase.trim().toLowerCase() === lowerPhrase
    );

    if (existsBuiltIn || existsCustom) {
      setAddFormError('هذا المصطلح موجود بالفعل في القائمة.');
      return;
    }

    const newItem: GrammarIdiomItem = {
      id: `custom-idiom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      order: allIdioms.length + 1,
      phrase: phraseClean,
      phonetic: newPhonetic.trim(),
      meaningAr: meaningClean,
      category: newCategory,
      categoryLabelAr: CATEGORY_LABELS_MAP[newCategory],
      level: newLevel,
      exampleEn: newExampleEn.trim() || `We often use "${phraseClean}" in daily English conversation.`,
      exampleAr: newExampleAr.trim() || `نستخدم مصطلح «${meaningClean}» كثيراً في المحادثات اليومية.`,
      isCustom: true,
    };

    setCustomIdioms((prev) => [newItem, ...prev]);

    if (alsoSaveToVocab && onSaveWords) {
      onSaveWords(
        [
          {
            word: newItem.phrase,
            arabicMeaning: newItem.meaningAr,
            partOfSpeech: 'phrase',
            phonetic: newItem.phonetic || '',
            exampleEn: newItem.exampleEn,
            exampleAr: newItem.exampleAr,
            level: newItem.level,
          },
        ],
        'المصطلحات المهمة'
      );
      setJustSavedIds((prev) => new Set(prev).add(newItem.id));
    }

    setNewPhrase('');
    setNewMeaningAr('');
    setNewPhonetic('');
    setNewExampleEn('');
    setNewExampleAr('');
    setIdiomCategory('all');
    setIdiomSearch('');
    setAddFormSuccess(`تمت إضافة المصطلح «${phraseClean}» بنجاح.`);
  }

  function handleDeleteCustomIdiom(id: string) {
    setCustomIdioms((prev) => prev.filter((item) => item.id !== id));
  }

  const filteredIdioms = useMemo(() => {
    const q = idiomSearch.trim().toLowerCase();
    return allIdioms.filter((item) => {
      if (idiomCategory !== 'all' && item.category !== idiomCategory) return false;
      if (!q) return true;
      return (
        item.phrase.toLowerCase().includes(q) ||
        item.meaningAr.includes(q) ||
        item.exampleEn.toLowerCase().includes(q) ||
        item.exampleAr.includes(q)
      );
    });
  }, [allIdioms, idiomCategory, idiomSearch]);

  const filteredTenses = useMemo(() => {
    return ENGLISH_TENSES_LIST.filter((t) => {
      if (tenseGroup !== 'all' && t.group !== tenseGroup) return false;
      return true;
    });
  }, [tenseGroup]);

  const visibleTenses = useMemo(() => {
    if (!selectedTenseId) return filteredTenses;
    const exact = filteredTenses.find((t) => t.id === selectedTenseId);
    return exact ? [exact] : filteredTenses;
  }, [filteredTenses, selectedTenseId]);

  const filteredGrammarRules = useMemo(() => {
    const q = grammarSearch.trim().toLowerCase();
    if (!q) return OTHER_GRAMMAR_LESSONS;
    return OTHER_GRAMMAR_LESSONS.filter(
      (rule) =>
        rule.titleEn.toLowerCase().includes(q) ||
        rule.titleAr.includes(q) ||
        rule.categoryAr.includes(q) ||
        rule.summaryAr.includes(q)
    );
  }, [grammarSearch]);

  const visibleGrammarRules = useMemo(() => {
    if (!selectedRuleId) return filteredGrammarRules;
    const exact = filteredGrammarRules.find((r) => r.id === selectedRuleId);
    return exact ? [exact] : filteredGrammarRules;
  }, [filteredGrammarRules, selectedRuleId]);

  const filteredRegularVerbs = useMemo(() => {
    if (verbKindFilter === 'irregular') return [];
    const q = verbSearch.trim().toLowerCase();
    return REGULAR_VERBS_LIST.filter((v) => {
      if (regularRuleFilter !== 'all' && v.ruleGroup !== regularRuleFilter) return false;
      if (!q) return true;
      return (
        v.v1.toLowerCase().includes(q) ||
        v.v2.toLowerCase().includes(q) ||
        v.vIng.toLowerCase().includes(q) ||
        v.meaningAr.includes(q)
      );
    });
  }, [verbKindFilter, regularRuleFilter, verbSearch]);

  const filteredIrregularVerbs = useMemo(() => {
    if (verbKindFilter === 'regular') return [];
    const q = verbSearch.trim().toLowerCase();
    return IRREGULAR_VERBS_LIST.filter((v) => {
      if (irregularPatternFilter !== 'all' && v.pattern !== irregularPatternFilter) return false;
      if (!q) return true;
      return (
        v.v1.toLowerCase().includes(q) ||
        v.v2.toLowerCase().includes(q) ||
        v.v3.toLowerCase().includes(q) ||
        v.meaningAr.includes(q)
      );
    });
  }, [verbKindFilter, irregularPatternFilter, verbSearch]);

  const filteredConjugationTenses = useMemo(() => {
    if (conjugationTenseFilter === 'all') return ORDERED_TENSE_CONJUGATIONS;
    return ORDERED_TENSE_CONJUGATIONS.filter((t) => t.groupLabelAr === conjugationTenseFilter);
  }, [conjugationTenseFilter]);

  function handleSaveVerbCandidate(params: {
    id: string;
    v1: string;
    v2: string;
    v3: string;
    meaningAr: string;
    exampleEn: string;
    exampleAr: string;
    level: DifficultyLevel;
  }) {
    if (!onSaveWords) return;
    onSaveWords(
      [
        {
          word: params.v1,
          arabicMeaning: `${params.meaningAr} (${params.v1} / ${params.v2} / ${params.v3})`,
          partOfSpeech: 'verb',
          phonetic: '',
          exampleEn: params.exampleEn,
          exampleAr: params.exampleAr,
          level: params.level,
        },
      ],
      'الأفعال وتصاريفها'
    );
    setJustSavedIds((prev) => new Set(prev).add(params.id));
  }

  const filteredAntonymTopics = useMemo(() => {
    if (extraMode === 'synonyms') return [];
    const q = extraSearch.trim().toLowerCase();
    return ENGLISH_ANTONYM_TOPICS.filter(
      (topic) => selectedExtraTopicId === 'all' || selectedExtraTopicId === topic.id
    )
      .map((topic) => {
        if (!q) return topic;
        const topicMatches =
          topic.titleAr.includes(q) || topic.titleEn.toLowerCase().includes(q);
        const matchingPairs = topicMatches
          ? topic.pairs
          : topic.pairs.filter(
              (p) =>
                p.word.toLowerCase().includes(q) ||
                p.opposite.toLowerCase().includes(q) ||
                p.wordAr.includes(q) ||
                p.oppositeAr.includes(q)
            );
        return { ...topic, pairs: matchingPairs };
      })
      .filter((topic) => topic.pairs.length > 0);
  }, [extraMode, extraSearch, selectedExtraTopicId]);

  const filteredSynonymTopics = useMemo(() => {
    if (extraMode === 'antonyms') return [];
    const q = extraSearch.trim().toLowerCase();
    return ENGLISH_SYNONYM_TOPICS.filter(
      (topic) => selectedExtraTopicId === 'all' || selectedExtraTopicId === topic.id
    )
      .map((topic) => {
        if (!q) return topic;
        const topicMatches =
          topic.titleAr.includes(q) || topic.titleEn.toLowerCase().includes(q);
        const matchingClusters = topicMatches
          ? topic.clusters
          : topic.clusters.filter(
              (c) =>
                c.baseWord.toLowerCase().includes(q) ||
                c.baseMeaningAr.includes(q) ||
                c.synonyms.some(
                  (s) =>
                    s.word.toLowerCase().includes(q) || s.meaningAr.includes(q)
                )
            );
        return { ...topic, clusters: matchingClusters };
      })
      .filter((topic) => topic.clusters.length > 0);
  }, [extraMode, extraSearch, selectedExtraTopicId]);

  const totalAntonymCount = useMemo(
    () => ENGLISH_ANTONYM_TOPICS.reduce((sum, t) => sum + t.pairs.length, 0),
    []
  );
  const totalSynonymClusterCount = useMemo(
    () => ENGLISH_SYNONYM_TOPICS.reduce((sum, t) => sum + t.clusters.length, 0),
    []
  );
  const totalSynonymWordCount = useMemo(
    () =>
      ENGLISH_SYNONYM_TOPICS.reduce(
        (sum, t) => sum + t.clusters.reduce((cSum, c) => cSum + c.synonyms.length + 1, 0),
        0
      ),
    []
  );
  const idiomCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: allIdioms.length };
    for (const item of allIdioms) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [allIdioms]);

  const activeSubMeta = SUB_TABS.find((t) => t.id === activeSubTab) || SUB_TABS[0];

  return (
    <section className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6 space-y-6">
      {/* Top Section Header + Speech Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <BookOpenCheck className="h-7 w-7 text-blue-600 dark:text-sky-400 shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              قسم القواعد والمصطلحات
            </h1>
          </div>
          <p className="mt-2 text-base font-bold text-slate-800 dark:text-slate-200 max-w-2xl leading-relaxed">
            {activeSubMeta.description}
          </p>
        </div>

        {/* Audio Dialect & Speed Bar */}
        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <div
            role="group"
            aria-label="لهجة النطق"
            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 p-0.5 text-xs sm:text-sm"
          >
            <button
              type="button"
              onClick={() => setDialect('us')}
              className={`rounded-md px-3 py-1.5 font-bold whitespace-nowrap transition-colors cursor-pointer ${
                dialect === 'us'
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-sky-400 shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              أمريكي US
            </button>
            <button
              type="button"
              onClick={() => setDialect('uk')}
              className={`rounded-md px-3 py-1.5 font-bold whitespace-nowrap transition-colors cursor-pointer ${
                dialect === 'uk'
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-sky-400 shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              بريطاني UK
            </button>
          </div>

          <div
            role="group"
            aria-label="سرعة النطق"
            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 p-0.5 text-xs sm:text-sm"
          >
            <button
              type="button"
              onClick={() => setSpeechRate(0.75)}
              className={`rounded-md px-3 py-1.5 font-bold whitespace-nowrap transition-colors cursor-pointer ${
                speechRate < 0.9
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-sky-400 shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              نطق بطيء
            </button>
            <button
              type="button"
              onClick={() => setSpeechRate(1.0)}
              className={`rounded-md px-3 py-1.5 font-bold whitespace-nowrap transition-colors cursor-pointer ${
                speechRate >= 0.9
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-sky-400 shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              سرعة عادية
            </button>
          </div>

          {speakingId && (
            <button
              type="button"
              onClick={() => {
                stopCurrentSpeech();
                setSpeakingId(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 text-xs sm:text-sm font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>إيقاف الصوت</span>
            </button>
          )}
        </div>
      </div>

      {/* Main 4 Harmonious Colored Grammar Section Tabs */}
      <div className="space-y-3">
        <div
          role="tablist"
          aria-label="أقسام القواعد"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 p-2.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'idioms'}
            onClick={() => setActiveSubTab('idioms')}
            className={`flex items-center justify-center gap-2 rounded-xl border px-3.5 py-3 text-sm sm:text-base font-extrabold whitespace-nowrap transition-all cursor-pointer ${
              activeSubTab === 'idioms'
                ? 'border-blue-800 bg-gradient-to-b from-blue-500 to-blue-600 text-white shadow-[0_4px_0_#1d4ed8] -translate-y-0.5'
                : 'border-blue-300 dark:border-sky-800/80 bg-blue-50 dark:bg-sky-950/40 text-blue-950 dark:text-sky-200 shadow-[0_2px_0_#bfdbfe] dark:shadow-none hover:bg-blue-100 dark:hover:bg-sky-900/50'
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>المصطلحات ({allIdioms.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'tenses'}
            onClick={() => setActiveSubTab('tenses')}
            className={`flex items-center justify-center gap-2 rounded-xl border px-3.5 py-3 text-sm sm:text-base font-extrabold whitespace-nowrap transition-all cursor-pointer ${
              activeSubTab === 'tenses'
                ? 'border-indigo-800 bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-[0_4px_0_#4338ca] -translate-y-0.5'
                : 'border-indigo-300 dark:border-indigo-800/80 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-200 shadow-[0_2px_0_#c7d2fe] dark:shadow-none hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
            }`}
          >
            <Clock className="h-4 w-4 shrink-0" />
            <span>الأزمنة الإنكليزية ({ENGLISH_TENSES_LIST.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'other_grammar'}
            onClick={() => setActiveSubTab('other_grammar')}
            className={`flex items-center justify-center gap-2 rounded-xl border px-3.5 py-3 text-sm sm:text-base font-extrabold whitespace-nowrap transition-all cursor-pointer ${
              activeSubTab === 'other_grammar'
                ? 'border-emerald-800 bg-gradient-to-b from-emerald-500 to-emerald-600 text-white shadow-[0_4px_0_#047857] -translate-y-0.5'
                : 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200 shadow-[0_2px_0_#a7f3d0] dark:shadow-none hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
            }`}
          >
            <Layers className="h-4 w-4 shrink-0" />
            <span>قواعد أخرى ({OTHER_GRAMMAR_LESSONS.length + REGULAR_VERBS_LIST.length + IRREGULAR_VERBS_LIST.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'extra'}
            onClick={() => setActiveSubTab('extra')}
            className={`flex items-center justify-center gap-2 rounded-xl border px-3.5 py-3 text-sm sm:text-base font-extrabold whitespace-nowrap transition-all cursor-pointer ${
              activeSubTab === 'extra'
                ? 'border-amber-700 bg-gradient-to-b from-amber-500 to-amber-600 text-white shadow-[0_4px_0_#b45309] -translate-y-0.5'
                : 'border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 shadow-[0_2px_0_#fde68a] dark:shadow-none hover:bg-amber-100 dark:hover:bg-amber-900/50'
            }`}
          >
            <Palette className="h-4 w-4 shrink-0" />
            <span>أخرى (المعاكسات والمرادفات)</span>
          </button>
        </div>

        {/* Semantic Color Key Bar */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs sm:text-sm font-extrabold">
          <span className="text-slate-700 dark:text-slate-300">دليل الألوان:</span>
          <span className="inline-flex items-center gap-1.5 text-black dark:text-white">
            <span className="h-3 w-3 rounded-xs bg-black dark:bg-white inline-block shrink-0" />
            الكلمة أو الجملة
          </span>
          <span className="inline-flex items-center gap-1.5 text-blue-700 dark:text-sky-300">
            <span className="h-3 w-3 rounded-xs bg-blue-600 dark:bg-sky-400 inline-block shrink-0" />
            المعنى
          </span>
          <span className="inline-flex items-center gap-1.5 text-violet-800 dark:text-violet-300">
            <span className="h-3 w-3 rounded-xs bg-violet-600 dark:bg-violet-400 inline-block shrink-0" />
            الشرح والقاعدة
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
            <span className="h-3 w-3 rounded-xs bg-emerald-600 dark:bg-emerald-400 inline-block shrink-0" />
            المثال التطبيقي
          </span>
        </div>
      </div>

      {/* TAB 1: IDIOMS & IMPORTANT EXPRESSIONS + USER ADD */}
      {activeSubTab === 'idioms' && (
        <div className="space-y-5">
          {/* Search, Category Filter & Add Custom Idiom Button */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 p-1.5">
              {IDIOM_CATEGORY_TABS.map((cat) => {
                const palette = IDIOM_BRANCH_COLORS[cat.id];
                const active = idiomCategory === cat.id;
                const count = idiomCategoryCounts[cat.id] ?? 0;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setIdiomCategory(cat.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      active ? palette.active : palette.idle
                    }`}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={idiomSearch}
                  onChange={(e) => setIdiomSearch(e.target.value)}
                  placeholder="ابحث عن مصطلح أو معنى أو مثال..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setAddFormError(null);
                  setAddFormSuccess(null);
                  setShowAddIdiomForm((prev) => !prev);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  showAddIdiomForm
                    ? 'border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                    : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                }`}
              >
                {showAddIdiomForm ? (
                  <>
                    <X className="h-4 w-4" />
                    <span>إغلاق النموذج</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    <span>إضافة مصطلح جديد</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Inline Custom Idiom Creation Form */}
          {showAddIdiomForm && (
            <form
              onSubmit={handleAddCustomIdiom}
              className="rounded-2xl border border-blue-200 dark:border-sky-800/80 bg-blue-50/40 dark:bg-sky-950/20 p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 border-b border-blue-200/60 dark:border-sky-900/60 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    إضافة مصطلح غير موجود
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    أضف أي مصطلح أو تعبير إنجليزي جديد غير متوفر في القائمة مع معناه ونطقه ومثاله.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="custom-idiom-phrase"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    المصطلح بالإنجليزية <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="custom-idiom-phrase"
                    type="text"
                    dir="ltr"
                    value={newPhrase}
                    onChange={(e) => setNewPhrase(e.target.value)}
                    placeholder="e.g. Hit the books"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-en text-left text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="custom-idiom-meaning"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    المعنى بالعربية <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="custom-idiom-meaning"
                    type="text"
                    value={newMeaningAr}
                    onChange={(e) => setNewMeaningAr(e.target.value)}
                    placeholder="مثال: يدرس بجد واجتهاد"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="custom-idiom-category"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    الفئة
                  </label>
                  <select
                    id="custom-idiom-category"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as IdiomCategory)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                  >
                    <option value="daily">مصطلحات يومية</option>
                    <option value="work">العمل والنجاح</option>
                    <option value="communication">التواصل والمشاعر</option>
                    <option value="phrasal">الأفعال المركبة</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="custom-idiom-level"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      المستوى
                    </label>
                    <select
                      id="custom-idiom-level"
                      value={newLevel}
                      onChange={(e) => setNewLevel(e.target.value as DifficultyLevel)}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                    >
                      <option value="beginner">مبتدئ</option>
                      <option value="intermediate">متوسط</option>
                      <option value="advanced">متقدم</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="custom-idiom-phonetic"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      النطق الصوتي (اختياري)
                    </label>
                    <input
                      id="custom-idiom-phonetic"
                      type="text"
                      dir="ltr"
                      value={newPhonetic}
                      onChange={(e) => setNewPhonetic(e.target.value)}
                      placeholder="/hɪt ðə bʊks/"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-mono text-left text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="custom-idiom-ex-en"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    مثال بالإنجليزية (اختياري)
                  </label>
                  <input
                    id="custom-idiom-ex-en"
                    type="text"
                    dir="ltr"
                    value={newExampleEn}
                    onChange={(e) => setNewExampleEn(e.target.value)}
                    placeholder="I have an exam tomorrow, so I need to hit the books."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-en text-left text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="custom-idiom-ex-ar"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    ترجمة المثال بالعربية (اختياري)
                  </label>
                  <input
                    id="custom-idiom-ex-ar"
                    type="text"
                    value={newExampleAr}
                    onChange={(e) => setNewExampleAr(e.target.value)}
                    placeholder="لدي اختبار غداً، لذلك أحتاج للدراسة بجد."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {onSaveWords && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoSaveToVocab}
                    onChange={(e) => setAlsoSaveToVocab(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>حفظ هذا المصطلح أيضاً في قائمة مفرداتي</span>
                </label>
              )}

              {addFormError && (
                <p className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  {addFormError}
                </p>
              )}
              {addFormSuccess && (
                <p className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {addFormSuccess}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddIdiomForm(false)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2 text-xs sm:text-sm font-bold text-white cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>حفظ المصطلح</span>
                </button>
              </div>
            </form>
          )}

          {filteredIdioms.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                لم يتم العثور على مصطلح مطابق في القائمة الحالية.
              </p>
              {idiomSearch.trim() && (
                <button
                  type="button"
                  onClick={() => openAddIdiomFormWithPhrase(idiomSearch.trim())}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs sm:text-sm font-bold text-white cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>إضافة «{idiomSearch.trim()}» كمصطلح جديد</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredIdioms.map((item) => {
                const isPhraseSpeaking = speakingId === `idiom-${item.id}`;
                const isExampleSpeaking = speakingId === `idiom-ex-${item.id}`;
                const alreadyInList =
                  justSavedIds.has(item.id) ||
                  Boolean(existingWordsLower?.has(item.phrase.trim().toLowerCase()));
                const branchStyle = TOPIC_THEME_STYLES[IDIOM_CATEGORY_THEME_MAP[item.category]];

                return (
                  <article
                    key={item.id}
                    className={`overflow-hidden rounded-2xl border bg-white dark:bg-slate-900 flex flex-col justify-between transition-colors ${
                      item.isCustom ? 'border-blue-300 dark:border-sky-700' : branchStyle.cardBorder
                    }`}
                  >
                    <div>
                      {/* Colored Branch Header Strip */}
                      <div className={`px-5 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm ${branchStyle.headerBg}`}>
                        <div className="flex flex-wrap items-center gap-1.5 font-bold">
                          <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 font-mono text-xs font-extrabold tabular-nums ${branchStyle.badge}`}>
                            {String(item.order).padStart(2, '0')}
                          </span>
                          <span className={branchStyle.titleText}>{item.categoryLabelAr}</span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="text-slate-700 dark:text-slate-300">{LEVEL_ARABIC_LABELS[item.level]}</span>
                          {item.isCustom && (
                            <>
                              <span aria-hidden="true" className="text-slate-400">·</span>
                              <span className="font-extrabold text-blue-700 dark:text-sky-300">
                                مضاف بواسطتك
                              </span>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.isCustom && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomIdiom(item.id)}
                              title="حذف هذا المصطلح"
                              aria-label={`حذف ${item.phrase}`}
                              className="inline-flex items-center justify-center rounded-lg border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {onSaveWords && (
                            <button
                              type="button"
                              disabled={alreadyInList}
                              onClick={() => handleSaveIdiomToDeck(item)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                                alreadyInList
                                  ? 'text-emerald-800 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-950/40 cursor-default'
                                  : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {alreadyInList ? (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  <span>في مفرداتي</span>
                                </>
                              ) : (
                                <>
                                  <BookmarkPlus className="h-3.5 w-3.5" />
                                  <span>حفظ</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="p-5 space-y-3.5">
                        {/* English Phrase (Black) + Phonetic + Audio */}
                        <div className="flex items-start justify-between gap-3">
                          <div dir="ltr" className="text-left min-w-0">
                            <h2 className="font-en text-xl sm:text-2xl font-extrabold text-black dark:text-white tracking-tight">
                              {item.phrase}
                            </h2>
                            {item.phonetic && (
                              <p className="mt-0.5 font-mono text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400">
                                {item.phonetic}
                              </p>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleSpeak(`idiom-${item.id}`, item.phrase)}
                            aria-label={`نطق المصطلح ${item.phrase}`}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                              isPhraseSpeaking
                                ? 'bg-blue-600 text-white'
                                : 'border border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/30 text-blue-800 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/50'
                            }`}
                          >
                            <Volume2 className="h-4 w-4" />
                            <span>{isPhraseSpeaking ? 'إيقاف' : 'نطق'}</span>
                          </button>
                        </div>

                        {/* Arabic Meaning (Blue) */}
                        <div className="rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-3.5 py-2.5">
                          <p className="text-base sm:text-lg font-extrabold text-blue-800 dark:text-sky-300 leading-relaxed">
                            <span className="text-blue-600 dark:text-sky-400 text-xs sm:text-sm font-extrabold ms-1.5">
                              المعنى:
                            </span>{' '}
                            {item.meaningAr}
                          </p>
                        </div>

                        {/* Explanation / Literal Note (Violet) */}
                        {item.literalNoteAr && (
                          <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5">
                            <p className="text-sm sm:text-base font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                              <span className="text-violet-700 dark:text-violet-300 text-xs sm:text-sm font-extrabold">
                                الشرح:
                              </span>{' '}
                              {item.literalNoteAr}
                            </p>
                          </div>
                        )}

                        {/* Example Section (Green container + Black English sentence + Green Arabic meaning) */}
                        <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 space-y-2">
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex-1 min-w-0 space-y-1">
                              <span className="block text-xs sm:text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
                                المثال:
                              </span>
                              <p
                                dir="ltr"
                                className="font-en text-sm sm:text-base font-bold text-black dark:text-white text-left leading-relaxed"
                              >
                                {item.exampleEn}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSpeak(`idiom-ex-${item.id}`, item.exampleEn)}
                              aria-label="نطق المثال"
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                                isExampleSpeaking
                                  ? 'bg-emerald-600 text-white'
                                  : 'border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                              }`}
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              <span>نطق المثال</span>
                            </button>
                          </div>
                          <p className="text-sm sm:text-base font-bold text-emerald-800 dark:text-emerald-300 leading-relaxed">
                            {item.exampleAr}
                          </p>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ALL 12 ENGLISH TENSES IN SEQUENCE */}
      {activeSubTab === 'tenses' && (
        <div className="space-y-5">
          {/* Group Filter + Display Mode */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 p-1.5">
              {TENSE_GROUP_TABS.map((grp) => (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => {
                    setTenseGroup(grp.id);
                    setSelectedTenseId(null);
                  }}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    tenseGroup === grp.id ? grp.activeClass : grp.idleClass
                  }`}
                >
                  {grp.label}
                </button>
              ))}
            </div>

            {selectedTenseId && (
              <button
                type="button"
                onClick={() => setSelectedTenseId(null)}
                className="rounded-lg border border-blue-200 dark:border-sky-800 bg-blue-50/70 dark:bg-sky-950/30 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
              >
                عرض جميع الأزمنة بالتسلسل
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-6 items-start">
            {/* Sequential Index Sidebar */}
            <aside className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1 lg:sticky lg:top-20">
              <div className="flex items-center justify-between px-2 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 border-b border-slate-100 dark:border-slate-800 mb-1">
                <span>فهرس الأزمنة المتسلسل</span>
                <button
                  type="button"
                  onClick={() => setSelectedTenseId(null)}
                  className="text-blue-700 dark:text-sky-400 hover:underline font-semibold cursor-pointer"
                >
                  عرض الكل
                </button>
              </div>
              <div className="space-y-1.5 max-h-[65vh] overflow-y-auto">
                {filteredTenses.map((tense) => {
                  const isFocused = selectedTenseId === tense.id;
                  const tStyle = TOPIC_THEME_STYLES[TENSE_GROUP_THEME_MAP[tense.group]];
                  return (
                    <button
                      key={tense.id}
                      type="button"
                      onClick={() =>
                        setSelectedTenseId((prev) => (prev === tense.id ? null : tense.id))
                      }
                      className={`w-full text-start rounded-xl border px-3 py-2.5 transition-colors cursor-pointer flex items-start gap-2.5 ${
                        isFocused
                          ? `${tStyle.headerBg} ${tStyle.cardBorder} font-extrabold`
                          : 'border-transparent text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 font-mono text-xs font-extrabold tabular-nums shrink-0 ${tStyle.badge}`}>
                        {String(tense.order).padStart(2, '0')}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-extrabold truncate text-blue-800 dark:text-sky-300">
                          {tense.nameAr}
                        </span>
                        <span
                          dir="ltr"
                          className="block font-en text-xs font-bold text-black dark:text-white truncate text-left"
                        >
                          {tense.nameEn}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Ordered Tenses Cards */}
            <div className="space-y-5">
              {visibleTenses.map((tense) => {
                const tStyle = TOPIC_THEME_STYLES[TENSE_GROUP_THEME_MAP[tense.group]];
                return (
                <article
                  key={tense.id}
                  className={`overflow-hidden rounded-2xl border bg-white dark:bg-slate-900 ${tStyle.cardBorder}`}
                >
                  {/* Colored Header */}
                  <div className={`px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${tStyle.headerBg}`}>
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2">
                        <span className={`inline-flex h-6 items-center rounded-md px-2 font-mono text-xs font-extrabold tabular-nums ${tStyle.badge}`}>
                          {String(tense.order).padStart(2, '0')} / 12
                        </span>
                        <span className={tStyle.titleText}>{tense.groupLabelAr}</span>
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                        <h2 className="text-xl sm:text-2xl font-extrabold text-blue-800 dark:text-sky-300">
                          {tense.nameAr}
                        </h2>
                        <span
                          dir="ltr"
                          className="font-en text-base sm:text-lg font-extrabold text-black dark:text-white"
                        >
                          {tense.nameEn}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSpeak(`tense-name-${tense.id}`, tense.nameEn)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-bold self-start sm:self-auto whitespace-nowrap cursor-pointer ${
                        speakingId === `tense-name-${tense.id}`
                          ? 'bg-blue-600 text-white'
                          : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Volume2 className="h-4 w-4" />
                      <span>نطق اسم الزمن</span>
                    </button>
                  </div>

                  <div className="p-5 sm:p-6 space-y-5">
                    {/* Usage Explanation (Violet) */}
                    <div className="rounded-xl border border-violet-200/90 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 p-4 space-y-1">
                      <span className="block text-xs sm:text-sm font-extrabold text-violet-800 dark:text-violet-300">
                        الشرح والاستخدام:
                      </span>
                      <p className="text-base sm:text-[17px] font-bold text-violet-950 dark:text-violet-100 leading-relaxed">
                        {tense.usageAr}
                      </p>
                    </div>

                    {/* 3 Formulas: Affirmative, Negative, Question */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/20 p-3.5">
                        <p className="text-xs sm:text-sm font-extrabold text-emerald-800 dark:text-emerald-300 mb-1">
                          صيغة الإثبات
                        </p>
                        <p
                          dir="ltr"
                          className="font-mono text-xs sm:text-sm font-bold text-black dark:text-white text-left break-words leading-relaxed"
                        >
                          {tense.affirmativeFormula}
                        </p>
                      </div>
                      <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/60 dark:bg-rose-950/20 p-3.5">
                        <p className="text-xs sm:text-sm font-extrabold text-rose-800 dark:text-rose-300 mb-1">
                          صيغة النفي
                        </p>
                        <p
                          dir="ltr"
                          className="font-mono text-xs sm:text-sm font-bold text-black dark:text-white text-left break-words leading-relaxed"
                        >
                          {tense.negativeFormula}
                        </p>
                      </div>
                      <div className="rounded-xl border border-blue-200 dark:border-sky-800/70 bg-blue-50/60 dark:bg-sky-950/20 p-3.5">
                        <p className="text-xs sm:text-sm font-extrabold text-blue-800 dark:text-sky-300 mb-1">
                          صيغة السؤال
                        </p>
                        <p
                          dir="ltr"
                          className="font-mono text-xs sm:text-sm font-bold text-black dark:text-white text-left break-words leading-relaxed"
                        >
                          {tense.questionFormula}
                        </p>
                      </div>
                    </div>

                    {/* Keywords */}
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 px-3.5 py-2.5">
                      <span className="font-extrabold text-violet-800 dark:text-violet-300">
                        الكلمات الدالة:
                      </span>
                      <span dir="ltr" className="font-mono font-bold text-black dark:text-white">
                        {tense.keywords.join(' · ')}
                      </span>
                    </div>

                    {/* Examples List (Green Highlight) */}
                    <div className="space-y-2.5 pt-1">
                      <h3 className="text-sm sm:text-base font-extrabold text-emerald-800 dark:text-emerald-300">
                        أمثلة تطبيقية مع النطق:
                      </h3>
                      <div className="divide-y divide-emerald-200/70 dark:divide-emerald-900/50 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/20">
                        {tense.examples.map((ex, idx) => {
                          const exAudioId = `tense-ex-${tense.id}-${idx}`;
                          const isPlaying = speakingId === exAudioId;
                          return (
                            <div
                              key={exAudioId}
                              className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="space-y-1.5 flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-sm sm:text-base">
                                  <span
                                    className={`font-extrabold ${
                                      ex.formLabelAr === 'إثبات'
                                        ? 'text-emerald-800 dark:text-emerald-300'
                                        : ex.formLabelAr === 'نفي'
                                          ? 'text-rose-700 dark:text-rose-400'
                                          : 'text-blue-700 dark:text-sky-400'
                                    }`}
                                  >
                                    {ex.formLabelAr}
                                  </span>
                                  <span aria-hidden="true" className="text-emerald-400 dark:text-emerald-700">
                                    ·
                                  </span>
                                  <span className="font-bold text-emerald-800 dark:text-emerald-300">
                                    {ex.ar}
                                  </span>
                                </div>
                                <p
                                  dir="ltr"
                                  className="font-en text-base sm:text-lg font-extrabold text-black dark:text-white text-left"
                                >
                                  {ex.en}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleSpeak(exAudioId, ex.en)}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-bold self-start sm:self-center whitespace-nowrap shrink-0 cursor-pointer ${
                                  isPlaying
                                    ? 'bg-emerald-600 text-white'
                                    : 'border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                                }`}
                              >
                                <Volume2 className="h-3.5 w-3.5" />
                                <span>{isPlaying ? 'إيقاف' : 'نطق'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {tense.noteAr && (
                      <p className="rounded-xl border border-amber-200/90 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 text-sm sm:text-base font-bold text-amber-950 dark:text-amber-200 leading-relaxed">
                        <strong className="font-extrabold">ملاحظة مهمة:</strong> {tense.noteAr}
                      </p>
                    )}
                  </div>
                </article>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: OTHER ESSENTIAL GRAMMAR TOPICS + REGULAR/IRREGULAR VERBS + VERB CONJUGATIONS */}
      {activeSubTab === 'other_grammar' && (
        <div className="space-y-6">
          {/* Colored, Organized Branch Buttons inside Other Grammar */}
          <div
            role="tablist"
            aria-label="فروع قواعد أخرى"
            className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/85 p-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={otherGrammarBranch === 'lessons'}
              onClick={() => setOtherGrammarBranch('lessons')}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3.5 py-3 text-sm sm:text-base font-extrabold whitespace-nowrap transition-all cursor-pointer ${
                otherGrammarBranch === 'lessons'
                  ? 'border-emerald-800 bg-gradient-to-b from-emerald-500 to-emerald-600 text-white shadow-[0_3px_0_#047857] -translate-y-0.5'
                  : 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200 hover:bg-emerald-100/80'
              }`}
            >
              <Layers className="h-4 w-4 shrink-0" />
              <span>دروس القواعد ({OTHER_GRAMMAR_LESSONS.length})</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={otherGrammarBranch === 'verbs'}
              onClick={() => setOtherGrammarBranch('verbs')}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3.5 py-3 text-sm sm:text-base font-extrabold whitespace-nowrap transition-all cursor-pointer ${
                otherGrammarBranch === 'verbs'
                  ? 'border-blue-800 bg-gradient-to-b from-blue-500 to-blue-600 text-white shadow-[0_3px_0_#1d4ed8] -translate-y-0.5'
                  : 'border-blue-300 dark:border-sky-800/80 bg-blue-50 dark:bg-sky-950/40 text-blue-950 dark:text-sky-200 hover:bg-blue-100/80'
              }`}
            >
              <GitBranch className="h-4 w-4 shrink-0" />
              <span>الأفعال القياسية والغير قياسية ({REGULAR_VERBS_LIST.length + IRREGULAR_VERBS_LIST.length})</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={otherGrammarBranch === 'conjugations'}
              onClick={() => setOtherGrammarBranch('conjugations')}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3.5 py-3 text-sm sm:text-base font-extrabold whitespace-nowrap transition-all cursor-pointer ${
                otherGrammarBranch === 'conjugations'
                  ? 'border-violet-800 bg-gradient-to-b from-violet-500 to-violet-600 text-white shadow-[0_3px_0_#6d28d9] -translate-y-0.5'
                  : 'border-violet-300 dark:border-violet-800/80 bg-violet-50 dark:bg-violet-950/40 text-violet-950 dark:text-violet-200 hover:bg-violet-100/80'
              }`}
            >
              <ListOrdered className="h-4 w-4 shrink-0" />
              <span>تصاريف الأفعال كلها ({ORDERED_TENSE_CONJUGATIONS.length})</span>
            </button>
          </div>

          {otherGrammarBranch === 'lessons' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={grammarSearch}
                    onChange={(e) => {
                      setGrammarSearch(e.target.value);
                      setSelectedRuleId(null);
                    }}
                    placeholder="ابحث عن قاعدة (التنكير، التفضيل، الجمع...)"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                  />
                </div>

            {selectedRuleId && (
              <button
                type="button"
                onClick={() => setSelectedRuleId(null)}
                className="rounded-lg border border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/30 px-3.5 py-2 text-xs sm:text-sm font-bold text-blue-800 dark:text-sky-300 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
              >
                عرض جميع القواعد بالتسلسل
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-6 items-start">
            {/* Sequential Rule Index */}
            <aside className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5 lg:sticky lg:top-20">
              <div className="flex items-center justify-between px-2 py-2 text-sm font-extrabold text-slate-800 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800 mb-1">
                <span>فهرس القواعد النحوية</span>
                <button
                  type="button"
                  onClick={() => setSelectedRuleId(null)}
                  className="text-blue-700 dark:text-sky-400 hover:underline font-bold cursor-pointer text-xs sm:text-sm"
                >
                  عرض الكل
                </button>
              </div>
              <div className="space-y-1.5 max-h-[65vh] overflow-y-auto">
                {filteredGrammarRules.map((rule) => {
                  const isFocused = selectedRuleId === rule.id;
                  const rTheme = TOPIC_THEME_STYLES[RULE_THEME_CYCLE[(rule.order - 1) % RULE_THEME_CYCLE.length]];
                  return (
                    <button
                      key={rule.id}
                      type="button"
                      onClick={() =>
                        setSelectedRuleId((prev) => (prev === rule.id ? null : rule.id))
                      }
                      className={`w-full text-start rounded-xl border px-3 py-2.5 transition-colors cursor-pointer flex items-start gap-2.5 ${
                        isFocused
                          ? `${rTheme.headerBg} ${rTheme.cardBorder} font-extrabold`
                          : 'border-transparent text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 font-mono text-xs font-extrabold tabular-nums shrink-0 ${rTheme.badge}`}>
                        {String(rule.order).padStart(2, '0')}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-extrabold truncate text-blue-800 dark:text-sky-300">
                          {rule.titleAr}
                        </span>
                        <span
                          dir="ltr"
                          className="block font-en text-xs font-bold text-black dark:text-white truncate text-left"
                        >
                          {rule.titleEn}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Rules Content */}
            <div className="space-y-5">
              {visibleGrammarRules.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-base font-bold text-slate-600 dark:text-slate-400">
                  لم يتم العثور على قواعد مطابقة لبحثك.
                </div>
              ) : (
                visibleGrammarRules.map((rule) => {
                  const rTheme = TOPIC_THEME_STYLES[RULE_THEME_CYCLE[(rule.order - 1) % RULE_THEME_CYCLE.length]];
                  return (
                  <article
                    key={rule.id}
                    className={`overflow-hidden rounded-2xl border bg-white dark:bg-slate-900 ${rTheme.cardBorder}`}
                  >
                    {/* Colored Header */}
                    <div className={`px-5 sm:px-6 py-4 ${rTheme.headerBg}`}>
                      <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2">
                        <span className={`inline-flex h-6 items-center rounded-md px-2 font-mono text-xs font-extrabold tabular-nums ${rTheme.badge}`}>
                          {String(rule.order).padStart(2, '0')} / {OTHER_GRAMMAR_LESSONS.length}
                        </span>
                        <span className={rTheme.titleText}>{rule.categoryAr}</span>
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                        <h2 className="text-xl sm:text-2xl font-extrabold text-blue-800 dark:text-sky-300">
                          {rule.titleAr}
                        </h2>
                        <span
                          dir="ltr"
                          className="font-en text-base sm:text-lg font-extrabold text-black dark:text-white"
                        >
                          {rule.titleEn}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 sm:p-6 space-y-5">
                      {/* Summary & Key Points (Violet Explanation Box) */}
                      <div className="rounded-xl border border-violet-200/90 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 p-4 space-y-3">
                        <div>
                          <span className="block text-xs sm:text-sm font-extrabold text-violet-800 dark:text-violet-300 mb-1">
                            الشرح وخلاصة القاعدة:
                          </span>
                          <p className="text-base sm:text-[17px] font-bold text-violet-950 dark:text-violet-100 leading-relaxed">
                            {rule.summaryAr}
                          </p>
                        </div>

                        <ol className="space-y-2 pt-2 border-t border-violet-200/70 dark:border-violet-800/60 text-sm sm:text-base font-bold text-violet-950 dark:text-violet-100 leading-relaxed">
                          {rule.keyPointsAr.map((pt, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="font-mono text-xs sm:text-sm font-extrabold text-violet-700 dark:text-violet-300 tabular-nums mt-0.5 shrink-0">
                                {idx + 1}.
                              </span>
                              <span>{pt}</span>
                            </li>
                          ))}
                        </ol>
                      </div>

                      {/* Structured Comparison / Usage Rows */}
                      <div className="overflow-hidden rounded-xl border border-emerald-200 dark:border-emerald-800/70 divide-y divide-emerald-200/70 dark:divide-emerald-900/50 bg-emerald-50/45 dark:bg-emerald-950/15">
                        {rule.rows.map((row, rIdx) => {
                          const rowAudioId = `grammar-row-${rule.id}-${rIdx}`;
                          const isPlaying = speakingId === rowAudioId;
                          return (
                            <div
                              key={rowAudioId}
                              className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                            >
                              <div className="space-y-2 flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-sm sm:text-base">
                                  <span className="font-extrabold text-blue-800 dark:text-sky-300">
                                    {row.label}
                                  </span>
                                  <span aria-hidden="true" className="text-slate-400">
                                    ·
                                  </span>
                                  <span className="font-bold text-blue-700 dark:text-sky-400">
                                    {row.usageAr}
                                  </span>
                                </div>
                                <p
                                  dir="ltr"
                                  className="font-en text-base sm:text-lg font-extrabold text-black dark:text-white text-left"
                                >
                                  {row.exampleEn}
                                </p>
                                <p className="rounded-lg bg-emerald-100/75 dark:bg-emerald-950/40 px-3 py-1.5 text-sm sm:text-base font-bold text-emerald-900 dark:text-emerald-300 inline-block">
                                  <span className="text-xs font-extrabold ms-1">المثال:</span> {row.exampleAr}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleSpeak(rowAudioId, row.exampleEn)}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-bold self-start md:self-center whitespace-nowrap shrink-0 cursor-pointer ${
                                  isPlaying
                                    ? 'bg-emerald-600 text-white'
                                    : 'border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                                }`}
                              >
                                <Volume2 className="h-4 w-4" />
                                <span>{isPlaying ? 'إيقاف' : 'نطق المثال'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      {/* Common Mistake Callout */}
                      {rule.mistake && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 p-4 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm sm:text-base">
                            <div className="flex items-start gap-2 text-rose-700 dark:text-rose-400">
                              <XCircle className="h-4 w-4 shrink-0 mt-1" />
                              <div dir="ltr" className="text-left">
                                <span className="block font-extrabold text-xs mb-0.5">
                                  خطأ شائع
                                </span>
                                <span className="font-en font-bold line-through">{rule.mistake.wrongEn}</span>
                              </div>
                            </div>
                            <div className="flex items-start justify-between gap-2 text-emerald-800 dark:text-emerald-300">
                              <div className="flex items-start gap-2">
                                <CheckCircle2 className="h-4 w-4 shrink-0 mt-1" />
                                <div dir="ltr" className="text-left">
                                  <span className="block font-extrabold text-xs mb-0.5">
                                    الصحيح
                                  </span>
                                  <span className="font-en font-extrabold text-black dark:text-white">
                                    {rule.mistake.correctEn}
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleSpeak(
                                    `grammar-fix-${rule.id}`,
                                    rule.mistake!.correctEn
                                  )
                                }
                                aria-label="نطق الجملة الصحيحة"
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 cursor-pointer shrink-0"
                              >
                                <Volume2 className="h-3.5 w-3.5" />
                                <span>نطق</span>
                              </button>
                            </div>
                          </div>
                          <p className="text-sm sm:text-base font-bold text-violet-900 dark:text-violet-200 leading-relaxed pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                            <span className="font-extrabold">الشرح:</span> {rule.mistake.reasonAr}
                          </p>
                        </div>
                      )}
                    </div>
                  </article>
                  );
                })
              )}
            </div>
          </div>
          </div>
          )}

          {/* BRANCH 2: ALL REGULAR & IRREGULAR VERBS */}
          {otherGrammarBranch === 'verbs' && (
            <div className="space-y-6">
              {/* Colored Controls: Kind Switcher + Search */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 p-1.5">
                  <button
                    type="button"
                    onClick={() => setVerbKindFilter('all')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      verbKindFilter === 'all'
                        ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                        : 'bg-indigo-50/80 dark:bg-indigo-950/35 text-indigo-900 dark:text-indigo-200 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100'
                    }`}
                  >
                    الكل ({REGULAR_VERBS_LIST.length + IRREGULAR_VERBS_LIST.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setVerbKindFilter('regular')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      verbKindFilter === 'regular'
                        ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                        : 'bg-emerald-50/80 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    الأفعال القياسية ({REGULAR_VERBS_LIST.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setVerbKindFilter('irregular')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      verbKindFilter === 'irregular'
                        ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                        : 'bg-rose-50/80 dark:bg-rose-950/35 text-rose-900 dark:text-rose-200 border-rose-200 dark:border-rose-800 hover:bg-rose-100'
                    }`}
                  >
                    الأفعال غير القياسية ({IRREGULAR_VERBS_LIST.length})
                  </button>
                </div>

                <div className="relative w-full lg:w-80">
                  <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={verbSearch}
                    onChange={(e) => setVerbSearch(e.target.value)}
                    placeholder="ابحث عن فعل بالإنجليزية أو المعنى..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* SECTION A: REGULAR VERBS */}
              {verbKindFilter !== 'irregular' && (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 dark:border-emerald-900/60 pb-3">
                    <div>
                      <h2 className="text-lg sm:text-xl font-extrabold text-emerald-900 dark:text-emerald-200">
                        أولاً: الأفعال القياسية (Regular Verbs)
                      </h2>
                      <p className="text-sm font-bold text-violet-900 dark:text-violet-200 mt-0.5">
                        تلتزم بإضافة (-ed / -d / -ied) في الماضي (V2) والتصريف الثالث (V3) — اضغط على أي صيغة لسماع نطقها
                      </p>
                    </div>
                  </div>

                  {/* 4 Colored Regular Spelling Rule Cards (Clickable Filter) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {REGULAR_VERB_SPELLING_RULES.map((rule) => {
                      const style = TOPIC_THEME_STYLES[rule.theme];
                      const isSelected = regularRuleFilter === rule.id;
                      return (
                        <button
                          key={rule.id}
                          type="button"
                          onClick={() =>
                            setRegularRuleFilter((prev) => (prev === rule.id ? 'all' : rule.id))
                          }
                          className={`text-start rounded-xl border p-4 transition-all cursor-pointer space-y-2 ${
                            isSelected
                              ? `${style.headerBg} ring-2 ring-blue-500`
                              : `bg-white dark:bg-slate-900 ${style.cardBorder} hover:shadow-xs`
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 font-mono text-xs font-extrabold tabular-nums ${style.badge}`}
                            >
                              {rule.order}
                            </span>
                            <span dir="ltr" className="font-mono text-xs font-bold text-black dark:text-white">
                              {rule.titleEn}
                            </span>
                          </div>
                          <h3 className={`text-sm sm:text-base font-extrabold ${style.titleText}`}>
                            {rule.titleAr}
                          </h3>
                          <p className="text-xs sm:text-sm font-bold text-violet-950 dark:text-violet-200 leading-relaxed">
                            {rule.ruleAr}
                          </p>
                          <p dir="ltr" className="font-mono text-xs font-bold text-emerald-800 dark:text-emerald-300 text-left pt-0.5">
                            {rule.examplesEn}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {regularRuleFilter !== 'all' && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setRegularRuleFilter('all')}
                        className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 cursor-pointer"
                      >
                        عرض جميع قواعد الأفعال القياسية ({REGULAR_VERBS_LIST.length})
                      </button>
                    </div>
                  )}

                  {filteredRegularVerbs.length === 0 ? (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
                      لا توجد أفعال قياسية مطابقة لبحثك.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-emerald-200/90 dark:border-emerald-900/60 bg-white dark:bg-slate-900">
                      <table className="w-full text-xs sm:text-sm border-collapse min-w-[760px]">
                        <thead>
                          <tr className="bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200 border-b border-emerald-200 dark:border-emerald-900/60">
                            <th className="px-3 py-3 text-start font-bold">#</th>
                            <th className="px-3 py-3 text-start font-bold">المصدر (V1)</th>
                            <th className="px-3 py-3 text-start font-bold">الماضي (V2)</th>
                            <th className="px-3 py-3 text-start font-bold">التصريف الثالث (V3)</th>
                            <th className="px-3 py-3 text-start font-bold">المستمر (V-ing)</th>
                            <th className="px-3 py-3 text-start font-bold">المعنى والقاعدة</th>
                            <th className="px-3 py-3 text-start font-bold">مثال ونطق</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredRegularVerbs.map((verb) => {
                            const saved =
                              justSavedIds.has(verb.id) ||
                              Boolean(existingWordsLower?.has(verb.v1.toLowerCase()));
                            return (
                              <tr
                                key={verb.id}
                                className="hover:bg-emerald-50/35 dark:hover:bg-emerald-950/15 transition-colors"
                              >
                                <td className="px-3 py-2.5 font-mono text-xs font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                  {String(verb.order).padStart(2, '0')}
                                </td>
                                <td className="px-3 py-2.5">
                                  <button
                                    type="button"
                                    dir="ltr"
                                    onClick={() => handleSpeak(`reg-v1-${verb.id}`, verb.v1)}
                                    className="inline-flex items-center gap-1 font-en text-sm sm:text-base font-extrabold text-black dark:text-white hover:underline cursor-pointer"
                                  >
                                    <span>{verb.v1}</span>
                                    <Volume2 className="h-3.5 w-3.5 text-slate-500" />
                                  </button>
                                </td>
                                <td className="px-3 py-2.5">
                                  <button
                                    type="button"
                                    dir="ltr"
                                    onClick={() => handleSpeak(`reg-v2-${verb.id}`, verb.v2)}
                                    className="inline-flex items-center gap-1 font-en text-sm sm:text-base font-extrabold text-black dark:text-white hover:underline cursor-pointer"
                                  >
                                    <span>{verb.v2}</span>
                                    <Volume2 className="h-3.5 w-3.5 text-slate-500" />
                                  </button>
                                </td>
                                <td className="px-3 py-2.5">
                                  <button
                                    type="button"
                                    dir="ltr"
                                    onClick={() => handleSpeak(`reg-v3-${verb.id}`, verb.v3)}
                                    className="inline-flex items-center gap-1 font-en text-sm sm:text-base font-extrabold text-black dark:text-white hover:underline cursor-pointer"
                                  >
                                    <span>{verb.v3}</span>
                                    <Volume2 className="h-3.5 w-3.5 text-slate-500" />
                                  </button>
                                </td>
                                <td className="px-3 py-2.5 font-mono text-xs sm:text-sm font-bold text-black dark:text-white" dir="ltr">
                                  {verb.vIng}
                                </td>
                                <td className="px-3 py-2.5 space-y-0.5">
                                  <div className="text-sm sm:text-base font-extrabold text-blue-700 dark:text-sky-300">
                                    {verb.meaningAr}
                                  </div>
                                  <div className="text-xs font-bold text-violet-700 dark:text-violet-300">
                                    {verb.ruleLabelAr}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2">
                                    <div className="min-w-0 space-y-0.5">
                                      <p dir="ltr" className="font-en text-xs sm:text-sm font-bold text-black dark:text-white text-left">
                                        {verb.exampleEn}
                                      </p>
                                      <p className="text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300">
                                        {verb.exampleAr}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleSpeak(
                                            `reg-all-${verb.id}`,
                                            `${verb.v1}, ${verb.v2}, ${verb.v3}. ${verb.exampleEn}`
                                          )
                                        }
                                        className="rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 cursor-pointer"
                                      >
                                        <Volume2 className="h-3.5 w-3.5" />
                                      </button>
                                      {onSaveWords && (
                                        <button
                                          type="button"
                                          disabled={saved}
                                          onClick={() => handleSaveVerbCandidate(verb)}
                                          className={`rounded-md px-2 py-1 text-xs font-bold cursor-pointer ${
                                            saved
                                              ? 'text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/40 cursor-default'
                                              : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100'
                                          }`}
                                          aria-label={`حفظ ${verb.v1}`}
                                        >
                                          {saved ? <Check className="h-3.5 w-3.5" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {/* SECTION B: IRREGULAR VERBS */}
              {verbKindFilter !== 'regular' && (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200 dark:border-rose-900/60 pb-3">
                    <div>
                      <h2 className="text-lg sm:text-xl font-extrabold text-rose-900 dark:text-rose-200">
                        ثانياً: الأفعال غير القياسية / الشاذة (Irregular Verbs)
                      </h2>
                      <p className="text-sm font-bold text-violet-900 dark:text-violet-200 mt-0.5">
                        مرتّبة حسب أنماط التحوّل الأربعة (AAA · ABB · ABC · ABA) لسهولة الحفظ مع النطق الفوري
                      </p>
                    </div>
                  </div>

                  {/* 4 Colored Irregular Pattern Filter Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {IRREGULAR_PATTERNS_INFO.map((pat) => {
                      const style = TOPIC_THEME_STYLES[pat.theme];
                      const isSelected = irregularPatternFilter === pat.id;
                      const count = IRREGULAR_VERBS_LIST.filter((v) => v.pattern === pat.id).length;
                      return (
                        <button
                          key={pat.id}
                          type="button"
                          onClick={() =>
                            setIrregularPatternFilter((prev) => (prev === pat.id ? 'all' : pat.id))
                          }
                          className={`text-start rounded-xl border p-4 transition-all cursor-pointer space-y-2 ${
                            isSelected
                              ? `${style.headerBg} ring-2 ring-blue-500`
                              : `bg-white dark:bg-slate-900 ${style.cardBorder} hover:shadow-xs`
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`inline-flex h-6 items-center justify-center rounded-md px-2 font-mono text-xs font-extrabold ${style.badge}`}
                            >
                              {pat.code}
                            </span>
                            <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 tabular-nums">
                              {count} فعلاً
                            </span>
                          </div>
                          <h3 className={`text-sm sm:text-base font-extrabold ${style.titleText}`}>
                            {pat.titleAr}
                          </h3>
                          <p className="text-xs sm:text-sm font-bold text-violet-950 dark:text-violet-200 leading-relaxed">
                            {pat.descriptionAr}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {irregularPatternFilter !== 'all' && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setIrregularPatternFilter('all')}
                        className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-1 text-xs font-bold text-rose-800 dark:text-rose-200 hover:bg-rose-100 cursor-pointer"
                      >
                        عرض جميع أنماط الأفعال غير القياسية ({IRREGULAR_VERBS_LIST.length})
                      </button>
                    </div>
                  )}

                  {filteredIrregularVerbs.length === 0 ? (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
                      لا توجد أفعال غير قياسية مطابقة لبحثك.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-rose-200/90 dark:border-rose-900/60 bg-white dark:bg-slate-900">
                      <table className="w-full text-xs sm:text-sm border-collapse min-w-[760px]">
                        <thead>
                          <tr className="bg-rose-50/90 dark:bg-rose-950/40 text-rose-950 dark:text-rose-200 border-b border-rose-200 dark:border-rose-900/60">
                            <th className="px-3 py-3 text-start font-bold">#</th>
                            <th className="px-3 py-3 text-start font-bold">المصدر (V1)</th>
                            <th className="px-3 py-3 text-start font-bold">الماضي (V2)</th>
                            <th className="px-3 py-3 text-start font-bold">التصريف الثالث (V3)</th>
                            <th className="px-3 py-3 text-start font-bold">النمط</th>
                            <th className="px-3 py-3 text-start font-bold">المعنى</th>
                            <th className="px-3 py-3 text-start font-bold">مثال ونطق</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredIrregularVerbs.map((verb) => {
                            const saved =
                              justSavedIds.has(verb.id) ||
                              Boolean(existingWordsLower?.has(verb.v1.toLowerCase()));
                            return (
                              <tr
                                key={verb.id}
                                className="hover:bg-rose-50/35 dark:hover:bg-rose-950/15 transition-colors"
                              >
                                <td className="px-3 py-2.5 font-mono text-xs font-extrabold text-rose-700 dark:text-rose-400 tabular-nums">
                                  {String(verb.order).padStart(2, '0')}
                                </td>
                                <td className="px-3 py-2.5">
                                  <button
                                    type="button"
                                    dir="ltr"
                                    onClick={() => handleSpeak(`irr-v1-${verb.id}`, verb.v1)}
                                    className="inline-flex items-center gap-1 font-en text-sm sm:text-base font-extrabold text-black dark:text-white hover:underline cursor-pointer"
                                  >
                                    <span>{verb.v1}</span>
                                    <Volume2 className="h-3.5 w-3.5 text-slate-500" />
                                  </button>
                                </td>
                                <td className="px-3 py-2.5">
                                  <button
                                    type="button"
                                    dir="ltr"
                                    onClick={() => handleSpeak(`irr-v2-${verb.id}`, verb.v2)}
                                    className="inline-flex items-center gap-1 font-en text-sm sm:text-base font-extrabold text-black dark:text-white hover:underline cursor-pointer"
                                  >
                                    <span>{verb.v2}</span>
                                    <Volume2 className="h-3.5 w-3.5 text-slate-500" />
                                  </button>
                                </td>
                                <td className="px-3 py-2.5">
                                  <button
                                    type="button"
                                    dir="ltr"
                                    onClick={() => handleSpeak(`irr-v3-${verb.id}`, verb.v3)}
                                    className="inline-flex items-center gap-1 font-en text-sm sm:text-base font-extrabold text-black dark:text-white hover:underline cursor-pointer"
                                  >
                                    <span>{verb.v3}</span>
                                    <Volume2 className="h-3.5 w-3.5 text-slate-500" />
                                  </button>
                                </td>
                                <td className="px-3 py-2.5">
                                  <span className="font-mono text-xs sm:text-sm font-extrabold text-violet-800 dark:text-violet-300">
                                    {verb.pattern}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-sm sm:text-base font-extrabold text-blue-700 dark:text-sky-300">
                                  {verb.meaningAr}
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2">
                                    <div className="min-w-0 space-y-0.5">
                                      <p dir="ltr" className="font-en text-xs sm:text-sm font-bold text-black dark:text-white text-left">
                                        {verb.exampleEn}
                                      </p>
                                      <p className="text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300">
                                        {verb.exampleAr}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleSpeak(
                                            `irr-all-${verb.id}`,
                                            `${verb.v1}, ${verb.v2}, ${verb.v3}. ${verb.exampleEn}`
                                          )
                                        }
                                        className="rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 cursor-pointer"
                                      >
                                        <Volume2 className="h-3.5 w-3.5" />
                                      </button>
                                      {onSaveWords && (
                                        <button
                                          type="button"
                                          disabled={saved}
                                          onClick={() => handleSaveVerbCandidate(verb)}
                                          className={`rounded-md px-2 py-1 text-xs font-bold cursor-pointer ${
                                            saved
                                              ? 'text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/40 cursor-default'
                                              : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100'
                                          }`}
                                          aria-label={`حفظ ${verb.v1}`}
                                        >
                                          {saved ? <Check className="h-3.5 w-3.5" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* BRANCH 3: ORDERED VERB CONJUGATIONS */}
          {otherGrammarBranch === 'conjugations' && (
            <div className="space-y-8">
              {/* Step 1: Five Principal Forms of Any English Verb in Order */}
              <section className="space-y-4">
                <div className="border-b border-violet-200 dark:border-violet-900/60 pb-3">
                  <h2 className="text-lg sm:text-xl font-bold text-violet-900 dark:text-violet-200">
                    1. الأشكال الخمسة الأساسية لتصريف كل فعل بالترتيب
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    تدرّج تصريف الفعل الإنجليزي من المصدر (V1) حتى التصريف الثالث (V3)
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
                  {VERB_PRINCIPAL_PARTS_ORDERED.map((step) => {
                    const style = TOPIC_THEME_STYLES[step.theme];
                    return (
                      <article
                        key={step.code}
                        className={`rounded-2xl border bg-white dark:bg-slate-900 overflow-hidden flex flex-col ${style.cardBorder}`}
                      >
                        <header className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${style.headerBg}`}>
                          <span className={`inline-flex rounded-md px-2 py-0.5 font-mono text-xs font-bold ${style.badge}`}>
                            {step.order}. {step.code}
                          </span>
                          <span dir="ltr" className="font-en text-[11px] font-bold text-slate-700 dark:text-slate-300 truncate">
                            {step.titleEn}
                          </span>
                        </header>
                        <div className="p-4 space-y-2.5 flex-1 flex flex-col justify-between text-xs sm:text-sm">
                          <div className="space-y-2">
                            <h3 className="text-sm sm:text-base font-extrabold text-blue-800 dark:text-sky-300">{step.titleAr}</h3>
                            <p dir="ltr" className="font-mono text-xs font-bold text-black dark:text-white text-left bg-slate-100 dark:bg-slate-800/80 rounded-lg px-2.5 py-1.5">
                              {step.formulaEn}
                            </p>
                            <p className="rounded-lg bg-violet-50/80 dark:bg-violet-950/30 border border-violet-200/70 dark:border-violet-800/60 px-2.5 py-2 text-xs sm:text-sm font-bold text-violet-950 dark:text-violet-100 leading-relaxed">
                              {step.usageAr}
                            </p>
                          </div>
                          <div className="rounded-lg bg-emerald-50/75 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-800/60 p-2.5 space-y-1 text-xs">
                            <p dir="ltr" className="font-en text-black dark:text-white font-bold text-left">
                              <span className="text-emerald-800 dark:text-emerald-300 font-extrabold">Reg:</span> {step.regularSample}
                            </p>
                            <p dir="ltr" className="font-en text-black dark:text-white font-bold text-left">
                              <span className="text-emerald-800 dark:text-emerald-300 font-extrabold">Irr:</span> {step.irregularSample}
                            </p>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* Step 2: Core Auxiliary Verbs Conjugation Matrices (be / have / do) + Modals */}
              <section className="space-y-4">
                <div className="border-b border-blue-200 dark:border-sky-900/60 pb-3">
                  <h2 className="text-lg sm:text-xl font-extrabold text-blue-900 dark:text-sky-200">
                    2. تصريف الأفعال المساعدة الرئيسية مع الضمائر بالترتيب (Be · Have · Do)
                  </h2>
                  <p className="text-sm font-bold text-violet-900 dark:text-violet-200 mt-1">
                    تصريف الضمائر كاملة (I · You / We / They · He / She / It) في كل زمن مع النطق الفوري
                  </p>
                </div>

                <div className="space-y-5">
                  {AUXILIARY_CONJUGATION_TABLES.map((aux) => {
                    const style = TOPIC_THEME_STYLES[aux.theme];
                    return (
                      <article
                        key={aux.id}
                        className={`overflow-hidden rounded-2xl border bg-white dark:bg-slate-900 ${style.cardBorder}`}
                      >
                        <header className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 ${style.headerBg}`}>
                          <div className="flex items-center gap-2.5">
                            <span className={`inline-flex h-7 min-w-7 items-center justify-center rounded-lg px-2 font-mono text-xs font-extrabold ${style.badge}`}>
                              {aux.order}
                            </span>
                            <div>
                              <h3 className={`text-base sm:text-lg font-extrabold ${style.titleText}`}>
                                <span dir="ltr" className="font-en text-black dark:text-white">{aux.verbEn}</span> — {aux.verbAr}
                              </h3>
                              <p className="text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200">{aux.descriptionAr}</p>
                            </div>
                          </div>
                        </header>

                        <div className="overflow-x-auto">
                          <table className="w-full text-xs sm:text-sm border-collapse min-w-[700px]">
                            <thead>
                              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                                <th className="px-4 py-3 text-start font-extrabold">الزمن</th>
                                <th className="px-4 py-3 text-start font-extrabold" dir="ltr">I</th>
                                <th className="px-4 py-3 text-start font-extrabold" dir="ltr">You / We / They</th>
                                <th className="px-4 py-3 text-start font-extrabold" dir="ltr">He / She / It</th>
                                <th className="px-4 py-3 text-start font-extrabold">المثال والنطق</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {aux.rows.map((row, rIdx) => (
                                <tr key={`${aux.id}-${rIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                  <td className="px-4 py-3">
                                    <div className="text-sm sm:text-base font-extrabold text-blue-800 dark:text-sky-300">{row.tenseAr}</div>
                                    <div dir="ltr" className="font-en text-xs font-bold text-black dark:text-white text-left">{row.tenseEn}</div>
                                  </td>
                                  <td dir="ltr" className="px-4 py-3 font-en text-sm sm:text-base font-extrabold text-black dark:text-white text-left">
                                    {row.iForm}
                                  </td>
                                  <td dir="ltr" className="px-4 py-3 font-en text-sm sm:text-base font-extrabold text-black dark:text-white text-left">
                                    {row.youWeTheyForm}
                                  </td>
                                  <td dir="ltr" className="px-4 py-3 font-en text-sm sm:text-base font-extrabold text-black dark:text-white text-left">
                                    {row.heSheItForm}
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2">
                                      <div>
                                        <p dir="ltr" className="font-en text-xs sm:text-sm font-bold text-black dark:text-white text-left">
                                          {row.exampleEn}
                                        </p>
                                        <p className="text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300">{row.exampleAr}</p>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => handleSpeak(`aux-${aux.id}-${rIdx}`, row.exampleEn)}
                                        className="rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 px-2 py-1 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 cursor-pointer shrink-0"
                                        aria-label="نطق المثال"
                                      >
                                        <Volume2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {/* Modal Verbs Quick Conjugation Reference */}
                <article className="overflow-hidden rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-white dark:bg-slate-900">
                  <header className="px-5 py-3.5 bg-amber-50/85 dark:bg-amber-950/35 border-b border-amber-200/70 dark:border-amber-900/60">
                    <h3 className="text-base sm:text-lg font-extrabold text-amber-900 dark:text-amber-200">
                      تصريف الأفعال الناقصة (Modal Verbs) — شكل واحد ثابت مع كل الضمائر + V1
                    </h3>
                  </header>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm border-collapse min-w-[680px]">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                          <th className="px-4 py-3 text-start font-extrabold">الفعل الناقص</th>
                          <th className="px-4 py-3 text-start font-extrabold">المعنى</th>
                          <th className="px-4 py-3 text-start font-extrabold">النفي</th>
                          <th className="px-4 py-3 text-start font-extrabold">الماضي / البديل</th>
                          <th className="px-4 py-3 text-start font-extrabold">المثال والنطق</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {MODAL_CONJUGATION_ROWS.map((m) => (
                          <tr key={m.modal} className="hover:bg-amber-50/30 dark:hover:bg-amber-950/15">
                            <td dir="ltr" className="px-4 py-3 font-en text-sm sm:text-base font-extrabold text-black dark:text-white text-left">
                              {m.modal}
                            </td>
                            <td className="px-4 py-3 text-sm sm:text-base font-extrabold text-blue-700 dark:text-sky-300">{m.meaningAr}</td>
                            <td dir="ltr" className="px-4 py-3 font-mono text-xs sm:text-sm font-bold text-rose-700 dark:text-rose-300 text-left">{m.negative}</td>
                            <td dir="ltr" className="px-4 py-3 font-mono text-xs sm:text-sm font-bold text-violet-800 dark:text-violet-300 text-left">{m.pastOrAlt}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2">
                                <div>
                                  <p dir="ltr" className="font-en text-xs sm:text-sm font-bold text-black dark:text-white text-left">{m.exampleEn}</p>
                                  <p className="text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300">{m.exampleAr}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleSpeak(`modal-${m.modal}`, m.exampleEn)}
                                  className="rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 px-2 py-1 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 cursor-pointer shrink-0"
                                >
                                  <Volume2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              </section>

              {/* Step 3: Complete Ordered 12-Tense Verb Conjugation Showcase (Regular work vs Irregular write) */}
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-200 dark:border-indigo-900/60 pb-3">
                  <div>
                    <h2 className="text-lg sm:text-xl font-extrabold text-indigo-900 dark:text-indigo-200">
                      3. جدول تصاريف الأفعال الكامل عبر الأزمنة الاثني عشر بالترتيب (1–12)
                    </h2>
                    <p className="text-sm font-bold text-violet-900 dark:text-violet-200 mt-1">
                      مقارنة تطبيقية مرتبة بين تصريف فعل قياسي (work) وفعل غير قياسي (write) في الإثبات والنفي والسؤال
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 p-1">
                    {(
                      [
                        { id: 'all', label: 'كل الأزمنة (12)', color: 'bg-indigo-600 text-white' },
                        { id: 'المضارع', label: 'المضارع (1–4)', color: 'bg-blue-600 text-white' },
                        { id: 'الماضي', label: 'الماضي (5–8)', color: 'bg-amber-600 text-white' },
                        { id: 'المستقبل', label: 'المستقبل (9–12)', color: 'bg-emerald-600 text-white' },
                      ] as const
                    ).map((grp) => (
                      <button
                        key={grp.id}
                        type="button"
                        onClick={() => setConjugationTenseFilter(grp.id)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs sm:text-sm font-bold whitespace-nowrap transition-colors cursor-pointer ${
                          conjugationTenseFilter === grp.id
                            ? grp.color
                            : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                        }`}
                      >
                        {grp.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  {filteredConjugationTenses.map((item) => {
                    const style = TOPIC_THEME_STYLES[item.theme];
                    return (
                      <article
                        key={item.order}
                        className={`overflow-hidden rounded-2xl border bg-white dark:bg-slate-900 ${style.cardBorder}`}
                      >
                        <header className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 ${style.headerBg}`}>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className={`inline-flex h-7 min-w-7 items-center justify-center rounded-lg px-2 font-mono text-xs font-extrabold tabular-nums ${style.badge}`}>
                              {String(item.order).padStart(2, '0')}
                            </span>
                            <h3 className="text-base sm:text-lg font-extrabold text-blue-800 dark:text-sky-300">
                              {item.tenseAr}
                            </h3>
                            <span dir="ltr" className="font-en text-sm sm:text-base font-extrabold text-black dark:text-white">
                              {item.tenseEn}
                            </span>
                          </div>
                          <span dir="ltr" className="font-mono text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200">
                            {item.pronounRuleAr}
                          </span>
                        </header>

                        <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-3.5 text-sm">
                          {/* Regular Verb (work) */}
                          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/55 dark:bg-emerald-950/20 p-3.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-extrabold text-emerald-800 dark:text-emerald-300">
                                تصريف فعل قياسي (work)
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleSpeak(
                                    `conj-reg-${item.order}`,
                                    `${item.regularAffirmative}. ${item.regularNegative}. ${item.regularQuestion}`
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 cursor-pointer"
                              >
                                <Volume2 className="h-3.5 w-3.5" />
                                <span>نطق</span>
                              </button>
                            </div>
                            <div className="space-y-1.5 font-en" dir="ltr">
                              <p className="text-left font-bold text-black dark:text-white">
                                <strong className="text-emerald-700 dark:text-emerald-400">+:</strong> {item.regularAffirmative}
                              </p>
                              <p className="text-left font-bold text-black dark:text-white">
                                <strong className="text-rose-700 dark:text-rose-400">-:</strong> {item.regularNegative}
                              </p>
                              <p className="text-left font-bold text-black dark:text-white">
                                <strong className="text-blue-700 dark:text-sky-400">?:</strong> {item.regularQuestion}
                              </p>
                            </div>
                          </div>

                          {/* Irregular Verb (write) */}
                          <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/55 dark:bg-rose-950/20 p-3.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="font-extrabold text-rose-800 dark:text-rose-300">
                                تصريف فعل غير قياسي (write)
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleSpeak(
                                    `conj-irr-${item.order}`,
                                    `${item.irregularAffirmative}. ${item.irregularNegative}. ${item.irregularQuestion}`
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-bold text-rose-800 dark:text-rose-300 hover:bg-rose-50 cursor-pointer"
                              >
                                <Volume2 className="h-3.5 w-3.5" />
                                <span>نطق</span>
                              </button>
                            </div>
                            <div className="space-y-1.5 font-en" dir="ltr">
                              <p className="text-left font-bold text-black dark:text-white">
                                <strong className="text-emerald-700 dark:text-emerald-400">+:</strong> {item.irregularAffirmative}
                              </p>
                              <p className="text-left font-bold text-black dark:text-white">
                                <strong className="text-rose-700 dark:text-rose-400">-:</strong> {item.irregularNegative}
                              </p>
                              <p className="text-left font-bold text-black dark:text-white">
                                <strong className="text-blue-700 dark:text-sky-400">?:</strong> {item.irregularQuestion}
                              </p>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: EXTRA — ALL COLOR-CODED ANTONYMS & SYNONYMS BY SEPARATE TOPIC */}
      {activeSubTab === 'extra' && (
        <div className="space-y-6">
          {/* Controls Bar: Mode Switcher + Topic Filter + Search */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 p-1.5">
              <button
                type="button"
                onClick={() => {
                  setExtraMode('both');
                  setSelectedExtraTopicId('all');
                }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  extraMode === 'both'
                    ? 'border-indigo-700 bg-indigo-600 text-white shadow-xs'
                    : 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/35 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100'
                }`}
              >
                الكل (المعاكسات والمرادفات)
              </button>
              <button
                type="button"
                onClick={() => {
                  setExtraMode('antonyms');
                  setSelectedExtraTopicId('all');
                }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  extraMode === 'antonyms'
                    ? 'border-rose-700 bg-rose-600 text-white shadow-xs'
                    : 'border-rose-200 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/35 text-rose-800 dark:text-rose-200 hover:bg-rose-100'
                }`}
              >
                المعاكسات كلها ({totalAntonymCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setExtraMode('synonyms');
                  setSelectedExtraTopicId('all');
                }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  extraMode === 'synonyms'
                    ? 'border-emerald-700 bg-emerald-600 text-white shadow-xs'
                    : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100'
                }`}
              >
                المرادفات كلها ({totalSynonymClusterCount} مجموعة · {totalSynonymWordCount} كلمة)
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <select
                aria-label="تصفية حسب الموضوع"
                value={selectedExtraTopicId}
                onChange={(e) => setSelectedExtraTopicId(e.target.value)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">عرض كل المواضيع (كل موضوع على حده)</option>
                {extraMode !== 'synonyms' && (
                  <optgroup label="مواضيع المعاكسات">
                    {ENGLISH_ANTONYM_TOPICS.map((t) => (
                      <option key={t.id} value={t.id}>
                        المعاكسات {t.order}: {t.titleAr}
                      </option>
                    ))}
                  </optgroup>
                )}
                {extraMode !== 'antonyms' && (
                  <optgroup label="مواضيع المرادفات">
                    {ENGLISH_SYNONYM_TOPICS.map((t) => (
                      <option key={t.id} value={t.id}>
                        المرادفات {t.order}: {t.titleAr}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>

              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={extraSearch}
                  onChange={(e) => setExtraSearch(e.target.value)}
                  placeholder="ابحث عن كلمة أو ضدها أو مرادفها..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {filteredAntonymTopics.length === 0 && filteredSynonymTopics.length === 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              لم يتم العثور على معاكسات أو مرادفات مطابقة لعبارة البحث الحالية.
            </div>
          )}

          {/* SECTION A: ALL ANTONYMS BY TOPIC (COLOR-CODED) */}
          {filteredAntonymTopics.length > 0 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <ArrowLeftRight className="h-5 w-5 text-blue-600 dark:text-sky-400 shrink-0" />
                  <div>
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-950 dark:text-white">
                      المعاكسات كلها (Antonyms)
                    </h2>
                    <p className="text-sm font-bold text-violet-900 dark:text-violet-200 mt-0.5">
                      الكلمات باللون الأسود ومعانيها بالأزرق، مصنّفة كل موضوع على حده مع النطق الفوري
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/40 px-2.5 py-1 text-blue-800 dark:text-sky-300">
                    الكلمة
                  </span>
                  <span className="text-slate-400">↔</span>
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 px-2.5 py-1 text-rose-800 dark:text-rose-300">
                    العكس
                  </span>
                </div>
              </div>

              <div className="space-y-6">
                {filteredAntonymTopics.map((topic) => {
                  const style = TOPIC_THEME_STYLES[topic.theme];
                  return (
                    <section
                      key={topic.id}
                      className={`overflow-hidden rounded-2xl border bg-white dark:bg-slate-900 ${style.cardBorder}`}
                    >
                      {/* Colored Topic Header */}
                      <header className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${style.headerBg}`}>
                        <div className="flex items-start sm:items-center gap-3">
                          <span
                            className={`inline-flex h-7 min-w-7 items-center justify-center rounded-lg px-2 font-mono text-xs font-extrabold tabular-nums shrink-0 ${style.badge}`}
                          >
                            {String(topic.order).padStart(2, '0')}
                          </span>
                          <div>
                            <div className="flex flex-wrap items-baseline gap-2">
                              <h3 className={`text-base sm:text-lg font-extrabold ${style.titleText}`}>
                                {topic.titleAr}
                              </h3>
                              <span
                                dir="ltr"
                                className="font-en text-xs sm:text-sm font-extrabold text-black dark:text-white"
                              >
                                {topic.titleEn}
                              </span>
                            </div>
                            <p className="text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 mt-0.5">
                              {topic.descriptionAr}
                            </p>
                          </div>
                        </div>

                        <span className="text-xs sm:text-sm font-extrabold text-slate-700 dark:text-slate-300 whitespace-nowrap self-start sm:self-center">
                          {topic.pairs.length} أزواج متضادة
                        </span>
                      </header>

                      {/* Color-Coded Antonym Pairs Grid */}
                      <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {topic.pairs.map((pair) => {
                          const wordAudioId = `ant-w-${pair.id}`;
                          const oppAudioId = `ant-o-${pair.id}`;
                          const isWordSpeaking = speakingId === wordAudioId;
                          const isOppSpeaking = speakingId === oppAudioId;
                          const pairSaved =
                            justSavedIds.has(`pair-${pair.id}`) ||
                            (Boolean(existingWordsLower?.has(pair.word.toLowerCase())) &&
                              Boolean(existingWordsLower?.has(pair.opposite.toLowerCase())));

                          return (
                            <div
                              key={pair.id}
                              className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 p-3 space-y-2.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-600 dark:text-slate-400">
                                <span>{LEVEL_ARABIC_LABELS[pair.level]}</span>
                                {onSaveWords && (
                                  <button
                                    type="button"
                                    disabled={pairSaved}
                                    onClick={() => handleSaveExtraPair(pair)}
                                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition-colors cursor-pointer ${
                                      pairSaved
                                        ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 cursor-default'
                                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    {pairSaved ? (
                                      <>
                                        <Check className="h-3 w-3" />
                                        <span>محفوظة</span>
                                      </>
                                    ) : (
                                      <>
                                        <BookmarkPlus className="h-3 w-3" />
                                        <span>حفظ الزوج</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>

                              <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-2">
                                {/* Word A (Black English word + Blue Arabic meaning) */}
                                <button
                                  type="button"
                                  onClick={() => handleSpeak(wordAudioId, pair.word)}
                                  className={`group rounded-xl border p-3 text-start transition-colors cursor-pointer flex flex-col justify-between gap-1 ${
                                    isWordSpeaking
                                      ? 'border-blue-600 bg-blue-600 text-white'
                                      : 'border-blue-200 dark:border-sky-800/80 bg-blue-50/70 dark:bg-sky-950/30 hover:bg-blue-100/80 dark:hover:bg-sky-900/45'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span
                                      dir="ltr"
                                      className={`font-en text-base sm:text-lg font-extrabold text-left truncate ${
                                        isWordSpeaking ? 'text-white' : 'text-black dark:text-white'
                                      }`}
                                    >
                                      {pair.word}
                                    </span>
                                    <Volume2 className="h-4 w-4 shrink-0 opacity-80 group-hover:opacity-100" />
                                  </div>
                                  <span
                                    className={`text-sm sm:text-base font-bold ${
                                      isWordSpeaking
                                        ? 'text-blue-100'
                                        : 'text-blue-700 dark:text-sky-300'
                                    }`}
                                  >
                                    {pair.wordAr}
                                  </span>
                                </button>

                                {/* Opposite Connector */}
                                <div
                                  className="flex items-center justify-center text-slate-500 dark:text-slate-400 px-0.5"
                                  aria-label="عكس"
                                >
                                  <ArrowLeftRight className="h-4 w-4" />
                                </div>

                                {/* Opposite Word B (Black English word + Blue Arabic meaning on Rose card) */}
                                <button
                                  type="button"
                                  onClick={() => handleSpeak(oppAudioId, pair.opposite)}
                                  className={`group rounded-xl border p-3 text-start transition-colors cursor-pointer flex flex-col justify-between gap-1 ${
                                    isOppSpeaking
                                      ? 'border-rose-600 bg-rose-600 text-white'
                                      : 'border-rose-200 dark:border-rose-800/80 bg-rose-50/75 dark:bg-rose-950/30 hover:bg-rose-100/80 dark:hover:bg-rose-900/45'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span
                                      dir="ltr"
                                      className={`font-en text-base sm:text-lg font-extrabold text-left truncate ${
                                        isOppSpeaking ? 'text-white' : 'text-black dark:text-white'
                                      }`}
                                    >
                                      {pair.opposite}
                                    </span>
                                    <Volume2 className="h-4 w-4 shrink-0 opacity-80 group-hover:opacity-100" />
                                  </div>
                                  <span
                                    className={`text-sm sm:text-base font-bold ${
                                      isOppSpeaking
                                        ? 'text-rose-100'
                                        : 'text-blue-700 dark:text-sky-300'
                                    }`}
                                  >
                                    {pair.oppositeAr}
                                  </span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}

          {/* SECTION B: ALL SYNONYMS BY TOPIC (COLOR-CODED) */}
          {filteredSynonymTopics.length > 0 && (
            <div className="space-y-5 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div>
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-950 dark:text-white">
                      المرادفات كلها (Synonyms)
                    </h2>
                    <p className="text-sm font-bold text-violet-900 dark:text-violet-200 mt-0.5">
                      الكلمات باللون الأسود ومعانيها بالأزرق والأمثلة بالأخضر، كل موضوع في بطاقة مستقلة
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
                  <span className="inline-flex items-center rounded-md border border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/40 px-2.5 py-1 text-blue-800 dark:text-sky-300">
                    الكلمة الأساسية
                  </span>
                  <span className="text-slate-400">←</span>
                  <span className="inline-flex items-center rounded-md border border-violet-200 dark:border-violet-800 bg-violet-50/80 dark:bg-violet-950/40 px-2.5 py-1 text-violet-800 dark:text-violet-300">
                    المرادفات
                  </span>
                </div>
              </div>

              <div className="space-y-6">
                {filteredSynonymTopics.map((topic) => {
                  const style = TOPIC_THEME_STYLES[topic.theme];
                  return (
                    <section
                      key={topic.id}
                      className={`overflow-hidden rounded-2xl border bg-white dark:bg-slate-900 ${style.cardBorder}`}
                    >
                      {/* Colored Topic Header */}
                      <header className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${style.headerBg}`}>
                        <div className="flex items-start sm:items-center gap-3">
                          <span
                            className={`inline-flex h-7 min-w-7 items-center justify-center rounded-lg px-2 font-mono text-xs font-extrabold tabular-nums shrink-0 ${style.badge}`}
                          >
                            {String(topic.order).padStart(2, '0')}
                          </span>
                          <div>
                            <div className="flex flex-wrap items-baseline gap-2">
                              <h3 className={`text-base sm:text-lg font-extrabold ${style.titleText}`}>
                                {topic.titleAr}
                              </h3>
                              <span
                                dir="ltr"
                                className="font-en text-xs sm:text-sm font-extrabold text-black dark:text-white"
                              >
                                {topic.titleEn}
                              </span>
                            </div>
                            <p className="text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200 mt-0.5">
                              {topic.descriptionAr}
                            </p>
                          </div>
                        </div>

                        <span className="text-xs sm:text-sm font-extrabold text-slate-700 dark:text-slate-300 whitespace-nowrap self-start sm:self-center">
                          {topic.clusters.length} مجموعات مرادفات
                        </span>
                      </header>

                      {/* Color-Coded Synonym Clusters */}
                      <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {topic.clusters.map((cluster) => {
                          const baseAudioId = `syn-base-${cluster.id}`;
                          const isBaseSpeaking = speakingId === baseAudioId;
                          const clusterSaved =
                            justSavedIds.has(`cluster-${cluster.id}`) ||
                            Boolean(existingWordsLower?.has(cluster.baseWord.toLowerCase()));

                          return (
                            <article
                              key={cluster.id}
                              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 p-4 space-y-3"
                            >
                              {/* Base Word Header */}
                              <div className="flex items-center gap-2">
                                {/* Base Word Header (Black English word + Blue Arabic meaning) */}
                                <button
                                  type="button"
                                  onClick={() => handleSpeak(baseAudioId, cluster.baseWord)}
                                  className={`group flex-1 rounded-xl border px-3.5 py-2.5 text-start transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                                    isBaseSpeaking
                                      ? 'border-blue-600 bg-blue-600 text-white'
                                      : 'border-blue-200 dark:border-sky-800/80 bg-blue-50/75 dark:bg-sky-950/30 hover:bg-blue-100/80 dark:hover:bg-sky-900/45'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-baseline gap-2 flex-wrap">
                                      <span
                                        dir="ltr"
                                        className={`font-en text-base sm:text-lg font-extrabold text-left ${
                                          isBaseSpeaking ? 'text-white' : 'text-black dark:text-white'
                                        }`}
                                      >
                                        {cluster.baseWord}
                                      </span>
                                      <span
                                        className={`text-sm sm:text-base font-bold ${
                                          isBaseSpeaking
                                            ? 'text-blue-100'
                                            : 'text-blue-700 dark:text-sky-300'
                                        }`}
                                      >
                                        ({cluster.baseMeaningAr})
                                      </span>
                                    </div>
                                  </div>
                                  <Volume2 className="h-4 w-4 shrink-0 opacity-80 group-hover:opacity-100" />
                                </button>

                                {onSaveWords && (
                                  <button
                                    type="button"
                                    disabled={clusterSaved}
                                    onClick={() => handleSaveSynonymCluster(cluster)}
                                    className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-2.5 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                                      clusterSaved
                                        ? 'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 cursor-default'
                                        : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    {clusterSaved ? (
                                      <>
                                        <Check className="h-3.5 w-3.5" />
                                        <span>محفوظة</span>
                                      </>
                                    ) : (
                                      <>
                                        <BookmarkPlus className="h-3.5 w-3.5" />
                                        <span>حفظ</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>

                              {/* Colored Synonyms Grid */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {cluster.synonyms.map((syn, sIdx) => {
                                  const synAudioId = `syn-item-${cluster.id}-${sIdx}`;
                                  const isSynSpeaking = speakingId === synAudioId;
                                  const colorClass =
                                    SYNONYM_CHIP_COLORS[sIdx % SYNONYM_CHIP_COLORS.length];
                                  return (
                                    <button
                                      key={synAudioId}
                                      type="button"
                                      onClick={() => handleSpeak(synAudioId, syn.word)}
                                      className={`group rounded-xl border px-3 py-2.5 text-start transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                                        isSynSpeaking
                                          ? 'border-blue-600 bg-blue-600 text-white'
                                          : colorClass
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <span
                                          dir="ltr"
                                          className={`block font-en text-sm sm:text-base font-extrabold text-left truncate ${
                                            isSynSpeaking ? 'text-white' : 'text-black dark:text-white'
                                          }`}
                                        >
                                          {syn.word}
                                        </span>
                                        <span
                                          className={`block text-xs sm:text-sm font-bold truncate ${
                                            isSynSpeaking ? 'text-blue-100' : 'text-blue-700 dark:text-sky-300'
                                          }`}
                                        >
                                          {syn.meaningAr}
                                        </span>
                                      </div>
                                      <Volume2 className="h-3.5 w-3.5 shrink-0 opacity-75 group-hover:opacity-100" />
                                    </button>
                                  );
                                })}
                              </div>

                              {/* Optional Example Sentence (Green container + Black sentence + Green Arabic translation) */}
                              {cluster.exampleEn && (
                                <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-3 flex items-start justify-between gap-2">
                                  <div className="min-w-0 space-y-0.5">
                                    <span className="block text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                                      المثال:
                                    </span>
                                    <p
                                      dir="ltr"
                                      className="font-en text-xs sm:text-sm font-bold text-black dark:text-white text-left"
                                    >
                                      {cluster.exampleEn}
                                    </p>
                                    {cluster.exampleAr && (
                                      <p className="text-xs sm:text-sm font-bold text-emerald-800 dark:text-emerald-300 mt-0.5">
                                        {cluster.exampleAr}
                                      </p>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSpeak(`syn-ex-${cluster.id}`, cluster.exampleEn!)
                                    }
                                    aria-label="نطق المثال"
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer shrink-0"
                                  >
                                    <Volume2 className="h-3.5 w-3.5" />
                                    <span>نطق</span>
                                  </button>
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
