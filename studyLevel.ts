import {
  DailyChallengeProgress,
  DifficultyLevel,
  MasteryStatus,
  ReminderSettings,
  StudyLevelInfo,
  ThemeMode,
  VocabWord,
} from '../types/vocab';

export const THEME_STORAGE_KEY = 'mufradat_theme_v1';
export const AUTO_COLOR_STORAGE_KEY = 'mufradat_autocolor_v1';
export const REMINDER_STORAGE_KEY = 'mufradat_reminder_v1';
export const GUEST_PROFILE_STORAGE_KEY = 'mufradat_guest_profile_v1';

export interface GuestProfile {
  username: string;
  avatarDataUrl?: string;
}

export const AVATAR_PRESETS: Array<{
  id: string;
  label: string;
  gradientClass: string;
}> = [
  { id: 'preset:blue', label: 'أزرق سماوي', gradientClass: 'from-blue-600 to-indigo-600' },
  { id: 'preset:emerald', label: 'أخضر زمردي', gradientClass: 'from-emerald-600 to-teal-600' },
  { id: 'preset:indigo', label: 'نيلي عميق', gradientClass: 'from-indigo-600 to-violet-600' },
  { id: 'preset:amber', label: 'ذهبي دافئ', gradientClass: 'from-amber-500 to-orange-600' },
  { id: 'preset:rose', label: 'وردي أنيق', gradientClass: 'from-rose-500 to-pink-600' },
  { id: 'preset:teal', label: 'تركواز هادئ', gradientClass: 'from-cyan-600 to-teal-600' },
];

export function getLevelTitleAr(levelNumber: number): string {
  if (levelNumber >= 20) return 'أسطورة اللغة';
  if (levelNumber >= 14) return 'خبير المفردات';
  if (levelNumber >= 9) return 'متحدث متقدم';
  if (levelNumber >= 5) return 'متعلم متمرس';
  if (levelNumber >= 3) return 'مثابر نشيط';
  return 'مبتدئ طموح';
}

export function computeStudyLevelStats(
  words: VocabWord[],
  dailyProgress: DailyChallengeProgress
): StudyLevelInfo {
  const wordsCount = words.length;
  let masteredCount = 0;
  let totalReviews = 0;

  for (const w of words) {
    if (w.status === 'mastered') masteredCount += 1;
    totalReviews += Math.max(0, Number(w.reviewCount) || 0);
  }

  const streak = Math.max(0, Number(dailyProgress?.streak) || 0);
  const totalCompletedChallenges = Math.max(0, Number(dailyProgress?.totalCompleted) || 0);

  const xp =
    wordsCount * 10 +
    masteredCount * 25 +
    totalReviews * 5 +
    streak * 30 +
    totalCompletedChallenges * 40;

  const xpPerLevel = 120;
  const levelNumber = Math.max(1, Math.floor(xp / xpPerLevel) + 1);
  const currentFloor = (levelNumber - 1) * xpPerLevel;
  const nextLevelXp = levelNumber * xpPerLevel;
  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round(((xp - currentFloor) / xpPerLevel) * 100))
  );

  return {
    wordsCount,
    masteredCount,
    totalReviews,
    streak,
    totalCompletedChallenges,
    xp,
    levelNumber,
    levelTitleAr: getLevelTitleAr(levelNumber),
    progressPercent,
    nextLevelXp,
  };
}

export const SEMANTIC_STYLE_TOKENS = {
  wordText: 'text-black dark:text-white font-extrabold',
  meaningText: 'text-blue-800 dark:text-sky-300 font-extrabold',
  meaningLabel: 'text-blue-600 dark:text-sky-400 font-extrabold',
  meaningBox:
    'rounded-xl border border-blue-200/80 dark:border-sky-800/70 bg-blue-50/75 dark:bg-sky-950/30 px-3.5 py-2.5',
  explanationText: 'text-violet-900 dark:text-violet-200 font-bold',
  explanationLabel: 'text-violet-700 dark:text-violet-300 font-extrabold',
  explanationBox:
    'rounded-xl border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-3.5 py-2.5',
  exampleBox:
    'rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5',
  exampleLabel: 'text-emerald-800 dark:text-emerald-300 font-extrabold',
  exampleEnText: 'font-en font-bold text-black dark:text-white',
  exampleArText: 'font-bold text-emerald-800 dark:text-emerald-300',
} as const;

/**
 * Automatic adaptive day/night text & card coloring matching GrammarView:
 * - Light mode: crisp black English word, rich blue Arabic meaning, emerald examples, soft level-tinted surface
 * - Dark mode: bright pure white English word, sky-blue Arabic meaning, emerald examples, deep tinted surface
 */
