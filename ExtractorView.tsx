import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileText,
  Image as ImageIcon,
  Loader2,
  PenTool,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Type as TypeIcon,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  ExtractedWordCandidate,
  InputMode,
  LEVEL_ARABIC_LABELS,
  POS_ARABIC_LABELS,
  SavedSourceFile,
  VoiceName,
} from '../types/vocab';
import { speakEnglish } from '../utils/audioPlayer';
import {
  compressImageFile,
  formatFileSize,
  prepareDocumentForUpload,
  type PreparedDocumentResult,
} from '../utils/fileCompressor';
import {
  mergeRemoteDictionaryIntoOfflineCache,
  translateOfflineDictionary,
} from '../utils/offlineDictionary';
import { getAutoWordColorClasses } from '../utils/studyLevel';
import {
  HandwritingPad,
  type HandwritingLookupResult,
  type HandwritingRecognizeResponse,
} from './HandwritingPad';
import { SemanticColorLegend } from './SemanticColorLegend';
import {
  extractVocabWithLocalAi,
  hasReadyLocalAi,
  shouldPreferLocalAiFirst,
  translateWithLocalAi,
} from '../utils/localAi';

const SAMPLE_EXTRACTION_TEXTS: Array<{ label: string; text: string }> = [
  {
    label: 'مقال تقني قصير',
    text: 'Modern artificial intelligence relies on resilient infrastructure and scalable algorithms to process vast datasets efficiently.',
  },
  {
    label: 'محادثة سفر',
    text: 'Excuse me, could you tell me where the boarding gate is? My flight has a brief layover before reaching the final destination.',
  },
  {
    label: 'قائمة كلمات',
    text: 'articulate, collaborate, deadline, milestone, strategy, sustainable, innovative',
  },
];

interface ExtractorViewProps {
  existingWordsLower: Set<string>;
  existingDecks: string[];
  selectedVoice: VoiceName;
  autoColorCards?: boolean;
  subscribersCount: number | null;
  onSaveWords: (candidates: ExtractedWordCandidate[], deckName: string) => number;
  onRecordSavedFile?: (record: Omit<SavedSourceFile, 'id' | 'createdAt'>) => void;
  onGoToFlashcards: () => void;
  onGoToList: () => void;
}

interface CandidateRow extends ExtractedWordCandidate {
  tempId: string;
  selected: boolean;
  alreadySaved: boolean;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المحدد.'));
    reader.readAsDataURL(file);
  });
}

