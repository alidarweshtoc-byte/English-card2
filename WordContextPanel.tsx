import { useState } from 'react';
import { BookMarked, ChevronDown, ChevronUp, MessageCircle, Sparkles } from 'lucide-react';
import { ExtractedWordCandidate } from '../types/vocab';
import { getWordUsageContext } from '../utils/wordContext';

interface WordContextPanelProps {
  word: Pick<
    ExtractedWordCandidate,
    'word' | 'arabicMeaning' | 'partOfSpeech' | 'level' | 'usageContext'
  >;
  defaultExpanded?: boolean;
}

export function WordContextPanel({ word, defaultExpanded = false }: WordContextPanelProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const ctx = getWordUsageContext(word);

  return (
    <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 dark:border-violet-800/70 bg-violet-50/85 dark:bg-violet-950/35 px-3 py-1.5 min-h-[38px] text-xs sm:text-sm font-extrabold text-violet-800 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/45 transition-colors cursor-pointer"
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0" />
        <span>الاستخدام في السياق والمرادفات والعبارات</span>
        {expanded ? (
          <ChevronUp className="h-4 w-4" />
        ) : (
          <ChevronDown className="h-4 w-4" />
        )}
      </button>

      {expanded && (
        <div className="mt-2.5 grid grid-cols-1 gap-2.5 rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 p-3.5 text-xs sm:text-sm">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="inline-flex items-center gap-1 font-extrabold text-violet-800 dark:text-violet-300">
              <BookMarked className="h-3.5 w-3.5 text-violet-700 dark:text-violet-300 shrink-0" />
              <span>مرادف شائع:</span>
            </span>
            <span dir="ltr" className="font-en font-extrabold text-black dark:text-white">
              {ctx.synonym}
            </span>
          </div>

          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="font-extrabold text-violet-800 dark:text-violet-300">
              تركيب / عبارة شائعة:
            </span>
            <span dir="ltr" className="font-en font-extrabold text-black dark:text-white">
              {ctx.collocation}
            </span>
            <span className="font-bold text-blue-700 dark:text-sky-300">
              ({ctx.collocationAr})
            </span>
          </div>

          <div className="flex items-start gap-1.5 font-bold text-violet-950 dark:text-violet-100 leading-relaxed">
            <MessageCircle className="h-4 w-4 text-violet-700 dark:text-violet-300 shrink-0 mt-0.5" />
            <p>
              <span className="font-extrabold text-violet-800 dark:text-violet-300">
                الشرح والموقف اليومي:{' '}
              </span>
              {ctx.dailySituationAr}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
