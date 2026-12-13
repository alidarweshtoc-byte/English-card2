import { apiUrl } from '../platform';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Briefcase,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderCheck,
  FolderOpen,
  Loader2,
  PenTool,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  DICTIONARY_SPECIALTIES,
  DifficultyLevel,
  DictionarySpecialty,
  EnglishDialect,
  ExtractedWordCandidate,
  LEVEL_ARABIC_LABELS,
  POS_ARABIC_LABELS,
  SavedDictionaryFileRecord,
  TEN_IMPORTANT_SPECIALTIES,
  VoiceName,
} from '../types/vocab';
import { speakEnglish, speakEnglishGraduated } from '../utils/audioPlayer';
import {
  extractWordsOffline,
  getAllBuiltInDictionaryWords,
  lookupBuiltInWord,
  mergeRemoteDictionaryIntoOfflineCache,
  normalizeArabicForSearch,
  translateOfflineDictionary,
} from '../utils/offlineDictionary';
import { getAutoWordColorClasses } from '../utils/studyLevel';
import { HandwritingPad, type HandwritingRecognizeResponse } from './HandwritingPad';
import { SemanticColorLegend } from './SemanticColorLegend';
import { SpeechSpeedControls } from './SpeechSpeedControls';
import {
  hasReadyLocalAi,
  shouldPreferLocalAiFirst,
  translateWithLocalAi,
} from '../utils/localAi';

interface DictionaryEntry extends ExtractedWordCandidate {
  category: string;
  specialty?: DictionarySpecialty;
}

interface TranslateResponse {
  sourceText: string;
  translatedText: string;
  sourceLang: 'ar' | 'en';
  targetLang: 'ar' | 'en';
  matchedEntry?: DictionaryEntry;
  relatedMatches: DictionaryEntry[];
  suggestedCard?: ExtractedWordCandidate;
  translationMode?: string;
  lookupSource?: 'local' | 'ai' | 'fallback';
  isNotFound?: boolean;
}

interface DictionaryTranslatorViewProps {
  existingWordsLower: Set<string>;
  selectedVoice: VoiceName;
  autoColorCards?: boolean;
  onSaveWords: (candidates: ExtractedWordCandidate[], deckName: string) => number;
  onGoToFlashcards: () => void;
}

type DialectDisplayMode = 'both' | 'us' | 'uk';