export function ExtractorView({
  existingWordsLower,
  existingDecks,
  selectedVoice,
  autoColorCards = true,
  subscribersCount,
  onSaveWords,
  onRecordSavedFile,
  onGoToFlashcards,
  onGoToList,
}: ExtractorViewProps) {
  const [mode, setMode] = useState<InputMode | 'handwriting'>('text');
  const [textInput, setTextInput] = useState('');

  // Handwriting & word search state
  const [handwritingQuery, setHandwritingQuery] = useState('');
  const [handwritingAlternatives, setHandwritingAlternatives] = useState<string[]>([]);
  const [handwritingLookup, setHandwritingLookup] = useState<HandwritingLookupResult | null>(null);
  const [isSearchingWord, setIsSearchingWord] = useState(false);
  const [savedQuickWordNotice, setSavedQuickWordNotice] = useState<string | null>(null);

  // Image state
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageCompressionNote, setImageCompressionNote] = useState<string | null>(null);
  const [isCompressingMedia, setIsCompressingMedia] = useState(false);

  // Document / PDF file state
  const [docFile, setDocFile] = useState<File | null>(null);
  const [preparedDoc, setPreparedDoc] = useState<PreparedDocumentResult | null>(null);
  const [docCompressionNote, setDocCompressionNote] = useState<string | null>(null);
  const [preserveFormatting, setPreserveFormatting] = useState(true);

  // Extraction state
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractProgressNote, setExtractProgressNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sourceSummary, setSourceSummary] = useState<string | null>(null);
  const [preservedLayoutText, setPreservedLayoutText] = useState<string | null>(null);
  const [showFormattedPreview, setShowFormattedPreview] = useState(false);
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [targetDeck, setTargetDeck] = useState('مفردات جديدة');
  const [savedBannerCount, setSavedBannerCount] = useState<number | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  // Allow pasting an image from clipboard when in image mode
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (mode !== 'image') return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            handleImageSelected(blob);
            e.preventDefault();
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  });

  async function handleImageSelected(file: File) {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('يرجى اختيار ملف صورة صالح (PNG, JPG, WebP).');
      return;
    }
    if (file.size > 60 * 1024 * 1024) {
      setErrorMsg('حجم الصورة يتجاوز الحد الأقصى المسموح (60 ميجابايت).');
      return;
    }
    setErrorMsg(null);
    setIsCompressingMedia(true);
    try {
      const compressed = await compressImageFile(file);
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
      setImageFile(compressed.file);
      setImagePreviewUrl(URL.createObjectURL(compressed.file));
      setImageCompressionNote(compressed.summaryText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تجهيز الصورة.');
    } finally {
      setIsCompressingMedia(false);
    }
  }

  async function handleDocSelected(file: File) {
    const allowedExt = ['.txt', '.md', '.csv', '.json', '.pdf', '.docx'];
    const lowerName = file.name.toLowerCase();
    const isAllowed =
      allowedExt.some((ext) => lowerName.endsWith(ext)) ||
      file.type.startsWith('text/') ||
      file.type === 'application/pdf';

    if (!isAllowed) {
      setErrorMsg('نوع الملف غير مدعوم. الصيغ المدعومة: PDF, DOCX, TXT, MD, CSV.');
      return;
    }
    if (file.size > 60 * 1024 * 1024) {
      setErrorMsg('حجم الملف يتجاوز الحد الأقصى المسموح (60 ميجابايت).');
      return;
    }
    setErrorMsg(null);
    setDocFile(file);
    setPreparedDoc(null);
    setDocCompressionNote('جارٍ فحص وضغط الملف تلقائياً...');
    setIsCompressingMedia(true);
    try {
      const prepared = await prepareDocumentForUpload(file);
      setPreparedDoc(prepared);
      setDocCompressionNote(prepared.summaryText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تجهيز الملف للرفع.');
      setDocCompressionNote(null);
    } finally {
      setIsCompressingMedia(false);
    }
  }

  async function uploadPreparedDocument(prepared: PreparedDocumentResult): Promise<{
    error?: string;
    sourceSummary?: string;
    preservedLayoutText?: string;
    words?: ExtractedWordCandidate[];
  }> {
    const SINGLE_REQUEST_LIMIT = 9 * 1024 * 1024;
    const CHUNK_SIZE = 5 * 1024 * 1024;

    const commonHeaders: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(prepared.fileName),
      'X-Mime-Type': prepared.mimeType,
      'X-Compressed': prepared.isGzipped ? 'gzip' : 'none',
      'X-Preserve-Formatting': preserveFormatting ? 'true' : 'false',
    };

    if (prepared.bytes.byteLength <= SINGLE_REQUEST_LIMIT) {
      const bodySlice = new Uint8Array(prepared.bytes.byteLength);
      bodySlice.set(prepared.bytes);
      const response = await fetch('/api/extract-vocab-file', {
        method: 'POST',
        headers: commonHeaders,
        body: bodySlice.buffer,
      });
      const data = (await response.json()) as {
        error?: string;
        sourceSummary?: string;
        preservedLayoutText?: string;
        words?: ExtractedWordCandidate[];
      };
      if (!response.ok) {
        throw new Error(data.error || 'حدث خطأ أثناء تحليل الملف بالذكاء الاصطناعي.');
      }
      return data;
    }

    // Chunked upload for large files (> 9MB after compression, up to 60MB)
    const uploadId = crypto.randomUUID();
    const total = prepared.bytes.byteLength;
    let offset = 0;

    while (offset < total) {
      const end = Math.min(total, offset + CHUNK_SIZE);
      const chunkSlice = prepared.bytes.slice(offset, end);
      const pct = Math.min(99, Math.round((end / total) * 100));
      setExtractProgressNote(`جارٍ رفع الملف المضغوط (${pct}%)...`);

      const chunkRes = await fetch('/api/extract-vocab-chunk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Upload-Id': uploadId,
        },
        body: chunkSlice.buffer,
      });
      const chunkData = (await chunkRes.json()) as { error?: string };
      if (!chunkRes.ok) {
        throw new Error(chunkData.error || 'تعذر رفع جزء من الملف.');
      }
      offset = end;
    }

    setExtractProgressNote('اكتمل الرفع! جارٍ استخراج الكلمات بالذكاء الاصطناعي...');
    const finalRes = await fetch('/api/extract-vocab-file', {
      method: 'POST',
      headers: {
        ...commonHeaders,
        'X-Upload-Id': uploadId,
      },
    });
    const data = (await finalRes.json()) as {
      error?: string;
      sourceSummary?: string;
      preservedLayoutText?: string;
      words?: ExtractedWordCandidate[];
    };
    if (!finalRes.ok) {
      throw new Error(data.error || 'حدث خطأ أثناء تحليل الملف بالذكاء الاصطناعي.');
    }
    return data;
  }

  async function handleExtract() {
    setErrorMsg(null);
    setSavedBannerCount(null);
    setExtractProgressNote(null);
    setIsExtracting(true);

    try {
      let data: {
        error?: string;
        sourceSummary?: string;
        preservedLayoutText?: string;
        words?: ExtractedWordCandidate[];
      };

      if (mode === 'text' || mode === 'handwriting') {
        const sourceText = mode === 'handwriting' ? handwritingQuery.trim() : textInput.trim();
        if (!sourceText) {
          throw new Error(
            mode === 'handwriting'
              ? 'اكتب الكلمة بخط اليد واضغط «قراءة الكلمة والبحث»، أو اكتبها في خانة البحث أولاً.'
              : 'يرجى كتابة أو لصق نص أو كلمات إنجليزية أولاً.'
          );
        }
        if (shouldPreferLocalAiFirst()) {
          data = await extractVocabWithLocalAi(sourceText);
        } else {
          try {
            const response = await fetch('/api/extract-vocab', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mode: 'text', text: sourceText }),
            });
            data = (await response.json().catch(() => ({}))) as typeof data;
            if (!response.ok) {
              throw new Error(data.error || 'حدث خطأ أثناء تحليل المحتوى بالذكاء الاصطناعي.');
            }
          } catch (cloudErr) {
            if (hasReadyLocalAi()) {
              data = await extractVocabWithLocalAi(sourceText);
            } else {
              throw cloudErr;
            }
          }
        }
      } else if (mode === 'image') {
        if (!imageFile) {
          throw new Error('يرجى اختيار أو لصق صورة تحتوي على كلمات إنجليزية.');
        }
        const base64Data = await fileToBase64(imageFile);
        const response = await fetch('/api/extract-vocab', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'image',
            fileName: imageFile.name,
            mimeType: imageFile.type,
            base64Data,
          }),
        });
        data = (await response.json()) as typeof data;
        if (!response.ok) {
          throw new Error(data.error || 'حدث خطأ أثناء تحليل الصورة بالذكاء الاصطناعي.');
        }
      } else {
        if (!docFile) {
          throw new Error('يرجى اختيار ملف أولاً.');
        }
        const prepared = preparedDoc || (await prepareDocumentForUpload(docFile));
        data = await uploadPreparedDocument(prepared);
      }

      const rows: CandidateRow[] = (data.words ?? []).map((w, idx) => {
        const alreadySaved = existingWordsLower.has(w.word.trim().toLowerCase());
        return {
          ...w,
          tempId: `${Date.now()}-${idx}`,
          selected: !alreadySaved,
          alreadySaved,
        };
      });

      setSourceSummary(data.sourceSummary || null);
      setPreservedLayoutText(
        preserveFormatting && data.preservedLayoutText ? data.preservedLayoutText : null
      );
      setShowFormattedPreview(false);
      setCandidates(rows);

      if (rows.length > 0 && onRecordSavedFile) {
        const rawSnippet = mode === 'handwriting' ? handwritingQuery : textInput;
        const cleanSnippet = rawSnippet.trim().replace(/\s+/g, ' ');
        const isTextLike = mode === 'text' || mode === 'handwriting';
        const title = isTextLike
          ? `${mode === 'handwriting' ? 'خط يد: ' : 'نص: '}${cleanSnippet.slice(0, 48)}${cleanSnippet.length > 48 ? '...' : ''}`
          : mode === 'image'
            ? imageFile?.name || 'صورة مستخرجة'
            : docFile?.name || 'ملف مستخرج';
        const fileSizeBytes =
          mode === 'image' ? imageFile?.size : mode === 'file' ? docFile?.size : undefined;

        onRecordSavedFile({
          title,
          mode: isTextLike ? 'text' : mode,
          ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
          sourceSummary: data.sourceSummary || `تم استخراج ${rows.length} كلمة`,
          preservedLayoutText:
            preserveFormatting && data.preservedLayoutText
              ? data.preservedLayoutText.slice(0, 3500)
              : isTextLike
                ? cleanSnippet.slice(0, 2000)
                : undefined,
          wordsCount: rows.length,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر استخراج الكلمات.');
    } finally {
      setIsExtracting(false);
      setExtractProgressNote(null);
    }
  }

  async function runInstantWordLookup(
    rawQuery: string,
    preloadedLookup?: HandwritingLookupResult
  ) {
    const clean = rawQuery.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    setSavedQuickWordNotice(null);
    setErrorMsg(null);

    // 1. Check local client dictionary first for instant offline match
    const offline = translateOfflineDictionary(clean, 'auto');
    if (!offline.isNotFound && offline.suggestedCard) {
      setHandwritingLookup({
        ...offline,
        lookupSource: 'local',
      });
      return;
    }

    // 2. Use preloaded server result if it already resolved locally or via automatic AI fallback
    if (preloadedLookup && !preloadedLookup.isNotFound && preloadedLookup.suggestedCard) {
      if (preloadedLookup.suggestedCard.arabicMeaning?.trim()) {
        mergeRemoteDictionaryIntoOfflineCache([
          { ...preloadedLookup.suggestedCard, specialty: 'general' },
        ]);
      }
      setHandwritingLookup(preloadedLookup);
      return;
    }

    // 3. Not found in local dictionary -> automatically switch to Local AI (if preferred/offline) or Cloud AI
    setIsSearchingWord(true);
    setHandwritingLookup(null);
    try {
      if (shouldPreferLocalAiFirst()) {
        const localRes = await translateWithLocalAi({
          text: clean,
          direction: 'auto',
          specialty: 'general',
        });
        setHandwritingLookup(localRes);
        return;
      }

      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean, direction: 'auto', specialty: 'general' }),
      });
      const data = (await res.json().catch(() => ({}))) as HandwritingLookupResult & {
        error?: string;
      };
      if (res.ok && data.translatedText) {
        if (!data.isNotFound && data.suggestedCard?.arabicMeaning?.trim()) {
          mergeRemoteDictionaryIntoOfflineCache([
            { ...data.suggestedCard, specialty: 'general' },
          ]);
        }
        setHandwritingLookup(data);
      } else if (hasReadyLocalAi()) {
        const localRes = await translateWithLocalAi({
          text: clean,
          direction: 'auto',
          specialty: 'general',
        });
        setHandwritingLookup(localRes);
      } else {
        setHandwritingLookup(offline);
      }
    } catch {
      if (hasReadyLocalAi()) {
        try {
          const localRes = await translateWithLocalAi({
            text: clean,
            direction: 'auto',
            specialty: 'general',
          });
          setHandwritingLookup(localRes);
          return;
        } catch {
          // fall through
        }
      }
      setHandwritingLookup(offline);
    } finally {
      setIsSearchingWord(false);
    }
  }

  function handleHandwritingRecognized(res: HandwritingRecognizeResponse) {
    setErrorMsg(null);
    setSavedQuickWordNotice(null);
    setHandwritingQuery(res.recognizedText);
    setHandwritingAlternatives(res.alternatives ?? []);
    void runInstantWordLookup(res.recognizedText, res.lookupResult);
  }

  function handleSaveQuickCard(card: ExtractedWordCandidate) {
    const cleanDeck = targetDeck.trim() || 'مفردات جديدة';
    const added = onSaveWords([card], cleanDeck);
    if (added > 0) {
      setSavedQuickWordNotice(`تم حفظ كلمة «${card.word}» في قائمتك (${cleanDeck}).`);
    } else {
      setSavedQuickWordNotice(`كلمة «${card.word}» محفوظة مسبقاً في قائمتك.`);
    }
  }

  function handlePushQuickCardToReview(card: ExtractedWordCandidate) {
    const lower = card.word.trim().toLowerCase();
    setCandidates((prev) => {
      if (prev.some((c) => c.word.trim().toLowerCase() === lower)) return prev;
      return [
        {
          ...card,
          tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          selected: true,
          alreadySaved: existingWordsLower.has(lower),
        },
        ...prev,
      ];
    });
  }

  function toggleSelect(tempId: string) {
    setCandidates((prev) =>
      prev.map((c) => (c.tempId === tempId ? { ...c, selected: !c.selected } : c))
    );
  }

  function updateMeaning(tempId: string, newMeaning: string) {
    setCandidates((prev) =>
      prev.map((c) => (c.tempId === tempId ? { ...c, arabicMeaning: newMeaning } : c))
    );
  }

  function removeCandidate(tempId: string) {
    setCandidates((prev) => prev.filter((c) => c.tempId !== tempId));
  }

  function handleSaveSelected() {
    const selected = candidates.filter((c) => c.selected && c.word.trim() && c.arabicMeaning.trim());
    if (selected.length === 0) {
      setErrorMsg('يرجى تحديد كلمة واحدة على الأقل تحتوي على معنى عربي لحفظها.');
      return;
    }
    const cleanDeck = targetDeck.trim() || 'مفردات عامة';
    const addedCount = onSaveWords(selected, cleanDeck);
    setSavedBannerCount(addedCount);
    setCandidates([]);
    setSourceSummary(null);
    setPreservedLayoutText(null);
    setShowFormattedPreview(false);
  }

  const selectedCount = candidates.filter((c) => c.selected).length;

  return (
    <section className="mx-auto max-w-[1200px] px-4 py-6 sm:py-8 sm:px-6 space-y-6">
      {/* Coordinated Header + Semantic Color Legend */}
      <div className="space-y-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-7 w-7 text-blue-600 dark:text-sky-400 shrink-0" />
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
                استخراج الكلمات الإنجليزية بالذكاء الاصطناعي
              </h1>
            </div>
            <p className="mt-2 text-sm sm:text-base font-bold leading-relaxed text-slate-800 dark:text-slate-200">
              أضف كلماتك بكتابة نص أو رفع صورة أو مستند، وسيقوم التطبيق مجاناً باستخراج المفردات مع
              ترجمتها للعربية ونطقها الصوتي وجمل الأمثلة لحفظها في بطاقاتك.
            </p>
          </div>
          {subscribersCount !== null && (
            <div className="shrink-0 rounded-xl border border-blue-200 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-4 py-2.5 text-center tabular-nums">
              <p className="text-xs font-extrabold text-blue-800 dark:text-sky-300">المشتركون بالتطبيق</p>
              <p className="mt-0.5 text-xl font-extrabold text-black dark:text-white">{subscribersCount}</p>
            </div>
          )}
        </div>
        <SemanticColorLegend />
      </div>

      {/* Saved Success Feedback Banner */}
      {savedBannerCount !== null && (
        <div
          role="status"
          className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/35 px-5 py-4"
        >
          <div className="flex items-center gap-3 text-emerald-900 dark:text-emerald-200">
            <Check className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <p className="text-sm font-semibold">
                {savedBannerCount > 0
                  ? `تم حفظ ${savedBannerCount} كلمة جديدة في قائمتك بنجاح.`
                  : 'جميع الكلمات المحددة محفوظة مسبقاً في قائمتك.'}
              </p>
              <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
                يمكنك البدء فوراً بالتدرب عليها في البطاقات التعليمية أو مراجعة القائمة.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onGoToList}
              className="rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              عرض القائمة
            </button>
            <button
              type="button"
              onClick={onGoToFlashcards}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              ابدأ بالبطاقات الآن
            </button>
          </div>
        </div>
      )}

      {/* Two-zone Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Input Zone (5 cols on desktop) */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
          {/* Segmented Input Mode Tabs (Harmonious Colors + 44px Touch Targets) */}
          <div
            role="tablist"
            aria-label="طريقة إدخال الكلمات"
            className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-800/80 p-1.5 mb-5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'text'}
              onClick={() => {
                setMode('text');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 min-h-[44px] text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
                mode === 'text'
                  ? 'border-blue-700 bg-blue-600 text-white shadow-xs font-extrabold'
                  : 'border-blue-200 dark:border-sky-800/60 bg-blue-50/70 dark:bg-sky-950/30 text-blue-900 dark:text-sky-200 font-bold hover:bg-blue-100'
              }`}
            >
              <TypeIcon className="h-4 w-4 shrink-0" />
              <span>كتابة نص</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'handwriting'}
              onClick={() => {
                setMode('handwriting');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 min-h-[44px] text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
                mode === 'handwriting'
                  ? 'border-amber-700 bg-amber-600 text-white shadow-xs font-extrabold'
                  : 'border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 font-bold hover:bg-amber-100'
              }`}
            >
              <PenTool className="h-4 w-4 shrink-0" />
              <span>خط اليد</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'image'}
              onClick={() => {
                setMode('image');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 min-h-[44px] text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
                mode === 'image'
                  ? 'border-violet-700 bg-violet-600 text-white shadow-xs font-extrabold'
                  : 'border-violet-200 dark:border-violet-800/60 bg-violet-50/70 dark:bg-violet-950/30 text-violet-900 dark:text-violet-200 font-bold hover:bg-violet-100'
              }`}
            >
              <ImageIcon className="h-4 w-4 shrink-0" />
              <span>صورة</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'file'}
              onClick={() => {
                setMode('file');
                setErrorMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 min-h-[44px] text-xs sm:text-sm transition-all cursor-pointer whitespace-nowrap ${
                mode === 'file'
                  ? 'border-emerald-700 bg-emerald-600 text-white shadow-xs font-extrabold'
                  : 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 font-bold hover:bg-emerald-100'
              }`}
            >
              <FileText className="h-4 w-4 shrink-0" />
              <span>ملف / PDF</span>
            </button>
          </div>

          {/* Mode 1: Text Input */}
          {mode === 'text' && (
            <div className="space-y-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label
                    htmlFor="vocab-text-input"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    اكتب كلمات إنجليزية أو الصق فقرة أو مقالاً
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('handwriting');
                      setErrorMsg(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-xs font-bold text-amber-900 dark:text-amber-300 hover:bg-amber-100 transition-colors cursor-pointer"
                  >
                    <PenTool className="h-3.5 w-3.5" />
                    <span>ابحث بالكتابة بخط اليد</span>
                  </button>
                </div>
                <textarea
                  id="vocab-text-input"
                  dir="ltr"
                  rows={7}
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Example: resilient, paradigm shift, articulate... or paste any English paragraph here."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 px-3.5 py-3 text-sm font-en text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
                />
              </div>

              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">أو جرّب نموذجاً جاهزاً:</p>
                <div className="flex flex-wrap gap-2">
                  {SAMPLE_EXTRACTION_TEXTS.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      onClick={() => setTextInput(sample.text)}
                      className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-300 hover:bg-blue-50/60 dark:hover:bg-sky-950/40 hover:text-blue-800 dark:hover:text-sky-300 transition-colors cursor-pointer"
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Mode 2: Handwriting Input & Instant Word Search */}
          {mode === 'handwriting' && (
            <div className="space-y-4">
              {/* Instant Search Input linked to Handwriting Recognition */}
              <div className="space-y-2">
                <label
                  htmlFor="handwriting-search-input"
                  className="block text-sm font-bold text-slate-800 dark:text-slate-200"
                >
                  البحث عن كلمة بالكتابة اليدوية أو النص:
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id="handwriting-search-input"
                      type="search"
                      dir="auto"
                      value={handwritingQuery}
                      onChange={(e) => setHandwritingQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void runInstantWordLookup(handwritingQuery);
                        }
                      }}
                      placeholder="ستظهر الكلمة المكتوبة باليد هنا أو اكتب للبحث..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 ps-9 pe-3 py-2.5 min-h-[44px] text-sm font-bold text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-amber-500 focus:bg-white dark:focus:bg-slate-950 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isSearchingWord || !handwritingQuery.trim()}
                    onClick={() => void runInstantWordLookup(handwritingQuery)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-blue-600 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-extrabold text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-45 transition-colors cursor-pointer shrink-0"
                  >
                    {isSearchingWord ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                    <span>بحث</span>
                  </button>
                </div>

                {/* Alternative handwriting candidate chips */}
                {handwritingAlternatives.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      تخمينات أخرى:
                    </span>
                    {handwritingAlternatives.map((alt) => (
                      <button
                        key={alt}
                        type="button"
                        onClick={() => {
                          setHandwritingQuery(alt);
                          void runInstantWordLookup(alt);
                        }}
                        className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/35 px-2.5 py-1 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 cursor-pointer"
                      >
                        {alt}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Touch & Mouse Handwriting Canvas */}
              <HandwritingPad
                onRecognized={handleHandwritingRecognized}
                onError={(msg) => setErrorMsg(msg || null)}
                recognizeButtonLabel="قراءة الكلمة المكتوبة والبحث عنها"
              />

              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                يتم البحث أولاً في القاموس المحلي، وإذا لم توجد الكلمة يتحول البحث تلقائياً إلى الذكاء الاصطناعي.
              </p>

              {/* Quick Word Search Result Card */}
              {savedQuickWordNotice && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs font-bold text-emerald-900 dark:text-emerald-200"
                >
                  {savedQuickWordNotice}
                </div>
              )}

              {isSearchingWord && !handwritingLookup && (
                <div className="rounded-xl border border-violet-200 dark:border-violet-800/80 bg-violet-50/60 dark:bg-violet-950/25 p-4 flex items-center gap-2.5 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0 text-violet-600 dark:text-violet-400" />
                  <span>الكلمة غير موجودة بالقاموس المحلي — جارٍ البحث تلقائياً بالذكاء الاصطناعي...</span>
                </div>
              )}

              {handwritingLookup && (
                <div className="rounded-xl border border-blue-200 dark:border-sky-800/80 bg-blue-50/45 dark:bg-sky-950/25 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-blue-800 dark:text-sky-300">
                        نتيجة البحث الفورية
                      </span>
                      {!handwritingLookup.isNotFound && (
                        handwritingLookup.lookupSource === 'ai' ||
                        handwritingLookup.translationMode === 'ai-dictionary' ||
                        handwritingLookup.translationMode?.startsWith('gemini-') ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-violet-200 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/45 px-2 py-0.5 text-[11px] font-extrabold text-violet-800 dark:text-violet-200">
                            <Sparkles className="h-3 w-3" />
                            <span>تلقائي بالذكاء الاصطناعي (غير موجودة بالقاموس المحلي)</span>
                          </span>
                        ) : handwritingLookup.lookupSource === 'local' ||
                          handwritingLookup.translationMode === 'builtin-dictionary' ||
                          handwritingLookup.translationMode === 'offline-dictionary' ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/45 px-2 py-0.5 text-[11px] font-extrabold text-emerald-800 dark:text-emerald-200">
                            <span>من القاموس المحلي</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-sky-800 bg-white dark:bg-slate-900 px-2 py-0.5 text-[11px] font-extrabold text-blue-700 dark:text-sky-300">
                            <span>ترجمة فورية</span>
                          </span>
                        )
                      )}
                    </div>
                    {isSearchingWord && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 dark:text-violet-300">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        جارٍ التحويل للذكاء الاصطناعي...
                      </span>
                    )}
                  </div>

                  {handwritingLookup.suggestedCard ? (
                    (() => {
                      const card = handwritingLookup.suggestedCard;
                      const alreadySaved = existingWordsLower.has(card.word.trim().toLowerCase());
                      const colors = getAutoWordColorClasses(autoColorCards, card.level, 'learning');
                      return (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span dir="ltr" className={`font-en text-lg font-extrabold ${colors.wordClass}`}>
                                {card.word}
                              </span>
                              {card.phonetic && (
                                <span dir="ltr" className="font-mono text-xs text-slate-500 dark:text-slate-400">
                                  {card.phonetic}
                                </span>
                              )}
                              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                {POS_ARABIC_LABELS[card.partOfSpeech]} · {LEVEL_ARABIC_LABELS[card.level]}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                speakEnglish({
                                  text: card.word,
                                  voice: selectedVoice,
                                  onStart: () => setSpeakingId(`hw-${card.word}`),
                                  onEnd: () => setSpeakingId(null),
                                  onError: () => setSpeakingId(null),
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                                speakingId === `hw-${card.word}`
                                  ? 'border-blue-700 bg-blue-600 text-white'
                                  : 'border-blue-200 dark:border-sky-800 bg-white dark:bg-slate-900 text-blue-800 dark:text-sky-300'
                              }`}
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              <span>نطق</span>
                            </button>
                          </div>

                          <div className="rounded-lg border border-blue-200/80 dark:border-sky-800/70 bg-white dark:bg-slate-900 px-3 py-2">
                            <p className={`text-sm sm:text-base font-extrabold ${colors.meaningClass}`}>
                              {card.arabicMeaning}
                            </p>
                          </div>

                          {card.exampleEn && (
                            <div className="rounded-lg border border-emerald-200/80 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2 space-y-0.5">
                              <p dir="ltr" className={`font-en text-xs sm:text-sm font-bold text-left ${colors.exampleEnClass}`}>
                                {card.exampleEn}
                              </p>
                              {card.exampleAr && (
                                <p className={`text-xs font-bold ${colors.exampleArClass}`}>{card.exampleAr}</p>
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {alreadySaved ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 px-3 py-1.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                                <Check className="h-3.5 w-3.5" />
                                <span>محفوظة في قائمتك</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSaveQuickCard(card)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-extrabold text-white cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>حفظ في قائمتي</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handlePushQuickCardToReview(card)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 dark:border-sky-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-blue-800 dark:text-sky-300 hover:bg-blue-50 cursor-pointer"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>إضافة لمنطقة المراجعة</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <p className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">
                      {handwritingLookup.translatedText}
                    </p>
                  )}

                  {handwritingLookup.relatedMatches && handwritingLookup.relatedMatches.length > 1 && (
                    <div className="pt-2 border-t border-blue-200/70 dark:border-sky-800/50 space-y-1.5">
                      <p className="text-[11px] font-extrabold text-slate-600 dark:text-slate-400">
                        كلمات مرتبطة في القاموس:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {handwritingLookup.relatedMatches.slice(0, 5).map((rel) => (
                          <button
                            key={rel.word}
                            type="button"
                            onClick={() => {
                              setHandwritingQuery(rel.word);
                              setHandwritingLookup({
                                ...handwritingLookup,
                                suggestedCard: rel,
                                translatedText: rel.arabicMeaning,
                              });
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-800 dark:text-slate-200 hover:border-blue-400 cursor-pointer"
                          >
                            <span dir="ltr" className="font-en">{rel.word}</span>
                            <span className="text-blue-700 dark:text-sky-400">— {rel.arabicMeaning.split('/')[0].trim()}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Mode 2: Image Input */}
          {mode === 'image' && (
            <div className="space-y-4">
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImageSelected(file);
                }}
              />

              {!imagePreviewUrl ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleImageSelected(file);
                  }}
                  onClick={() => imageInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') imageInputRef.current?.click();
                  }}
                  className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 px-6 py-10 text-center hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-sky-950/20 transition-colors cursor-pointer"
                >
                  <Upload className="h-8 w-8 text-slate-400 mb-3" />
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    اضغط لاختيار صورة أو اسحبها إلى هنا
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    صورة كتاب، صفحة، سبورة، أو لقطة شاشة (حتى 60 ميجابايت — يتم ضغطها تلقائياً لتناسب الاستخراج)
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                    <img
                      src={imagePreviewUrl}
                      alt="معاينة الصورة المرفوعة لاستخراج الكلمات"
                      referrerPolicy="no-referrer"
                      className="max-h-64 w-full object-contain mx-auto"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    <span className="truncate max-w-[220px]" dir="ltr">
                      {imageFile?.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
                        setImageFile(null);
                        setImagePreviewUrl(null);
                        setImageCompressionNote(null);
                      }}
                      className="text-red-600 dark:text-rose-400 hover:text-red-700 font-medium cursor-pointer"
                    >
                      إزالة الصورة
                    </button>
                  </div>
                  {imageCompressionNote && (
                    <p className="rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/35 px-3 py-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                      {imageCompressionNote}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Mode 3: PDF & Document File Input */}
          {mode === 'file' && (
            <div className="space-y-4">
              <input
                ref={docInputRef}
                type="file"
                accept=".pdf,.docx,.txt,.md,.csv,.json,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleDocSelected(file);
                }}
              />

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleDocSelected(file);
                }}
                onClick={() => docInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') docInputRef.current?.click();
                }}
                className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 px-6 py-10 text-center hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-sky-950/20 transition-colors cursor-pointer"
              >
                <FileText className="h-8 w-8 text-blue-600 dark:text-sky-400 mb-3" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  ارفع ملف PDF أو مستنداً أو اسحبه إلى هنا
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  يدعم قراءة ملفات PDF مجاناً بالإضافة إلى DOCX و TXT و CSV (حتى 60 ميجابايت مع ضغط تلقائي)
                </p>
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preserveFormatting}
                  onChange={(e) => setPreserveFormatting(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                />
                <span>
                  الحفاظ على تنسيق ملف PDF وترتيب الجداول والعناوين والقوائم أثناء استخراج الكلمات
                </span>
              </label>

              {docFile && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="h-4 w-4 text-blue-600 dark:text-sky-400 shrink-0" />
                      {(docFile.type === 'application/pdf' ||
                        docFile.name.toLowerCase().endsWith('.pdf')) && (
                        <span className="rounded bg-blue-100 dark:bg-sky-950/60 px-1.5 py-0.5 text-[10px] font-bold text-blue-800 dark:text-sky-300 shrink-0">
                          PDF
                        </span>
                      )}
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate" dir="ltr">
                        {docFile.name}
                      </span>
                      <span className="text-slate-400 shrink-0 tabular-nums">
                        ({formatFileSize(docFile.size)})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDocFile(null);
                        setPreparedDoc(null);
                        setDocCompressionNote(null);
                      }}
                      className="text-red-600 dark:text-rose-400 hover:text-red-700 font-medium shrink-0 ms-2 cursor-pointer"
                    >
                      إزالة
                    </button>
                  </div>
                  {docCompressionNote && (
                    <p className="rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/35 px-3 py-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                      {docCompressionNote}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Error Feedback */}
          {errorMsg && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-3 text-xs sm:text-sm text-red-800 dark:text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Primary Action */}
          <button
            type="button"
            onClick={handleExtract}
            disabled={isExtracting || isCompressingMedia}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-400 cursor-pointer"
          >
            {isCompressingMedia ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>جارٍ ضغط وتجهيز الملف...</span>
              </>
            ) : isExtracting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{extractProgressNote || 'جارٍ تحليل المحتوى واستخراج الكلمات...'}</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>استخراج الكلمات ومعانيها</span>
              </>
            )}
          </button>
        </div>

        {/* Output / Review Zone (7 cols on desktop) */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
          {candidates.length === 0 && !isExtracting && (
            <div className="flex flex-col items-center justify-center py-14 text-center px-4">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                <Sparkles className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                منطقة مراجعة الكلمات المستخرجة
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                عند الضغط على «استخراج الكلمات ومعانيها»، ستظهر هنا قائمة المفردات مع الترجمة
                العربية والنطق الصوتي ومثال تطبيقي لتراجعها قبل الحفظ.
              </p>
            </div>
          )}

          {isExtracting && (
            <div className="flex flex-col items-center justify-center py-16 text-center px-4">
              <Loader2 className="h-8 w-8 animate-spin text-blue-600 mb-3" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                يتم الآن قراءة المحتوى واستخراج المفردات مجاناً...
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                تجهيز المعاني العربية، الرموز الصوتية IPA، وجمل الأمثلة
              </p>
            </div>
          )}

          {candidates.length > 0 && !isExtracting && (
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-950 dark:text-white">
                    الكلمات المستخرجة ({candidates.length})
                  </h2>
                  {sourceSummary && (
                    <p className="mt-1.5 rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3 py-2 text-xs sm:text-sm font-bold text-violet-900 dark:text-violet-200">
                      <span className="font-extrabold text-violet-700 dark:text-violet-300">الشرح: </span>
                      {sourceSummary}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3 text-xs">
                  {preservedLayoutText && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowFormattedPreview((v) => !v)}
                        className="font-medium text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-sky-400 hover:underline cursor-pointer"
                      >
                        {showFormattedPreview ? 'إخفاء التنسيق الأصلي' : 'عرض التنسيق الأصلي'}
                      </button>
                      <span className="text-slate-300 dark:text-slate-700">|</span>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setCandidates((prev) => prev.map((c) => ({ ...c, selected: true })))
                    }
                    className="font-medium text-blue-700 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    تحديد الكل
                  </button>
                  <span className="text-slate-300 dark:text-slate-700">|</span>
                  <button
                    type="button"
                    onClick={() =>
                      setCandidates((prev) => prev.map((c) => ({ ...c, selected: false })))
                    }
                    className="font-medium text-slate-600 dark:text-slate-400 hover:underline cursor-pointer"
                  >
                    إلغاء التحديد
                  </button>
                </div>
              </div>

              {showFormattedPreview && preservedLayoutText && (
                <div className="my-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3.5">
                  <p className="mb-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    مقتطف من بنية وتنسيق المستند الأصلي:
                  </p>
                  <pre
                    dir="auto"
                    className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                  >
                    {preservedLayoutText}
                  </pre>
                </div>
              )}

              {/* Candidate List */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto my-2 pe-1">
                {candidates.map((item) => {
                  const colors = getAutoWordColorClasses(autoColorCards, item.level, 'learning');
                  return (
                    <div
                      key={item.tempId}
                      className={`py-4 transition-opacity ${
                        item.selected ? 'opacity-100' : 'opacity-55'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={() => toggleSelect(item.tempId)}
                          aria-label={`تحديد كلمة ${item.word}`}
                          className="mt-1.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600 cursor-pointer shrink-0"
                        />

                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-baseline gap-2.5">
                              <span
                                dir="ltr"
                                className={`font-en text-lg font-bold ${colors.wordClass}`}
                              >
                                {item.word}
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono" dir="ltr">
                                {item.phonetic}
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                {POS_ARABIC_LABELS[item.partOfSpeech]} · {LEVEL_ARABIC_LABELS[item.level]}
                              </span>
                              {item.alreadySaved && (
                                <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                                  · محفوظة مسبقاً
                                </span>
                              )}
                            </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  speakEnglish({
                                    text: item.word,
                                    voice: selectedVoice,
                                    onStart: () => setSpeakingId(item.tempId),
                                    onEnd: () => setSpeakingId(null),
                                    onError: () => setSpeakingId(null),
                                  })
                                }
                                aria-label={`نطق كلمة ${item.word}`}
                                className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 min-h-[40px] text-xs font-extrabold transition-colors cursor-pointer ${
                                  speakingId === item.tempId
                                    ? 'border-blue-700 bg-blue-600 text-white'
                                    : 'border-blue-200 dark:border-sky-800 bg-blue-50/80 dark:bg-sky-950/30 text-blue-800 dark:text-sky-300 hover:bg-blue-100'
                                }`}
                              >
                                <Volume2 className="h-4 w-4" />
                                <span>نطق</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => removeCandidate(item.tempId)}
                                aria-label={`حذف ${item.word} من النتائج`}
                                className="rounded-lg p-2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          {/* Editable Arabic Meaning (Blue) */}
                          <div className="mt-2.5 rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 p-2">
                            <input
                              type="text"
                              value={item.arabicMeaning}
                              onChange={(e) => updateMeaning(item.tempId, e.target.value)}
                              aria-label={`المعنى العربي لكلمة ${item.word}`}
                              className={`w-full rounded-lg border border-blue-200/70 dark:border-sky-800/70 bg-white dark:bg-slate-950 px-3 py-2 min-h-[42px] text-sm sm:text-base font-extrabold focus:border-blue-600 focus:outline-none ${colors.meaningClass}`}
                            />
                          </div>

                          {item.exampleEn && (
                            <div className="mt-2.5 rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-3 space-y-1">
                              <span className="block text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                                المثال:
                              </span>
                              <p dir="ltr" className={`font-en text-sm font-bold text-left ${colors.exampleEnClass}`}>
                                {item.exampleEn}
                              </p>
                              {item.exampleAr && (
                                <p className={`text-sm font-bold ${colors.exampleArClass}`}>{item.exampleAr}</p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Save Footer */}
              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="flex-1">
                  <label
                    htmlFor="target-deck-input"
                    className="block text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 mb-1.5"
                  >
                    حفظ في مجموعة:
                  </label>
                  <input
                    id="target-deck-input"
                    list="existing-decks-list"
                    type="text"
                    value={targetDeck}
                    onChange={(e) => setTargetDeck(e.target.value)}
                    placeholder="مثال: كلمات العمل، السفر، القراءة..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 min-h-[44px] text-sm font-bold text-black dark:text-white focus:border-blue-600 focus:outline-none"
                  />
                  <datalist id="existing-decks-list">
                    {existingDecks.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>

                <button
                  type="button"
                  onClick={handleSaveSelected}
                  disabled={selectedCount === 0}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-3 min-h-[44px] text-sm font-extrabold text-white disabled:cursor-not-allowed disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
                >
                  حفظ المحدد في القائمة ({selectedCount})
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
