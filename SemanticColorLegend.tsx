interface SemanticColorLegendProps {
  compact?: boolean;
  className?: string;
}

export function SemanticColorLegend({ compact = false, className = '' }: SemanticColorLegendProps) {
  return (
    <div
      className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 font-extrabold ${
        compact ? 'px-3.5 py-2 text-xs' : 'px-4 py-2.5 text-xs sm:text-sm'
      } ${className}`}
    >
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
  );
}