const QUICK_PROMPTS: Array<{ label: string; text: string }> = [
  { label: 'take', text: 'take' },
  { label: 'النفط / refinery', text: 'refinery' },
  { label: 'هندسة / blueprint', text: 'blueprint' },
  { label: 'تشخيص طبي', text: 'diagnosis' },
  { label: 'ترجمة: اجتماع مهم', text: 'اجتماع مهم' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DictionaryTranslatorView({
  existingWordsLower,
  selectedVoice,
  autoColorCards = true,
  onSaveWords,
  onGoToFlashcards,
}: DictionaryTranslatorViewProps) {
  // Default search scope is always General across all offline & online dictionaries
  const [specialty, setSpecialty] = useState<DictionarySpecialty>('general');
  const [isSpecialtiesOpen, setIsSpecialtiesOpen] = useState(false);
  const specialtiesPopoverRef = useRef<HTMLDivElement | null>(null);

  const [focusTopic, setFocusTopic] = useState('');
  const [unifiedQuery, setUnifiedQuery] = useState('');
  const [direction, setDirection] = useState<'auto' | 'en-ar' | 'ar-en'>('auto');
  const [dialectMode, setDialectMode] = useState<DialectDisplayMode>('both');

  const [isTranslating, setIsTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translationResult, setTranslationResult] = useState<TranslateResponse | null>(null);
  const [manualAddMeaning, setManualAddMeaning] = useState('');
  const [copiedResult, setCopiedResult] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [showHandwritingPad, setShowHandwritingPad] = useState(false);
  const [handwritingAlternatives, setHandwritingAlternatives] = useState<string[]>([]);

  const [extractedFromText, setExtractedFromText] = useState<ExtractedWordCandidate[]>([]);
  const [isExtractingText, setIsExtractingText] = useState(false);
  const [extractTextError, setExtractTextError] = useState<string | null>(null);

  const [entries, setEntries] = useState<DictionaryEntry[]>(() => getAllBuiltInDictionaryWords());
  const builtInTotalCount = useMemo(() => getAllBuiltInDictionaryWords().length, []);
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoadingDict, setIsLoadingDict] = useState(false);
  const [isGeneratingSpecialty, setIsGeneratingSpecialty] = useState(false);
  const [specialtyBanner, setSpecialtyBanner] = useState<string | null>(null);

  const [selectedLevel, setSelectedLevel] = useState<'all' | DifficultyLevel>('all');
  const [selectedDictWords, setSelectedDictWords] = useState<Set<string>>(() => new Set());
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [graduatedStepRate, setGraduatedStepRate] = useState<number | null>(null);

  // App-path saved dictionaries state (`data/dictionaries/`)
  const [savedAppDictionaries, setSavedAppDictionaries] = useState<SavedDictionaryFileRecord[]>([]);
  const [appDictDirectory, setAppDictDirectory] = useState('data/dictionaries');
  const [isExportingToApp, setIsExportingToApp] = useState<'csv' | 'json' | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [openedSavedFileLabel, setOpenedSavedFileLabel] = useState<string | null>(null);

  const activeSpecialtyMeta = useMemo(
    () => DICTIONARY_SPECIALTIES.find((s) => s.id === specialty) || DICTIONARY_SPECIALTIES[0],
    [specialty]
  );

  // Close the specialties dropdown on outside click or Escape
  useEffect(() => {
    if (!isSpecialtiesOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        specialtiesPopoverRef.current &&
        !specialtiesPopoverRef.current.contains(e.target as Node)
      ) {
        setIsSpecialtiesOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSpecialtiesOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isSpecialtiesOpen]);

  const fetchSavedAppDictionaries = useCallback(async () => {
    try {
      const res = await fetch('/api/dictionary/saved');
      if (!res.ok) return;
      const data = (await res.json()) as {
        directoryPath?: string;
        files?: SavedDictionaryFileRecord[];
      };
      if (data.directoryPath) setAppDictDirectory(data.directoryPath);
      if (Array.isArray(data.files)) setSavedAppDictionaries(data.files);
    } catch {
      // ignore offline or transient error
    }
  }, []);

  useEffect(() => {
    void fetchSavedAppDictionaries();
  }, [fetchSavedAppDictionaries]);

  const loadBuiltInGeneralDictionary = useCallback(() => {
    const allBuiltIn = getAllBuiltInDictionaryWords();
    setSpecialty('general');
    setFocusTopic('');
    setOpenedSavedFileLabel(null);
    setSelectedDictWords(new Set());
    setSpecialtyBanner(null);
    setEntries(allBuiltIn);
    setCurrentPage(1);
    setIsLoadingDict(false);
  }, []);

  const loadDictionaryForSpecialty = useCallback(async (targetSpecialty: DictionarySpecialty) => {
    const allBuiltIn = getAllBuiltInDictionaryWords();
    setOpenedSavedFileLabel(null);
    setSelectedDictWords(new Set());
    setSpecialtyBanner(null);
    setCurrentPage(1);

    if (targetSpecialty === 'general') {
      setEntries(allBuiltIn);
      setIsLoadingDict(false);
      return;
    }

    const offlineDomainEntries = allBuiltIn.filter((e) => e.specialty === targetSpecialty);
    setIsLoadingDict(false);
    setEntries(offlineDomainEntries);

    try {
      const res = await fetch(
        `/api/dictionary?specialty=${encodeURIComponent(targetSpecialty)}`
      );
      if (!res.ok) return;
      const payload = (await res.json()) as {
        entries?: DictionaryEntry[];
      };
      if (Array.isArray(payload.entries) && payload.entries.length > 0) {
        const seen = new Set<string>();
        const merged: DictionaryEntry[] = [];
        for (const item of [...payload.entries, ...offlineDomainEntries]) {
          const k = item.word.toLowerCase();
          if (!seen.has(k)) {
            seen.add(k);
            merged.push(item);
          }
        }
        setEntries(merged);
      }
    } catch {
      // Offline: keep built-in domain entries already loaded synchronously
    }
  }, []);

  useEffect(() => {
    void loadDictionaryForSpecialty(specialty);
  }, [specialty, loadDictionaryForSpecialty]);

  const filteredEntries = useMemo(() => {
    const rawQ = unifiedQuery.trim().replace(/\s+/g, ' ');
    const qLower = rawQ.toLowerCase();
    const isLatinQuery = /^[a-zA-Z\s'-]+$/.test(rawQ);
    const firstToken = qLower.split(/\s+/)[0] || '';
    const lemmaMatch =
      rawQ && isLatinQuery
        ? lookupBuiltInWord(qLower) || (firstToken ? lookupBuiltInWord(firstToken) : undefined)
        : undefined;
    const normArQuery = rawQ && !isLatinQuery ? normalizeArabicForSearch(rawQ) : '';
    const normArNoAl =
      normArQuery.startsWith('ال') && normArQuery.length > 3 ? normArQuery.slice(2) : normArQuery;

    const baseList = entries.filter((entry) => {
      if (selectedLevel !== 'all' && entry.level !== selectedLevel) return false;
      if (!rawQ) return true;

      if (lemmaMatch && entry.word.toLowerCase() === lemmaMatch.word.toLowerCase()) {
        return true;
      }

      if (isLatinQuery) {
        return (
          entry.word.toLowerCase().includes(qLower) ||
          entry.exampleEn.toLowerCase().includes(qLower)
        );
      }

      const normArMeaning = normalizeArabicForSearch(entry.arabicMeaning);
      const normArEx = normalizeArabicForSearch(entry.exampleAr);
      const normArCat = normalizeArabicForSearch(entry.category);
      return (
        normArMeaning.includes(normArQuery) ||
        (normArNoAl.length >= 2 && normArMeaning.includes(normArNoAl)) ||
        normArEx.includes(normArQuery) ||
        normArCat.includes(normArQuery) ||
        (normArNoAl.length >= 2 && normArCat.includes(normArNoAl)) ||
        entry.word.toLowerCase().includes(qLower)
      );
    });

    if (!rawQ) return baseList;

    const scoreEntry = (entry: DictionaryEntry): number => {
      const w = entry.word.toLowerCase();
      if (isLatinQuery) {
        if (w === qLower) return 100;
        if (lemmaMatch && w === lemmaMatch.word.toLowerCase()) return 90;
        if (w.startsWith(qLower)) return 80;
        if (w.includes(qLower)) return 60;
        return 10;
      }
      const normArMeaning = normalizeArabicForSearch(entry.arabicMeaning);
      const segments = normArMeaning
        .split(/[\/،,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (
        segments.some(
          (s) => s === normArQuery || (normArNoAl && s.replace(/^ال/, '') === normArNoAl)
        )
      ) {
        return 100;
      }
      if (normArMeaning === normArQuery) return 90;
      if (normArNoAl && normArMeaning.includes(normArNoAl)) return 65;
      return 20;
    };

    return [...baseList].sort((a, b) => scoreEntry(b) - scoreEntry(a));
  }, [entries, unifiedQuery, selectedLevel]);

  const PAGE_SIZE = 36;
  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedEntries = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredEntries.slice(start, start + PAGE_SIZE);
  }, [filteredEntries, safePage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [unifiedQuery, selectedLevel]);

  async function handleGenerateSpecialtyVocabulary() {
    if (isGeneratingSpecialty) return;
    setIsGeneratingSpecialty(true);
    setSpecialtyBanner(null);
    setOpenedSavedFileLabel(null);
    try {
      const res = await fetch('/api/dictionary/generate-specialty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          specialty,
          focusTopic: focusTopic.trim() || undefined,
          level: selectedLevel,
          count: 8,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        entries?: DictionaryEntry[];
        specialtyLabel?: string;
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.entries)) {
        throw new Error(data.error || 'تعذر توليد مفردات التخصص حالياً.');
      }
      mergeRemoteDictionaryIntoOfflineCache(
        data.entries.map((e) => ({ ...e, specialty }))
      );
      setEntries(data.entries);
      setSelectedDictWords(new Set());
      setCurrentPage(1);
      setIsSpecialtiesOpen(false);
      setSpecialtyBanner(
        `تم تجهيز ${data.entries.length} كلمة وأمثلة عملية لتخصص «${data.specialtyLabel || activeSpecialtyMeta.label}»` +
          (focusTopic.trim() ? ` (${focusTopic.trim()})` : '') +
          '.'
      );
    } catch (err) {
      setSpecialtyBanner(
        err instanceof Error
          ? err.message
          : 'تعذر توليد مفردات التخصص حالياً (يعمل القاموس المدمج دون إنترنت).'
      );
    } finally {
      setIsGeneratingSpecialty(false);
    }
  }

  async function handleSaveAndDownloadDictionary(format: 'csv' | 'json') {
    if (isExportingToApp) return;
    setIsExportingToApp(format);
    setExportNotice(null);
    const entriesToExport = filteredEntries.length > 0 ? filteredEntries : entries;
    const slugParts = [
      'dictionary',
      specialty === 'general' ? 'builtin-all' : specialty,
      focusTopic.trim() ? focusTopic.trim() : '',
    ]
      .filter(Boolean)
      .join('-');

    try {
      const res = await fetch('/api/dictionary/save-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format,
          specialty,
          customSlug: slugParts,
          entries: entriesToExport,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        file?: SavedDictionaryFileRecord;
        downloadUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.file || !data.downloadUrl) {
        throw new Error(data.error || 'offline-fallback');
      }

      const anchor = document.createElement('a');
      anchor.href = data.downloadUrl;
      anchor.download = data.file.fileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      setExportNotice(
        `تم حفظ القاموس في مسار التطبيق (${data.file.relativePath}) وتنزيله بنجاح.`
      );
      await fetchSavedAppDictionaries();
    } catch {
      const fileName = `${slugParts}.${format}`;
      let content = '';
      let mime = 'application/json;charset=utf-8';
      if (format === 'json') {
        content = JSON.stringify(entriesToExport, null, 2);
      } else {
        mime = 'text/csv;charset=utf-8';
        const header =
          'word,arabicMeaning,partOfSpeech,phoneticUs,phoneticUk,level,category,exampleEn,exampleAr';
        const rows = entriesToExport.map((e) =>
          [
            e.word,
            e.arabicMeaning,
            e.partOfSpeech,
            e.phoneticUs || e.phonetic,
            e.phoneticUk || e.phonetic,
            e.level,
            e.category,
            e.exampleEn,
            e.exampleAr,
          ]
            .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
            .join(',')
        );
        content = '\uFEFF' + [header, ...rows].join('\n');
      }
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setExportNotice(`تم تنزيل القاموس محلياً (${fileName} — ${entriesToExport.length} كلمة) بنجاح.`);
    } finally {
      setIsExportingToApp(null);
    }
  }

  async function handleOpenSavedAppDictionary(fileName: string) {
    try {
      const res = await fetch(`/api/dictionary/saved/${encodeURIComponent(fileName)}`);
      const data = (await res.json().catch(() => ({}))) as {
        file?: SavedDictionaryFileRecord;
        entries?: DictionaryEntry[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.entries)) {
        throw new Error(data.error || 'تعذر فتح القاموس المحفوظ.');
      }
      setEntries(data.entries);
      setSelectedLevel('all');
      setUnifiedQuery('');
      setSelectedDictWords(new Set());
      setOpenedSavedFileLabel(data.file?.relativePath || `data/dictionaries/${fileName}`);
      setSpecialtyBanner(null);
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : 'تعذر فتح القاموس المحفوظ.');
    }
  }

  async function handleDeleteSavedAppDictionary(fileName: string) {
    try {
      const res = await fetch(`/api/dictionary/saved/${encodeURIComponent(fileName)}`, {
        method: 'DELETE',
      });
      if (!res.ok) return;
      await fetchSavedAppDictionaries();
      if (openedSavedFileLabel?.endsWith(fileName)) {
        void loadDictionaryForSpecialty(specialty);
      }
    } catch {
      // ignore transient delete error
    }
  }

  async function handleUnifiedSearchAndTranslate(overrideText?: string) {
    const query = (overrideText ?? unifiedQuery).trim().replace(/\s+/g, ' ');
    if (!query || isTranslating) return;
    if (overrideText !== undefined) {
      setUnifiedQuery(overrideText);
    }

    setTranslateError(null);
    setSavedNotice(null);
    setManualAddMeaning('');
    setTranslationResult(null);
    setIsTranslating(true);
    try {
      if (shouldPreferLocalAiFirst()) {
        const localRes = await translateWithLocalAi({
          text: query,
          direction,
          specialty,
        });
        if (localRes.suggestedCard?.arabicMeaning?.trim()) {
          mergeRemoteDictionaryIntoOfflineCache([
            { ...localRes.suggestedCard, specialty },
          ]);
        }
        setTranslationResult(localRes as TranslateResponse);
        return;
      }

      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: query, direction, specialty }),
      });
      const data = (await res.json()) as TranslateResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'تعذر إتمام الترجمة حالياً.');
      }
      if (data.suggestedCard && data.suggestedCard.arabicMeaning?.trim()) {
        mergeRemoteDictionaryIntoOfflineCache([
          {
            ...data.suggestedCard,
            specialty,
          },
        ]);
      }
      setTranslationResult(data);
    } catch {
      if (hasReadyLocalAi()) {
        try {
          const localRes = await translateWithLocalAi({
            text: query,
            direction,
            specialty,
          });
          setTranslationResult(localRes as TranslateResponse);
          return;
        } catch {
          // Fall through to offline built-in dictionary
        }
      }
      const offlineResult = translateOfflineDictionary(query, direction);
      setTranslationResult(offlineResult);
    } finally {
      setIsTranslating(false);
    }
  }

  function handleClearUnifiedQuery() {
    setUnifiedQuery('');
    setTranslationResult(null);
    setTranslateError(null);
    setExtractedFromText([]);
    setExtractTextError(null);
    setManualAddMeaning('');
    setHandwritingAlternatives([]);
  }

  function handleDictionaryHandwritingRecognized(res: HandwritingRecognizeResponse) {
    setTranslateError(null);
    setHandwritingAlternatives(res.alternatives ?? []);
    setShowHandwritingPad(false);
    setUnifiedQuery(res.recognizedText);
    if (
      specialty === 'general' &&
      direction === 'auto' &&
      res.lookupResult &&
      !res.lookupResult.isNotFound &&
      res.lookupResult.suggestedCard
    ) {
      if (res.lookupResult.suggestedCard.arabicMeaning?.trim()) {
        mergeRemoteDictionaryIntoOfflineCache([
          { ...res.lookupResult.suggestedCard, specialty },
        ]);
      }
      setTranslationResult({
        ...res.lookupResult,
        matchedEntry: res.lookupResult.matchedEntry as DictionaryEntry | undefined,
        relatedMatches: (res.lookupResult.relatedMatches ?? []) as DictionaryEntry[],
      });
      return;
    }
    void handleUnifiedSearchAndTranslate(res.recognizedText);
  }

  function handleSaveManualMissingWord() {
    if (!translationResult) return;
    const rawSource = translationResult.sourceText.trim();
    const isEn = /^[a-zA-Z][a-zA-Z\s'-]{0,48}$/.test(rawSource);
    const wordText = isEn ? rawSource : manualAddMeaning.trim();
    const arabicText = isEn ? manualAddMeaning.trim() : rawSource;
    if (!wordText || !arabicText) return;

    const cleanLower = wordText.toLowerCase();
    const manualCard: ExtractedWordCandidate = {
      word: wordText,
      arabicMeaning: arabicText,
      partOfSpeech: wordText.includes(' ') ? 'phrase' : 'other',
      phonetic: `/${cleanLower}/`,
      phoneticUs: `/${cleanLower}/`,
      phoneticUk: `/${cleanLower}/`,
      exampleEn: `Practice using "${wordText}" in your own sentence.`,
      exampleAr: `مثال لتوضيح معنى (${arabicText}).`,
      level: 'intermediate',
    };
    mergeRemoteDictionaryIntoOfflineCache([{ ...manualCard, specialty }]);
    setEntries(getAllBuiltInDictionaryWords());
    handleSaveCard(manualCard, 'بطاقاتي المضافة يدوياً');
    setManualAddMeaning('');
  }

  function handleSaveCard(
    card: ExtractedWordCandidate,
    deckName = specialty === 'general'
      ? `القاموس المدمج (${builtInTotalCount} كلمة)`
      : `قاموس ${activeSpecialtyMeta.label} (US / UK)`
  ) {
    const cleanCard: ExtractedWordCandidate = {
      word: card.word,
      arabicMeaning: card.arabicMeaning,
      partOfSpeech: card.partOfSpeech,
      phonetic: card.phonetic,
      phoneticUs: card.phoneticUs || card.phonetic,
      phoneticUk: card.phoneticUk || card.phonetic,
      ...(card.spellingUk ? { spellingUk: card.spellingUk } : {}),
      exampleEn: card.exampleEn,
      exampleAr: card.exampleAr,
      level: card.level,
      ...(card.usageContext ? { usageContext: card.usageContext } : {}),
    };
    const added = onSaveWords([cleanCard], deckName);
    if (added > 0) {
      setSavedNotice(`تمت إضافة "${card.word}" إلى قائمة كلماتي (${deckName}).`);
    } else {
      setSavedNotice(`"${card.word}" موجودة مسبقاً في قائمة كلماتي.`);
    }
  }

  async function handleExtractFromUnifiedQuery() {
    const englishSource =
      translationResult?.targetLang === 'en' && !translationResult?.isNotFound
        ? translationResult.translatedText
        : /[a-zA-Z]/.test(unifiedQuery)
          ? unifiedQuery
          : translationResult?.translatedText || unifiedQuery;

    const clean = englishSource.trim();
    if (!clean || isExtractingText) return;

    setExtractTextError(null);
    setSavedNotice(null);
    setExtractedFromText([]);
    setIsExtractingText(true);
    try {
      const res = await fetch('/api/extract-vocab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'text', text: clean, specialty }),
      });
      const data = (await res.json()) as {
        words?: ExtractedWordCandidate[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'تعذر استخراج الكلمات من النص حالياً.');
      }
      const list = Array.isArray(data.words) ? data.words : [];
      if (list.length === 0) {
        setExtractTextError('لم يتم العثور على كلمات إنجليزية كافية للاستخراج.');
      } else {
        mergeRemoteDictionaryIntoOfflineCache(
          list.filter((w) => w.arabicMeaning?.trim()).map((w) => ({ ...w, specialty }))
        );
      }
      setExtractedFromText(list);
    } catch {
      const offlineList = extractWordsOffline(clean);
      if (offlineList.length === 0) {
        setExtractTextError('لم يتم العثور على كلمات مطابقة في القاموس المحلي دون إنترنت.');
      }
      setExtractedFromText(offlineList);
    } finally {
      setIsExtractingText(false);
    }
  }

  function handleSaveAllExtractedFromText() {
    if (extractedFromText.length === 0) return;
    const prepared = extractedFromText.map((w) => ({
      word: w.word,
      arabicMeaning: w.arabicMeaning,
      partOfSpeech: w.partOfSpeech,
      phonetic: w.phonetic,
      phoneticUs: w.phoneticUs || w.phonetic,
      phoneticUk: w.phoneticUk || w.phonetic,
      ...(w.spellingUk ? { spellingUk: w.spellingUk } : {}),
      exampleEn: w.exampleEn,
      exampleAr: w.exampleAr,
      level: w.level,
      ...(w.usageContext ? { usageContext: w.usageContext } : {}),
    }));
    const deckTitle = `قاموس ${activeSpecialtyMeta.label}`;
    const added = onSaveWords(prepared, deckTitle);
    if (added > 0) {
      setSavedNotice(`تم استخراج وحفظ ${added} كلمة بسياقات تخصص ${activeSpecialtyMeta.label}.`);
    } else {
      setSavedNotice('جميع الكلمات المستخرجة محفوظة مسبقاً في قائمتك.');
    }
  }

  function toggleSelectDictWord(wordLower: string) {
    setSelectedDictWords((prev) => {
      const next = new Set(prev);
      if (next.has(wordLower)) next.delete(wordLower);
      else next.add(wordLower);
      return next;
    });
  }

  function handleToggleSelectAllVisible() {
    const visibleNew = paginatedEntries
      .map((e) => e.word.toLowerCase())
      .filter((w) => !existingWordsLower.has(w));
    if (visibleNew.length === 0) return;

    const allSelected = visibleNew.every((w) => selectedDictWords.has(w));
    setSelectedDictWords((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const w of visibleNew) next.delete(w);
      } else {
        for (const w of visibleNew) next.add(w);
      }
      return next;
    });
  }

  function handleSaveSelectedDictWords() {
    const selectedEntries = entries.filter((e) =>
      selectedDictWords.has(e.word.toLowerCase())
    );
    if (selectedEntries.length === 0) return;

    const prepared: ExtractedWordCandidate[] = selectedEntries.map((entry) => ({
      word: entry.word,
      arabicMeaning: entry.arabicMeaning,
      partOfSpeech: entry.partOfSpeech,
      phonetic: entry.phonetic,
      phoneticUs: entry.phoneticUs || entry.phonetic,
      phoneticUk: entry.phoneticUk || entry.phonetic,
      ...(entry.spellingUk ? { spellingUk: entry.spellingUk } : {}),
      exampleEn: entry.exampleEn,
      exampleAr: entry.exampleAr,
      level: entry.level,
      ...(entry.usageContext ? { usageContext: entry.usageContext } : {}),
    }));
    const added = onSaveWords(prepared, `قاموس ${activeSpecialtyMeta.label} (US / UK)`);
    setSelectedDictWords(new Set());
    if (added > 0) {
      setBatchNotice(`تم استخراج وحفظ ${added} كلمة بنطقها الأمريكي والبريطاني وسياقها المهني.`);
    } else {
      setBatchNotice('الكلمات المحددة موجودة مسبقاً في قائمتك.');
    }
  }

  function handleSpeak(text: string, dialect: EnglishDialect = 'us', overrideRate?: number) {
    if (!text.trim()) return;
    const key = `${text.toLowerCase()}:${dialect}`;
    void speakEnglish({
      text,
      voice: selectedVoice,
      dialect,
      rate: overrideRate ?? speechRate,
      onStart: () => setSpeakingKey(key),
      onEnd: () => setSpeakingKey(null),
      onError: () => setSpeakingKey(null),
    });
  }

  function handleSpeakGraduated(text: string, dialect: EnglishDialect = 'us') {
    if (!text.trim()) return;
    const key = `${text.toLowerCase()}:grad:${dialect}`;
    void speakEnglishGraduated({
      text,
      voice: selectedVoice,
      dialect,
      onStepChange: (r) => setGraduatedStepRate(r),
      onStart: () => setSpeakingKey(key),
      onEnd: () => {
        setSpeakingKey(null);
        setGraduatedStepRate(null);
      },
      onError: () => {
        setSpeakingKey(null);
        setGraduatedStepRate(null);
      },
    });
  }

  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedResult(true);
      window.setTimeout(() => setCopiedResult(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  }

  function renderDualDialectBadgesAndAudio(
    item: Pick<
      ExtractedWordCandidate,
      'word' | 'phonetic' | 'phoneticUs' | 'phoneticUk' | 'spellingUk'
    >
  ) {
    const usIpa = item.phoneticUs || item.phonetic;
    const ukIpa = item.phoneticUk || item.phonetic;
    const ukSpelledWord = item.spellingUk || item.word;
    const isSpeakingUs = speakingKey === `${item.word.toLowerCase()}:us`;
    const isSpeakingUk = speakingKey === `${ukSpelledWord.toLowerCase()}:uk`;

    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {(dialectMode === 'both' || dialectMode === 'us') && (
          <button
            type="button"
            onClick={() => handleSpeak(item.word, 'us')}
            title="استماع باللهجة الأمريكية"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              isSpeakingUs
                ? 'border-blue-500 bg-blue-50 dark:bg-sky-950/60 text-blue-700 dark:text-sky-300'
                : 'border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 text-slate-700 dark:text-slate-300 hover:border-blue-400 hover:text-blue-700 dark:hover:text-sky-300'
            }`}
          >
            <Volume2 className="h-3 w-3 shrink-0" />
            <span className="font-bold">US</span>
            <span dir="ltr" className="font-mono text-[10px] opacity-85">
              {usIpa}
            </span>
          </button>
        )}

        {(dialectMode === 'both' || dialectMode === 'uk') && (
          <button
            type="button"
            onClick={() => handleSpeak(ukSpelledWord, 'uk')}
            title="استماع باللهجة البريطانية"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              isSpeakingUk
                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 text-slate-700 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300'
            }`}
          >
            <Volume2 className="h-3 w-3 shrink-0" />
            <span className="font-bold">UK</span>
            <span dir="ltr" className="font-mono text-[10px] opacity-85">
              {ukIpa}
            </span>
            {item.spellingUk && (
              <span
                dir="ltr"
                className="rounded bg-indigo-100/80 dark:bg-indigo-900/60 px-1 py-0.5 font-en text-[10px] font-semibold text-indigo-800 dark:text-indigo-200"
              >
                {item.spellingUk}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            handleSpeakGraduated(
              dialectMode === 'uk' ? ukSpelledWord : item.word,
              dialectMode === 'uk' ? 'uk' : 'us'
            )
          }
          title="استماع متدرج: بطيء ← متوسط ← سريع"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:border-indigo-400 cursor-pointer"
        >
          <span>
            {speakingKey?.startsWith(
              `${(dialectMode === 'uk' ? ukSpelledWord : item.word).toLowerCase()}:grad:`
            ) && graduatedStepRate
              ? `تدرج ${graduatedStepRate}x`
              : 'تدرج بطيء←سريع'}
          </span>
        </button>
      </div>
    );
  }

  const suggestedColor = translationResult?.suggestedCard
    ? getAutoWordColorClasses(autoColorCards, translationResult.suggestedCard.level)
    : null;

  const visibleUnsavedCount = paginatedEntries.filter(
    (e) => !existingWordsLower.has(e.word.toLowerCase())
  ).length;

  return (
    <section className="mx-auto max-w-[1200px] px-4 py-6 sm:py-8 sm:px-6 space-y-6">
      {/* Top Header + Specialties Button (10 Important Specialties) + Dialect & Export Controls */}
      <div className="space-y-4 border-b border-slate-200 dark:border-slate-800 pb-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-7 w-7 text-blue-600 dark:text-sky-400 shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white">
              القاموس الشامل والمترجم الموحد (US ⇄ UK)
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">
            <span className="inline-flex items-center gap-1 font-extrabold text-emerald-700 dark:text-emerald-400">
              <WifiOff className="h-4 w-4" />
              <span>يعمل بدون إنترنت</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {builtInTotalCount.toLocaleString('ar-EG')}+ كلمة مدمجة
            </span>
            <span aria-hidden="true">·</span>
            <span>
              النطاق الحالي:{' '}
              <strong className="text-blue-800 dark:text-sky-300">{activeSpecialtyMeta.label}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Top Unified Button for the 10 Important Specialties */}
          <div className="relative" ref={specialtiesPopoverRef}>
            <button
              type="button"
              onClick={() => setIsSpecialtiesOpen((prev) => !prev)}
              aria-expanded={isSpecialtiesOpen}
              aria-haspopup="true"
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                specialty !== 'general'
                  ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-xs'
                  : 'border border-blue-300 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/50 text-blue-900 dark:text-sky-200 hover:bg-blue-100 dark:hover:bg-sky-900/60'
              }`}
            >
              <Briefcase className="h-4 w-4 shrink-0" />
              <span>
                {specialty === 'general'
                  ? 'التخصصات العشرة'
                  : `التخصص: ${activeSpecialtyMeta.label}`}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 transition-transform ${
                  isSpecialtiesOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isSpecialtiesOpen && (
              <div
                role="dialog"
                aria-label="اختيار التخصص المهني"
                className="absolute start-0 lg:start-auto lg:end-0 z-40 mt-2 w-[min(92vw,560px)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-2xl space-y-4"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      التخصصات العشرة المهمة
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      البحث الافتراضي عام لكل القواميس، أو اختر تخصصاً محدداً (منها الهندسة والنفط)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsSpecialtiesOpen(false)}
                    aria-label="إغلاق قائمة التخصصات"
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Reset to General All-Dictionary Search */}
                <button
                  type="button"
                  onClick={() => {
                    loadBuiltInGeneralDictionary();
                    setIsSpecialtiesOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                    specialty === 'general'
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 hover:border-emerald-400'
                  }`}
                >
                  <span>بحث عام شامل (كل القواميس المدمجة والتخصصات)</span>
                  {specialty === 'general' && <Check className="h-4 w-4 shrink-0" />}
                </button>

                {/* 10 Important Specialties Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {TEN_IMPORTANT_SPECIALTIES.map((spec, idx) => {
                    const isSelected = specialty === spec.id;
                    return (
                      <button
                        key={spec.id}
                        type="button"
                        onClick={() => {
                          setSpecialty(spec.id);
                          setIsSpecialtiesOpen(false);
                        }}
                        className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-start transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50 dark:bg-sky-950/60 text-blue-900 dark:text-sky-100'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50 text-slate-800 dark:text-slate-200 hover:border-blue-300 dark:hover:border-sky-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold truncate">
                            <span className="tabular-nums text-blue-600 dark:text-sky-400 me-1.5">
                              {String(idx + 1).padStart(2, '0')}.
                            </span>
                            {spec.label}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                            {spec.descriptionAr}
                          </p>
                        </div>
                        {isSelected && (
                          <Check className="h-4 w-4 text-blue-600 dark:text-sky-400 shrink-0 mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Optional sub-topic & AI generation inside specialty drawer */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      value={focusTopic}
                      onChange={(e) => setFocusTopic(e.target.value)}
                      placeholder="مجال فرعي اختياري (مثل: الحفر البحري، المكامن، الشبكات)..."
                      className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isGeneratingSpecialty}
                      onClick={() => void handleGenerateSpecialtyVocabulary()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isGeneratingSpecialty ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>توليد كلمات للتخصص</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {specialty !== 'general' && (
            <button
              type="button"
              onClick={loadBuiltInGeneralDictionary}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <X className="h-3.5 w-3.5" />
              <span>بحث عام</span>
            </button>
          )}

          {/* Dual Dialect Switcher */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-1">
            {(
              [
                { id: 'both', label: 'كلا اللهجتين' },
                { id: 'us', label: 'US' },
                { id: 'uk', label: 'UK' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDialectMode(opt.id)}
                className={`px-3 py-1.5 min-h-[38px] text-xs sm:text-sm font-extrabold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dialectMode === opt.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-800 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-900/60'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={isExportingToApp !== null || entries.length === 0}
            onClick={() => void handleSaveAndDownloadDictionary('csv')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 min-h-[44px] text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isExportingToApp === 'csv' ? (
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            ) : (
              <Download className="h-4 w-4 text-blue-600 dark:text-sky-400" />
            )}
            <span>CSV</span>
          </button>

          <button
            type="button"
            disabled={isExportingToApp !== null || entries.length === 0}
            onClick={() => void handleSaveAndDownloadDictionary('json')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 min-h-[44px] text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isExportingToApp === 'json' ? (
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            ) : (
              <Download className="h-4 w-4 text-slate-700 dark:text-slate-300" />
            )}
            <span>JSON</span>
          </button>
        </div>
      </div>
      <SemanticColorLegend />
      </div>

      {exportNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <FolderCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{exportNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-xs underline cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {specialtyBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 dark:border-sky-800/60 bg-blue-50/70 dark:bg-sky-950/30 px-4 py-2.5 text-xs font-semibold text-blue-900 dark:text-sky-200">
          <span>{specialtyBanner}</span>
          <button
            type="button"
            onClick={() => setSpecialtyBanner(null)}
            className="text-xs underline cursor-pointer"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* ONE Unified Search & Translation Hub for ALL Dictionaries (Online + Offline) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-5 w-5 text-blue-600 dark:text-sky-400 shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              البحث والترجمة الموحدة ({activeSpecialtyMeta.label})
            </h2>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-1 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setDirection('auto')}
              className={`px-3 py-2 min-h-[38px] text-xs font-extrabold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                direction === 'auto'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-800 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-900/60'
              }`}
            >
              كشف تلقائي
            </button>
            <button
              type="button"
              onClick={() => setDirection('ar-en')}
              className={`px-3 py-2 min-h-[38px] text-xs font-extrabold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                direction === 'ar-en'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-800 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-900/60'
              }`}
            >
              عربي ← إنجليزي
            </button>
            <button
              type="button"
              onClick={() => setDirection('en-ar')}
              className={`px-3 py-2 min-h-[38px] text-xs font-extrabold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                direction === 'en-ar'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-800 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-900/60'
              }`}
            >
              إنجليزي ← عربي
            </button>
          </div>
        </div>

        {/* Single Unified Search Input */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-3 focus-within:border-blue-600 dark:focus-within:border-sky-500 transition-colors">
          <div className="flex items-start gap-2.5">
            <Search className="h-5 w-5 text-slate-400 shrink-0 mt-1" />
            <textarea
              value={unifiedQuery}
              onChange={(e) => setUnifiedQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleUnifiedSearchAndTranslate();
                }
              }}
              rows={2}
              placeholder="ابحث عن أي كلمة أو جملة بالعربية أو الإنجليزية في جميع القواميس (حتى بدون إنترنت)..."
              className="w-full resize-none bg-transparent text-sm sm:text-base text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
            />
            {unifiedQuery && (
              <button
                type="button"
                onClick={handleClearUnifiedQuery}
                aria-label="مسح البحث"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200/80 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500 dark:text-slate-400">أمثلة:</span>
              {QUICK_PROMPTS.map((sample) => (
                <button
                  key={sample.text}
                  type="button"
                  onClick={() => void handleUnifiedSearchAndTranslate(sample.text)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-700 dark:hover:text-sky-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {sample.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowHandwritingPad((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  showHandwritingPad
                    ? 'border-amber-700 bg-amber-600 text-white shadow-xs'
                    : 'border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 hover:bg-amber-100'
                }`}
              >
                <PenTool className="h-4 w-4" />
                <span>{showHandwritingPad ? 'إخفاء خط اليد' : 'كتابة باليد'}</span>
              </button>
              <button
                type="button"
                disabled={isExtractingText || !unifiedQuery.trim()}
                onClick={() => void handleExtractFromUnifiedQuery()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/40 px-3.5 py-2 text-xs sm:text-sm font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isExtractingText ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>استخراج الكلمات</span>
              </button>
              <button
                type="button"
                disabled={isTranslating || !unifiedQuery.trim()}
                onClick={() => void handleUnifiedSearchAndTranslate()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isTranslating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>جارٍ البحث والترجمة...</span>
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4" />
                    <span>بحث وترجمة</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {handwritingAlternatives.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                تخمينات أخرى لخط اليد:
              </span>
              {handwritingAlternatives.map((alt) => (
                <button
                  key={alt}
                  type="button"
                  onClick={() => void handleUnifiedSearchAndTranslate(alt)}
                  className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/35 px-2.5 py-1 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 cursor-pointer"
                >
                  {alt}
                </button>
              ))}
            </div>
          )}

          {showHandwritingPad && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <HandwritingPad
                compact
                onRecognized={handleDictionaryHandwritingRecognized}
                onError={(msg) => setTranslateError(msg || null)}
                recognizeButtonLabel="قراءة الكلمة المكتوبة والبحث عنها"
              />
            </div>
          )}
        </div>

        {/* Translation / Instant Lookup Result */}
        {(translateError || translationResult) && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-3">
            {translateError ? (
              <p className="text-sm text-rose-700 dark:text-rose-400">{translateError}</p>
            ) : translationResult ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      {translationResult.sourceLang === 'ar'
                        ? 'العربية ← الإنجليزية'
                        : 'الإنجليزية ← العربية'}
                      {' · '}
                      {activeSpecialtyMeta.label}
                    </span>
                    {!translationResult.isNotFound && (
                      translationResult.lookupSource === 'ai' ||
                      translationResult.translationMode === 'ai-dictionary' ||
                      translationResult.translationMode?.startsWith('gemini-') ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/45 px-2 py-0.5 text-[11px] font-extrabold text-violet-800 dark:text-violet-200">
                          <Sparkles className="h-3 w-3" />
                          <span>الذكاء الاصطناعي</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/45 px-2 py-0.5 text-[11px] font-extrabold text-emerald-800 dark:text-emerald-200">
                          <span>القاموس المحلي</span>
                        </span>
                      )
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {translationResult.targetLang === 'en' && (
                      <>
                        {(dialectMode === 'both' || dialectMode === 'us') && (
                          <button
                            type="button"
                            onClick={() => handleSpeak(translationResult.translatedText, 'us')}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-700 dark:text-sky-400 hover:bg-blue-50 dark:hover:bg-sky-950/40 cursor-pointer"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>US</span>
                          </button>
                        )}
                        {(dialectMode === 'both' || dialectMode === 'uk') && (
                          <button
                            type="button"
                            onClick={() => handleSpeak(translationResult.translatedText, 'uk')}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            <span>UK</span>
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCopy(translationResult.translatedText)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {copiedResult ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>نسخ</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div
                  className={`rounded-xl px-4 py-3 ${
                    translationResult.targetLang === 'en'
                      ? 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                      : 'border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30'
                  }`}
                >
                  <p
                    dir={translationResult.targetLang === 'en' ? 'ltr' : 'rtl'}
                    className={`text-lg sm:text-xl font-extrabold leading-relaxed ${
                      translationResult.targetLang === 'en'
                        ? `font-en text-left ${suggestedColor?.wordClass || 'text-black dark:text-white'}`
                        : suggestedColor?.meaningClass || 'text-blue-800 dark:text-sky-300'
                    }`}
                  >
                    {translationResult.translatedText}
                  </p>
                </div>

                {translationResult.isNotFound && !translationResult.suggestedCard && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 space-y-2.5">
                    <p className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-200">
                      الكلمة «{translationResult.sourceText}» غير مدرجة حالياً في القاموس المحلي دون إنترنت. يمكنك إضافتها يدوياً إلى بطاقاتك وحفظها في القاموس المحلي:
                    </p>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        type="text"
                        value={manualAddMeaning}
                        onChange={(e) => setManualAddMeaning(e.target.value)}
                        placeholder={
                          /^[a-zA-Z]/.test(translationResult.sourceText)
                            ? 'اكتب المعنى العربي للكلمة لحفظها كبطاقة...'
                            : 'اكتب الكلمة الإنجليزية المقابلة لحفظها كبطاقة...'
                        }
                        className="flex-1 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-3.5 py-2 min-h-[44px] text-xs sm:text-sm font-bold text-black dark:text-white focus:outline-none focus:border-blue-600"
                      />
                      <button
                        type="button"
                        disabled={!manualAddMeaning.trim()}
                        onClick={handleSaveManualMissingWord}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 min-h-[44px] text-xs sm:text-sm font-extrabold text-white hover:bg-amber-700 disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-4 w-4" />
                        <span>إضافة يدوياً لبطاقاتي</span>
                      </button>
                    </div>
                  </div>
                )}

                {translationResult.suggestedCard && (
                  <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300">
                        <span
                          dir="ltr"
                          className={`font-en font-extrabold text-base sm:text-lg ${
                            suggestedColor?.wordClass || 'text-black dark:text-white'
                          }`}
                        >
                          {translationResult.suggestedCard.word}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {POS_ARABIC_LABELS[translationResult.suggestedCard.partOfSpeech]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{LEVEL_ARABIC_LABELS[translationResult.suggestedCard.level]}</span>
                      </div>

                      <div>
                        {existingWordsLower.has(
                          translationResult.suggestedCard.word.toLowerCase()
                        ) ? (
                          <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                            <Check className="h-4 w-4" />
                            <span>محفوظة</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSaveCard(translationResult.suggestedCard!)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 min-h-[44px] text-xs sm:text-sm font-extrabold text-white hover:bg-blue-700 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Plus className="h-4 w-4" />
                            <span>حفظ كبطاقة</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {renderDualDialectBadgesAndAudio(translationResult.suggestedCard)}

                    <div className="rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-3.5 py-2.5">
                      <p
                        className={`text-sm sm:text-base font-extrabold ${
                          suggestedColor?.meaningClass || 'text-blue-800 dark:text-sky-300'
                        }`}
                      >
                        <span className="text-blue-600 dark:text-sky-400 text-xs font-extrabold ms-1">
                          المعنى:
                        </span>{' '}
                        {translationResult.suggestedCard.arabicMeaning}
                      </p>
                    </div>

                    {translationResult.suggestedCard.exampleEn && (
                      <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 space-y-1">
                        <span className="block text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                          المثال:
                        </span>
                        <p
                          dir="ltr"
                          className={`font-en text-sm sm:text-base font-bold text-left ${
                            suggestedColor?.exampleEnClass || 'text-black dark:text-white'
                          }`}
                        >
                          {translationResult.suggestedCard.exampleEn}
                        </p>
                        {translationResult.suggestedCard.exampleAr && (
                          <p className={`text-sm font-bold ${suggestedColor?.exampleArClass || 'text-emerald-800 dark:text-emerald-300'}`}>
                            {translationResult.suggestedCard.exampleAr}
                          </p>
                        )}
                      </div>
                    )}

                    {translationResult.suggestedCard.usageContext && (
                      <div className="rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5 text-xs sm:text-sm space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-bold text-violet-950 dark:text-violet-100">
                          <span>
                            <span className="font-extrabold text-violet-800 dark:text-violet-300">المرادف: </span>
                            <strong dir="ltr" className="font-en text-black dark:text-white">
                              {translationResult.suggestedCard.usageContext.synonym}
                            </strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            <span className="font-extrabold text-violet-800 dark:text-violet-300">تعبير شائع: </span>
                            <strong dir="ltr" className="font-en text-black dark:text-white">
                              {translationResult.suggestedCard.usageContext.collocation}
                            </strong>{' '}
                            <span className="text-blue-700 dark:text-sky-300">
                              ({translationResult.suggestedCard.usageContext.collocationAr})
                            </span>
                          </span>
                        </div>
                        <p className="font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                          <span className="font-extrabold text-violet-700 dark:text-violet-300">الشرح: </span>
                          {translationResult.suggestedCard.usageContext.dailySituationAr}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {savedNotice && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                    <span>{savedNotice}</span>
                    <button
                      type="button"
                      onClick={onGoToFlashcards}
                      className="underline font-semibold hover:text-emerald-950 dark:hover:text-emerald-200 cursor-pointer"
                    >
                      افتح البطاقات
                    </button>
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}

        {/* Inline Extracted Vocabulary Tray */}
        {(extractTextError || extractedFromText.length > 0) && (
          <div className="rounded-xl border border-blue-200/80 dark:border-sky-800/60 bg-blue-50/40 dark:bg-sky-950/20 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  الكلمات المستخرجة بسياق «{activeSpecialtyMeta.label}» ({extractedFromText.length})
                </h3>
              </div>
              {extractedFromText.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveAllExtractedFromText}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>حفظ كل المستخرج كبطاقات</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExtractedFromText([]);
                      setExtractTextError(null);
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
                  >
                    إخفاء
                  </button>
                </div>
              )}
            </div>

            {extractTextError && (
              <p className="text-xs text-rose-700 dark:text-rose-400">{extractTextError}</p>
            )}

            {extractedFromText.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {extractedFromText.map((item) => {
                  const isSaved = existingWordsLower.has(item.word.toLowerCase());
                  const colors = getAutoWordColorClasses(autoColorCards, item.level);
                  return (
                    <div
                      key={item.word}
                      className={`rounded-xl border p-3.5 space-y-2 ${colors.cardSurfaceClass}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 dir="ltr" className={`font-en text-base font-extrabold ${colors.wordClass}`}>
                            {item.word}
                          </h4>
                          <p className={`text-xs sm:text-sm font-bold ${colors.meaningClass}`}>
                            {item.arabicMeaning}
                          </p>
                        </div>
                        {isSaved ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            <Check className="h-3.5 w-3.5" />
                            <span>محفوظة</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSaveCard(item)}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer shrink-0"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>حفظ</span>
                          </button>
                        )}
                      </div>
                      {renderDualDialectBadgesAndAudio(item)}
                      {item.exampleEn && (
                        <div className="text-xs space-y-0.5 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                          <p dir="ltr" className={`font-en text-left ${colors.exampleEnClass}`}>
                            {item.exampleEn}
                          </p>
                          {item.exampleAr && (
                            <p className={colors.exampleArClass}>{item.exampleAr}</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Unified Dictionary Results Grid (driven by the single search bar above) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <BookOpen className="h-5 w-5 text-blue-600 dark:text-sky-400 shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              {openedSavedFileLabel
                ? `قاموس مفتوح من: ${openedSavedFileLabel}`
                : unifiedQuery.trim()
                  ? `نتائج البحث في القواميس لـ «${unifiedQuery.trim()}»`
                  : specialty === 'general'
                    ? `القاموس الشامل (${builtInTotalCount.toLocaleString('ar-EG')} كلمة · بدون إنترنت)`
                    : `قاموس تخصص: ${activeSpecialtyMeta.label}`}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              ({filteredEntries.length} كلمة)
            </span>
            {openedSavedFileLabel && (
              <button
                type="button"
                onClick={loadBuiltInGeneralDictionary}
                className="text-xs font-bold text-blue-600 dark:text-sky-400 underline cursor-pointer"
              >
                العودة إلى البحث العام ({builtInTotalCount})
              </button>
            )}
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 self-start sm:self-auto">
            {(['all', 'beginner', 'intermediate', 'advanced'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setSelectedLevel(lvl)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedLevel === lvl
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {lvl === 'all' ? 'كل المستويات' : LEVEL_ARABIC_LABELS[lvl]}
              </button>
            ))}
          </div>
        </div>

        {/* Stepped & Graduated Speech Speed Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-3.5 py-2">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            سرعة النطق وتدرجها في القاموس ({speechRate}x):
          </span>
          <SpeechSpeedControls compact rate={speechRate} onChangeRate={setSpeechRate} />
        </div>

        {/* Batch Selection & One-Click Dictionary Word Extraction Bar */}
        {!isLoadingDict && filteredEntries.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleSelectAllVisible}
                disabled={visibleUnsavedCount === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-400 disabled:opacity-50 cursor-pointer"
              >
                <CheckSquare className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                <span>تحديد غير المحفوظ ({visibleUnsavedCount})</span>
              </button>
              {selectedDictWords.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDictWords(new Set())}
                  className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                >
                  إلغاء التحديد
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={selectedDictWords.size === 0}
              onClick={handleSaveSelectedDictWords}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-45 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>استخراج وحفظ المحدد كبطاقات ({selectedDictWords.size})</span>
            </button>
          </div>
        )}

        {batchNotice && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            <span>{batchNotice}</span>
            <button
              type="button"
              onClick={onGoToFlashcards}
              className="underline font-semibold hover:text-emerald-950 dark:hover:text-emerald-200 cursor-pointer"
            >
              عرض البطاقات الآن
            </button>
          </div>
        )}

        {/* Dictionary Entries Grid */}
        {isLoadingDict ? (
          <div className="flex items-center justify-center py-12 text-sm text-slate-500 dark:text-slate-400 gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span>جارٍ تحميل القاموس واللهجتين...</span>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="py-10 text-center space-y-3 text-sm text-slate-500 dark:text-slate-400">
            <p>
              لا توجد نتائج مطابقة في القاموس الحالي — يمكنك الضغط على «بحث وترجمة» بالأعلى للترجمة أو التبديل إلى البحث العام الشامل.
            </p>
            {specialty !== 'general' && (
              <button
                type="button"
                onClick={loadBuiltInGeneralDictionary}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
              >
                <span>البحث في القاموس العام الشامل ({builtInTotalCount} كلمة)</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {paginatedEntries.map((entry) => {
                const lower = entry.word.toLowerCase();
                const isSaved = existingWordsLower.has(lower);
                const isSelected = selectedDictWords.has(lower);
                const colors = getAutoWordColorClasses(autoColorCards, entry.level);

                return (
                  <article
                    key={`${entry.word}-${entry.category}`}
                    className={`flex flex-col justify-between rounded-xl border p-4 space-y-3 transition-colors ${
                      isSelected
                        ? 'ring-2 ring-blue-500/70 dark:ring-sky-400/70 ' + colors.cardSurfaceClass
                        : colors.cardSurfaceClass
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            {!isSaved && (
                              <button
                                type="button"
                                onClick={() => toggleSelectDictWord(lower)}
                                aria-label={`تحديد ${entry.word}`}
                                className="p-1 text-slate-500 hover:text-blue-600 dark:hover:text-sky-400 cursor-pointer"
                              >
                                {isSelected ? (
                                  <CheckSquare className="h-5 w-5 text-blue-600 dark:text-sky-400" />
                                ) : (
                                  <Square className="h-5 w-5" />
                                )}
                              </button>
                            )}
                            <h3 dir="ltr" className={`font-en text-xl font-extrabold ${colors.wordClass}`}>
                              {entry.word}
                            </h3>
                          </div>
                          <div className="mt-2 inline-block max-w-full rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-3 py-1.5">
                            <p className={`text-sm sm:text-base font-extrabold ${colors.meaningClass}`}>
                              <span className="text-blue-600 dark:text-sky-400 text-xs font-extrabold ms-1">
                                المعنى:
                              </span>{' '}
                              {entry.arabicMeaning}
                            </p>
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400">
                            <span>{POS_ARABIC_LABELS[entry.partOfSpeech]}</span>
                            <span aria-hidden="true">·</span>
                            <span>{LEVEL_ARABIC_LABELS[entry.level]}</span>
                            <span aria-hidden="true">·</span>
                            <span>{entry.category}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isSaved ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-2 text-xs sm:text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                              <Check className="h-4 w-4" />
                              <span>في كلماتي</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSaveCard(entry)}
                              className="inline-flex items-center gap-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 min-h-[42px] text-xs font-extrabold text-slate-900 dark:text-slate-100 hover:border-blue-500 hover:text-blue-700 dark:hover:text-sky-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Plus className="h-4 w-4" />
                              <span>إضافة لكلماتي</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {renderDualDialectBadgesAndAudio(entry)}

                      {entry.exampleEn && (
                        <div className="mt-3 rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-3 space-y-1">
                          <span className="block text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                            المثال:
                          </span>
                          <p dir="ltr" className={`font-en text-sm font-bold text-left ${colors.exampleEnClass}`}>
                            {entry.exampleEn}
                          </p>
                          {entry.exampleAr && (
                            <p className={`text-sm font-bold ${colors.exampleArClass}`}>{entry.exampleAr}</p>
                          )}
                        </div>
                      )}

                      {entry.usageContext && (
                        <div className="mt-2.5 rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3 py-2.5 text-xs sm:text-sm space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-bold text-violet-950 dark:text-violet-100">
                            <span>
                              <span className="font-extrabold text-violet-800 dark:text-violet-300">مرادف: </span>
                              <strong dir="ltr" className="font-en text-black dark:text-white">
                                {entry.usageContext.synonym}
                              </strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              <span className="font-extrabold text-violet-800 dark:text-violet-300">تعبير: </span>
                              <strong dir="ltr" className="font-en text-black dark:text-white">
                                {entry.usageContext.collocation}
                              </strong>{' '}
                              <span className="text-blue-700 dark:text-sky-300">
                                ({entry.usageContext.collocationAr})
                              </span>
                            </span>
                          </div>
                          <p className="font-bold text-violet-900 dark:text-violet-200 leading-relaxed">
                            <span className="font-extrabold text-violet-700 dark:text-violet-300">الشرح: </span>
                            {entry.usageContext.dailySituationAr}
                          </p>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  عرض {(safePage - 1) * PAGE_SIZE + 1} –{' '}
                  {Math.min(safePage * PAGE_SIZE, filteredEntries.length)} من أصل{' '}
                  {filteredEntries.length} كلمة · صفحة {safePage} من {totalPages}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                    <span>السابق</span>
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                  >
                    <span>التالي</span>
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* App-Path Saved Dictionaries Manager (`data/dictionaries/`) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <FolderOpen className="h-5 w-5 text-blue-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                القواميس المحفوظة في مسار التطبيق
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                عند تنزيل أي قاموس يتم حفظ نسخة تلقائياً داخل مجلد التطبيق:{' '}
                <code dir="ltr" className="font-mono text-slate-800 dark:text-slate-200">
                  {appDictDirectory}/
                </code>
              </p>
            </div>
          </div>
        </div>

        {savedAppDictionaries.length === 0 ? (
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 py-3">
            لم يتم تنزيل أو حفظ قواميس في مسار التطبيق بعد — اضغط «CSV» أو «JSON» بالأعلى لحفظ القاموس الحالي هنا.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
            {savedAppDictionaries.map((file) => (
              <div
                key={file.fileName}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p dir="ltr" className="font-mono text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                    {file.relativePath}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{file.specialtyLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{file.entryCount} كلمة</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(file.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{file.format.toUpperCase()}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleOpenSavedAppDictionary(file.fileName)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-blue-400 cursor-pointer"
                  >
                    عرض في القاموس
                  </button>
                  <a
                    href={apiUrl(`/api/dictionary/saved/${encodeURIComponent(file.fileName)}/download`)}
                    download={file.fileName}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-blue-700 dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>تنزيل</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSavedAppDictionary(file.fileName)}
                    aria-label={`حذف ${file.fileName}`}
                    className="rounded-lg border border-red-200 dark:border-rose-900/60 p-1.5 text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