export function getAutoWordColorClasses(
  enabled: boolean,
  level?: DifficultyLevel,
  status?: MasteryStatus
): {
  wordClass: string;
  meaningClass: string;
  exampleEnClass: string;
  exampleArClass: string;
  cardSurfaceClass: string;
} {
  if (!enabled) {
    return {
      wordClass: 'text-black dark:text-white',
      meaningClass: 'text-blue-800 dark:text-sky-300',
      exampleEnClass: 'text-black dark:text-white',
      exampleArClass: 'text-emerald-800 dark:text-emerald-300',
      cardSurfaceClass:
        'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
    };
  }

  let cardSurfaceClass =
    'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';

  if (status === 'mastered') {
    cardSurfaceClass =
      'border-emerald-200/90 bg-emerald-50/45 dark:border-emerald-800/60 dark:bg-emerald-950/25';
  } else if (level === 'advanced') {
    cardSurfaceClass =
      'border-indigo-200/90 bg-indigo-50/40 dark:border-indigo-800/60 dark:bg-indigo-950/25';
  } else if (level === 'intermediate') {
    cardSurfaceClass =
      'border-sky-200/90 bg-sky-50/45 dark:border-sky-800/60 dark:bg-sky-950/25';
  } else if (level === 'beginner') {
    cardSurfaceClass =
      'border-amber-200/90 bg-amber-50/40 dark:border-amber-800/60 dark:bg-amber-950/20';
  }

  return {
    wordClass: 'text-black dark:text-white',
    meaningClass: 'text-blue-800 dark:text-sky-300',
    exampleEnClass: 'text-black dark:text-white',
    exampleArClass: 'text-emerald-800 dark:text-emerald-300',
    cardSurfaceClass,
  };
}

export function loadInitialTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'dark' || raw === 'light') return raw;
  } catch {
    // ignore
  }
  return 'light';
}

export function loadInitialAutoColor(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_COLOR_STORAGE_KEY);
    if (raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

export function normalizeReminderTimes(
  rawTimes?: unknown,
  fallbackTime = '20:00'
): string[] {
  const validFallback = /^\d{2}:\d{2}$/.test(fallbackTime) ? fallbackTime : '20:00';
  const collected: string[] = [];
  if (Array.isArray(rawTimes)) {
    for (const item of rawTimes) {
      if (typeof item === 'string' && /^\d{2}:\d{2}$/.test(item) && !collected.includes(item)) {
        collected.push(item);
      }
    }
  }
  if (collected.length === 0) {
    collected.push(validFallback);
  }
  return collected.sort();
}

export function loadInitialReminderSettings(): ReminderSettings {
  try {
    const raw = localStorage.getItem(REMINDER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReminderSettings>;
      const fallbackTime =
        typeof parsed.time === 'string' && /^\d{2}:\d{2}$/.test(parsed.time)
          ? parsed.time
          : '20:00';
      const times = normalizeReminderTimes(parsed.times, fallbackTime);
      const lastFiredKeys = Array.isArray(parsed.lastFiredKeys)
        ? parsed.lastFiredKeys.filter((k): k is string => typeof k === 'string').slice(-40)
        : [];
      return {
        enabled: Boolean(parsed.enabled),
        time: times[0] ?? fallbackTime,
        times,
        lastFiredDate: typeof parsed.lastFiredDate === 'string' ? parsed.lastFiredDate : undefined,
        lastFiredKeys,
      };
    }
  } catch {
    // ignore
  }
  return { enabled: false, time: '20:00', times: ['20:00'], lastFiredKeys: [] };
}

export function loadGuestProfile(): GuestProfile {
  try {
    const raw = localStorage.getItem(GUEST_PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GuestProfile>;
      return {
        username:
          typeof parsed.username === 'string' && parsed.username.trim()
            ? parsed.username.trim().slice(0, 28)
            : 'متعلم زائر',
        avatarDataUrl:
          typeof parsed.avatarDataUrl === 'string' ? parsed.avatarDataUrl : 'preset:blue',
      };
    }
  } catch {
    // ignore
  }
  return { username: 'متعلم زائر', avatarDataUrl: 'preset:blue' };
}

export function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('يرجى اختيار ملف صورة صالح (PNG, JPG, WebP).'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 192;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذر معالجة الصورة في المتصفح.'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('تعذر قراءة الصورة المختارة.'));
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.onerror = () => reject(new Error('تعذر فتح ملف الصورة.'));
    reader.readAsDataURL(file);
  });
}
