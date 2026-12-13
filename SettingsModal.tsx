import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  HardDrive,
  Loader2,
  Mail,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Sun,
  Trophy,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  ReminderSettings,
  StudyLevelInfo,
  ThemeMode,
  UserAccount,
} from '../types/vocab';
import {
  AVATAR_PRESETS,
  compressAvatarFile,
  normalizeReminderTimes,
} from '../utils/studyLevel';
import { UserAvatar } from './UserAvatar';
import { InstallMobileAppSettingsSection } from './PWAInstallBanner';
import { LocalAiSettingsSection } from './LocalAiSettingsSection';
import { getPublicAppShareUrl } from '../hooks/usePWAInstall';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserAccount | null;
  displayName: string;
  displayAvatar?: string;
  studyStats: StudyLevelInfo;
  wordsCount: number;
  theme: ThemeMode;
  onChangeTheme: (next: ThemeMode) => void;
  autoColorCards: boolean;
  onChangeAutoColorCards: (next: boolean) => void;
  reminderSettings: ReminderSettings;
  onChangeReminderSettings: (next: ReminderSettings) => void;
  onTestReminder: () => void;
  onSaveProfile: (patch: { username: string; avatarDataUrl?: string }) => Promise<void>;
  onExportBackup: () => void;
  onImportBackup: (rawJson: string) => Promise<{
    wordsCount: number;
    xp: number;
    syncedToEmail: string | null;
  }>;
  onOpenAccountModal: () => void;
  onOpenCommunityChat: () => void;
  onOpenLeaderboard: () => void;
  onCheckAppUpdateAndSync?: (forceReload?: boolean) => Promise<{
    updated: boolean;
    synced: boolean;
    message: string;
  }>;
  activeAppVersion?: string;
}

export function SettingsModal({
  isOpen,
  onClose,
  currentUser,
  displayName,
  displayAvatar,
  studyStats,
  wordsCount,
  theme,
  onChangeTheme,
  autoColorCards,
  onChangeAutoColorCards,
  reminderSettings,
  onChangeReminderSettings,
  onTestReminder,
  onSaveProfile,
  onExportBackup,
  onImportBackup,
  onOpenAccountModal,
  onOpenCommunityChat,
  onOpenLeaderboard,
  onCheckAppUpdateAndSync,
  activeAppVersion,
}: SettingsModalProps) {
  const [nameInput, setNameInput] = useState(displayName);
  const [avatarDraft, setAvatarDraft] = useState<string | undefined>(displayAvatar);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [copiedAppLink, setCopiedAppLink] = useState(false);
  const [isCheckingAppUpdate, setIsCheckingAppUpdate] = useState(false);
  const [appUpdateFeedback, setAppUpdateFeedback] = useState<string | null>(null);
  const [newReminderTime, setNewReminderTime] = useState('14:00');
  const [notificationPermission, setNotificationPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  // Backup & restore state
  const [isImportingBackup, setIsImportingBackup] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  // Issue / feedback reporting state
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState('مشكلة تقنية أو خطأ');
  const [reportEmailInput, setReportEmailInput] = useState(() => currentUser?.email || '');
  const [reportMessage, setReportMessage] = useState('');
  const [isSendingReport, setIsSendingReport] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<{
    text: string;
    mailtoFallbackUrl?: string;
  } | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNameInput(displayName);
    setAvatarDraft(displayAvatar);
    setProfileFeedback(null);
    setProfileError(null);
    setBackupFeedback(null);
    setBackupError(null);
    setAppUpdateFeedback(null);
    if (currentUser?.email) {
      setReportEmailInput(currentUser.email);
    }
    setReportError(null);
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotificationPermission(Notification.permission);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, displayName, displayAvatar, currentUser?.email, onClose]);

  if (!isOpen) return null;

  const appShareUrl = getPublicAppShareUrl();

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfileError(null);
    setProfileFeedback(null);
    try {
      const compressed = await compressAvatarFile(file);
      setAvatarDraft(compressed);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'تعذر معالجة الصورة.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleProfileSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = nameInput.trim();
    if (clean.length < 2) {
      setProfileError('يرجى إدخال اسم حساب من حرفين على الأقل.');
      return;
    }
    setProfileError(null);
    setProfileFeedback(null);
    setIsSavingProfile(true);
    try {
      await onSaveProfile({ username: clean, avatarDataUrl: avatarDraft });
      setProfileFeedback('تم حفظ اسم الحساب والصورة بنجاح.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'تعذر حفظ التغييرات.');
    } finally {
      setIsSavingProfile(false);
    }
  }

  const configuredReminderTimes = normalizeReminderTimes(
    reminderSettings.times,
    reminderSettings.time
  );

  function updateReminderTimesList(nextTimes: string[], autoEnable = false) {
    const cleanTimes = normalizeReminderTimes(nextTimes, reminderSettings.time);
    onChangeReminderSettings({
      ...reminderSettings,
      enabled: autoEnable ? true : reminderSettings.enabled,
      time: cleanTimes[0],
      times: cleanTimes,
    });
  }

  function handleAddReminderTime(timeToAdd: string) {
    if (!/^\d{2}:\d{2}$/.test(timeToAdd)) return;
    if (configuredReminderTimes.includes(timeToAdd)) return;
    updateReminderTimesList([...configuredReminderTimes, timeToAdd], true);
  }

  function handleRemoveReminderTime(timeToRemove: string) {
    if (configuredReminderTimes.length <= 1) return;
    updateReminderTimesList(
      configuredReminderTimes.filter((t) => t !== timeToRemove),
      false
    );
  }

  async function handleRequestBrowserNotification() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return;
    }
    try {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.getRegistration().catch(() => undefined);
      }
      const res = await Notification.requestPermission();
      setNotificationPermission(res);
      if (res === 'granted' && !reminderSettings.enabled) {
        onChangeReminderSettings({
          ...reminderSettings,
          enabled: true,
          times: configuredReminderTimes,
        });
      }
    } catch {
      // keep fallback in-app alerts active
    }
  }

  async function handleShareApp() {
    const shareData = {
      title: 'English Card — تعلم الإنجليزية بالبطاقات الذكية',
      text: 'جرّب تطبيق English Card المجاني لتعلم المفردات الإنجليزية والقاموس والبطاقات الصوتية:',
      url: appShareUrl,
    };
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // user dismissed or iframe blocked -> fallback to clipboard copy
      }
    }
    await handleCopyAppUrl();
  }

  async function handleCopyAppUrl() {
    try {
      await navigator.clipboard.writeText(appShareUrl);
      setCopiedAppLink(true);
      window.setTimeout(() => setCopiedAppLink(false), 2200);
    } catch {
      // ignore clipboard restriction
    }
  }

  async function handleBackupDownloadClick() {
    setBackupError(null);
    setBackupFeedback(null);
    try {
      onExportBackup();
      setBackupFeedback(
        currentUser?.email
          ? `تم تنزيل ملف النسخة الاحتياطية بنجاح (${wordsCount} كلمة · ${studyStats.xp} XP) مع بيانات حسابك (${currentUser.email}).`
          : `تم تنزيل ملف النسخة الاحتياطية بنجاح (${wordsCount} كلمة · ${studyStats.xp} XP).`
      );
    } catch {
      setBackupError('تعذر تنزيل ملف النسخة الاحتياطية.');
    }
  }

  async function handleBackupFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError(null);
    setBackupFeedback(null);
    setIsImportingBackup(true);
    try {
      const text = await file.text();
      const summary = await onImportBackup(text);
      const targetNote = summary.syncedToEmail
        ? `تمت الاستعادة والحفظ فوراً على الصفحة والتطبيق والبريد (${summary.syncedToEmail}).`
        : 'تمت الاستعادة والحفظ فوراً على الصفحة والتطبيق.';
      setBackupFeedback(
        `${targetNote} (${summary.wordsCount} كلمة · ${summary.xp} XP)`
      );
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : 'تعذر استيراد ملف النسخة الاحتياطية.'
      );
    } finally {
      setIsImportingBackup(false);
      e.target.value = '';
    }
  }

  async function handleReportSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanMsg = reportMessage.trim();
    if (cleanMsg.length < 5) {
      setReportError('يرجى كتابة تفاصيل المشكلة أو الملاحظة (5 أحرف على الأقل).');
      return;
    }
    setReportError(null);
    setReportFeedback(null);
    setIsSendingReport(true);
    try {
      const res = await fetch('/api/report-issue', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        body: JSON.stringify({
          category: reportCategory,
          message: cleanMsg,
          reporterEmail: reportEmailInput.trim() || undefined,
          reporterName: displayName,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        deliveredVia?: string;
        mailtoFallbackUrl?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'تعذر إرسال الملاحظة حالياً.');
      }
      setReportFeedback({
        text: data.message || 'تم إرسال ملاحظتك بنجاح، شكراً لك!',
        mailtoFallbackUrl:
          data.deliveredVia === 'saved_fallback' ? data.mailtoFallbackUrl : undefined,
      });
      setReportMessage('');
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'تعذر إرسال الملاحظة حالياً.');
    } finally {
      setIsSendingReport(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 sm:px-5 py-4">
          <div>
            <h2 id="settings-modal-title" className="text-lg sm:text-xl font-extrabold text-black dark:text-white">
              الضبط والإعدادات
            </h2>
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              إدارة الحساب والصورة، الوضع الليلي، تلوين البطاقات، التذكيرات، الدردشة ومشاركة التطبيق
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق الضبط"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-black dark:hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* 1. Account Name, Avatar & Study Level */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                <h3 className="text-sm font-extrabold text-black dark:text-white">
                  اسم الحساب وصورته والمستوى الدراسي
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLeaderboard();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
                >
                  <Trophy className="h-3.5 w-3.5" />
                  <span>المتصدرون</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAccountModal();
                  }}
                  className="text-xs font-semibold text-blue-700 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  {currentUser ? 'إدارة تسجيل الدخول' : 'تسجيل الدخول بالبريد'}
                </button>
              </div>
            </div>

            <form onSubmit={handleProfileSubmit} className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex items-center gap-3">
                  <UserAvatar
                    username={nameInput || displayName}
                    avatarDataUrl={avatarDraft}
                    levelNumber={studyStats.levelNumber}
                    size="xl"
                    showLevelBadge
                  />
                  <div className="space-y-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleAvatarUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <Camera className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                      <span>رفع صورة شخصية</span>
                    </button>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      المستوى {studyStats.levelNumber} · {studyStats.levelTitleAr} ({studyStats.xp} XP)
                    </p>
                  </div>
                </div>

                {/* Preset Avatar Swatches */}
                <div className="flex flex-wrap items-center gap-1.5 sm:ms-auto">
                  {AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setAvatarDraft(preset.id)}
                      title={preset.label}
                      aria-label={preset.label}
                      className={`h-7 w-7 rounded-lg bg-gradient-to-br ${preset.gradientClass} cursor-pointer transition-transform ${
                        avatarDraft === preset.id
                          ? 'ring-2 ring-blue-600 dark:ring-sky-400 ring-offset-2 dark:ring-offset-slate-900 scale-105'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="flex-1">
                  <label
                    htmlFor="settings-account-name"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    اسم الحساب الظاهر
                  </label>
                  <input
                    id="settings-account-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={28}
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="اكتب اسم حسابك..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {isSavingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>حفظ الحساب والصورة</span>
                  </button>
                </div>
              </div>

              {currentUser?.email && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-en" dir="ltr">
                  {currentUser.email}
                </p>
              )}

              {profileError && (
                <p className="text-xs text-rose-700 dark:text-rose-400">{profileError}</p>
              )}
              {profileFeedback && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  {profileFeedback}
                </p>
              )}
            </form>
          </section>

          {/* 2. Backup & Restore Data (JSON Export + Instant Import across Page, App & Email) */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <HardDrive className="h-4 w-4 text-blue-600 dark:text-sky-400 mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    النسخ الاحتياطي واستعادة البيانات
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    صدّر نسخة كاملة بصيغة JSON تحتوي على الحساب، الكلمات المحفوظة، حالات التعلم ونقاط XP، أو استورد ملفاً لاستعادة كل البيانات فوراً على الصفحة والتطبيق والبريد.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                {wordsCount} كلمة · {studyStats.xp} XP
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleBackupDownloadClick()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>تنزيل نسخة احتياطية (JSON)</span>
              </button>

              <input
                ref={backupFileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleBackupFileChange(e)}
                className="hidden"
              />

              <button
                type="button"
                disabled={isImportingBackup}
                onClick={() => backupFileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isImportingBackup ? (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-sky-400 shrink-0" />
                ) : (
                  <Upload className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
                <span>
                  {isImportingBackup
                    ? 'جارٍ الاستعادة...'
                    : 'استيراد ملف واستعادة البيانات فوراً'}
                </span>
              </button>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {currentUser?.email
                ? `الحفظ التلقائي مفعل على حسابك (${currentUser.email}) بالإضافة إلى التطبيق والمتصفح.`
                : 'ملاحظة: عند الاستيراد يتم الحفظ فوراً على الصفحة والتطبيق، وعند تسجيل الدخول بالبريد تتزامن البيانات مع حسابك.'}
            </p>

            {backupError && (
              <p className="text-xs font-medium text-rose-700 dark:text-rose-400">{backupError}</p>
            )}
            {backupFeedback && (
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {backupFeedback}
              </p>
            )}
          </section>

          {/* 3. Theme Mode (Light / Dark) & Auto Word Coloring */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              <h3 className="text-sm font-extrabold text-black dark:text-white">
                المظهر وتلوين الكتابة والبطاقات
              </h3>
            </div>

            {/* Day / Night Theme Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs sm:text-sm font-extrabold text-black dark:text-white">
                  مظهر التطبيق (نهاري / ليلي)
                </p>
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  ألوان هادئة ومريحة للعين أثناء القراءة والحفظ الليلي أو النهاري
                </p>
              </div>

              <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => onChangeTheme('light')}
                  className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                    theme === 'light'
                      ? 'bg-white text-black shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-black'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                  <span>الوضع النهاري</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTheme('dark')}
                  className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                    theme === 'dark'
                      ? 'bg-slate-950 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-black dark:hover:text-white'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5 text-sky-400" />
                  <span>الوضع الليلي</span>
                </button>
              </div>
            </div>

            {/* Automatic Adaptive Word & Card Coloring Toggle */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs sm:text-sm font-extrabold text-black dark:text-white">
                    تلوين الكتابة والبطاقات أوتوماتيكياً
                  </p>
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 leading-relaxed">
                    الكلمة الإنجليزية بالأسود، المعنى بالأزرق، الشرح بالبنفسجي، والمثال بالأخضر — وتتكيف تلقائياً مع الوضع الليلي والنهاري.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoColorCards}
                  onClick={() => onChangeAutoColorCards(!autoColorCards)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    autoColorCards ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      autoColorCards ? '-translate-x-6' : '-translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Live Semantic Preview Box */}
              <div
                className={`rounded-xl border p-3.5 space-y-2 transition-colors ${
                  autoColorCards
                    ? 'border-blue-200/80 bg-blue-50/45 dark:border-sky-800/60 dark:bg-sky-950/25'
                    : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/60'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    معاينة الألوان الموحدة:
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      dir="ltr"
                      className="font-en text-base font-extrabold text-black dark:text-white"
                    >
                      resilient
                    </span>
                    <span
                      className={`text-sm font-extrabold ${
                        autoColorCards
                          ? 'text-blue-800 dark:text-sky-300'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      مرن / قادر على الصمود
                    </span>
                  </div>
                </div>
                {autoColorCards && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg border border-violet-200/80 dark:border-violet-800/70 bg-violet-50/75 dark:bg-violet-950/30 px-2.5 py-1.5 font-bold text-violet-900 dark:text-violet-200">
                      <span className="font-extrabold text-violet-800 dark:text-violet-300 me-1">الشرح:</span>
                      تصف من يتعافى بسرعة من الصعوبات.
                    </div>
                    <div className="rounded-lg border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 px-2.5 py-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                      <span className="font-extrabold me-1">المثال:</span>
                      <span dir="ltr" className="font-en text-black dark:text-white">She stayed resilient.</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 3. Daily Study Push Notifications / Multi-Time Reminders */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <Bell className="h-4 w-4 text-blue-600 dark:text-sky-400 mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    تنبيهات الدفع والتذكيرات اليومية (Push Notifications)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    حدد أوقاتاً متعددة يومياً لتذكيرك بمراجعة كلماتك المحفوظة وممارسة البطاقات
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={reminderSettings.enabled}
                onClick={() =>
                  onChangeReminderSettings({
                    ...reminderSettings,
                    enabled: !reminderSettings.enabled,
                    times: configuredReminderTimes,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  reminderSettings.enabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    reminderSettings.enabled ? '-translate-x-6' : '-translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Active Daily Reminder Times */}
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                  <span>الأوقات المحددة ({configuredReminderTimes.length}):</span>
                </span>
                {configuredReminderTimes.map((slot) => (
                  <span
                    key={slot}
                    dir="ltr"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-sky-800/70 bg-blue-50/70 dark:bg-sky-950/40 px-2.5 py-1 text-xs font-mono font-semibold text-blue-800 dark:text-sky-300"
                  >
                    <span>{slot}</span>
                    {configuredReminderTimes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveReminderTime(slot)}
                        aria-label={`حذف وقت ${slot}`}
                        className="text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>

              {/* Add Custom Time + Quick Presets */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="time"
                  dir="ltr"
                  value={newReminderTime}
                  onChange={(e) => setNewReminderTime(e.target.value || '14:00')}
                  aria-label="إضافة وقت تذكير جديد"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleAddReminderTime(newReminderTime)}
                  disabled={configuredReminderTimes.includes(newReminderTime)}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>إضافة وقت</span>
                </button>

                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400">أوقات سريعة:</span>
                  {['09:00', '13:30', '18:00', '21:00'].map((preset) => {
                    const exists = configuredReminderTimes.includes(preset);
                    return (
                      <button
                        key={preset}
                        type="button"
                        dir="ltr"
                        onClick={() =>
                          exists ? handleRemoveReminderTime(preset) : handleAddReminderTime(preset)
                        }
                        className={`rounded-md border px-2 py-1 font-mono transition-colors cursor-pointer ${
                          exists
                            ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-300'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() => void handleRequestBrowserNotification()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/40 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/50 cursor-pointer"
                >
                  <BellRing className="h-3.5 w-3.5" />
                  <span>تفعيل إشعارات المتصفح (Push)</span>
                </button>
              )}

              <button
                type="button"
                onClick={onTestReminder}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                <BellRing className="h-3.5 w-3.5 text-amber-500" />
                <span>اختبار تنبيه الدفع الآن</span>
              </button>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {notificationPermission === 'granted'
                ? 'تم تفعيل خدمة تنبيهات الدفع (Service Worker) وإذن المتصفح بنجاح — ستصلك التنبيهات في جميع الأوقات المحددة.'
                : notificationPermission === 'denied'
                  ? 'إشعارات المتصفح محجوبة من إعدادات المتصفح، وسيستمر إظهار التنبيه الذكي داخل التطبيق في الأوقات المحددة.'
                  : 'ملاحظة: عند كل موعد محدد ستصلك رسالة تذكير بارزة داخل التطبيق وإشعار دفع عبر المتصفح عند السماح به.'}
            </p>
          </section>

          {/* 4. Local AI (On-Device Auto-Link & Downloadable Offline Model) */}
          <LocalAiSettingsSection />

          {/* 5. Install as Android & iPhone Mobile App (PWA) */}
          <InstallMobileAppSettingsSection />

          {/* 5. Community Chat Access & App Share Button */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Chat with users */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between space-y-3">
              <div>
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-blue-600 dark:text-sky-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    الدردشة مع المستخدمين
                  </h3>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  تواصل نصياً وصوتياً مباشرة مع متعلمي اللغة الإنجليزية في الغرف العامة والخاصة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCommunityChat();
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-blue-700 transition-colors cursor-pointer"
              >
                <Users className="h-4 w-4" />
                <span>فتح الدردشة مع المستخدمين</span>
              </button>
            </section>

            {/* Share App & Direct Auto-Updating Link */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Share2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      الرابط المباشر والتحديث التلقائي
                    </h3>
                  </div>
                  {activeAppVersion && (
                    <span
                      dir="ltr"
                      className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:text-slate-300"
                    >
                      v{activeAppVersion.slice(0, 8)}
                    </span>
                  )}
                </div>
                <p
                  dir="ltr"
                  className="mt-1.5 truncate rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-300 text-left"
                >
                  {appShareUrl}
                </p>
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  يفتح هذا الرابط التطبيق مباشرة للمعاينة والتنزيل والاستخدام بدون الوصول إلى محرر الأكواد، ويتحدّث تلقائياً فور نشر أي تحديث وتوفر الإنترنت.
                </p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleShareApp()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>مشاركة التطبيق</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyAppUrl()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    {copiedAppLink ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>نسخ الرابط</span>
                      </>
                    )}
                  </button>
                </div>

                {onCheckAppUpdateAndSync && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      disabled={isCheckingAppUpdate}
                      onClick={async () => {
                        setIsCheckingAppUpdate(true);
                        setAppUpdateFeedback(null);
                        try {
                          const res = await onCheckAppUpdateAndSync(false);
                          setAppUpdateFeedback(res.message);
                        } catch (err) {
                          setAppUpdateFeedback(
                            err instanceof Error ? err.message : 'تعذر التحقق من التحديث حالياً.'
                          );
                        } finally {
                          setIsCheckingAppUpdate(false);
                        }
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isCheckingAppUpdate ? 'animate-spin' : ''}`} />
                      <span>
                        {isCheckingAppUpdate
                          ? 'جارٍ فحص التحديث والمزامنة...'
                          : 'فحص التحديث والمزامنة الآن'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isCheckingAppUpdate}
                      onClick={async () => {
                        setIsCheckingAppUpdate(true);
                        setAppUpdateFeedback('جارٍ مسح الكاش وجلب أحدث نسخة...');
                        try {
                          await onCheckAppUpdateAndSync(true);
                        } catch (err) {
                          setAppUpdateFeedback(
                            err instanceof Error ? err.message : 'تعذر إعادة التحميل حالياً.'
                          );
                          setIsCheckingAppUpdate(false);
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 dark:border-sky-800/70 bg-blue-50 dark:bg-sky-950/30 px-3 py-2 text-xs font-semibold text-blue-800 dark:text-sky-300 hover:bg-blue-100 dark:hover:bg-sky-900/50 transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      <span>تحديث فوري</span>
                    </button>
                  </div>
                )}

                {appUpdateFeedback && (
                  <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    {appUpdateFeedback}
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* 6. Report an Issue / Send Feedback directly to developer email */}
          <section className="rounded-xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/15 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    إبلاغ عن مشكلة أو إرسال ملاحظة
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    أرسل أي خلل أو ملاحظة مباشرة إلى البريد الإلكتروني للمطور للمراجعة السريعة
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsReportOpen((prev) => !prev);
                  setReportError(null);
                  setReportFeedback(null);
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-3.5 py-2 text-xs font-bold text-white transition-colors cursor-pointer shrink-0"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>{isReportOpen ? 'إغلاق نموذج البلاغ' : 'إبلاغ عن مشكلة'}</span>
              </button>
            </div>

            {isReportOpen && (
              <form
                onSubmit={handleReportSubmit}
                className="space-y-3 pt-3 border-t border-rose-200/70 dark:border-rose-900/40"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    'مشكلة تقنية أو خطأ',
                    'النطق أو الترجمة',
                    'الحساب أو المزامنة',
                    'اقتراح تحسين',
                  ].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setReportCategory(cat)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                        reportCategory === cat
                          ? 'border-rose-600 bg-rose-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-rose-300'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div>
                  <label
                    htmlFor="issue-report-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    بريدك للتواصل عند الحاجة (اختياري)
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      id="issue-report-email"
                      type="email"
                      dir="ltr"
                      maxLength={254}
                      value={reportEmailInput}
                      onChange={(e) => setReportEmailInput(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 ps-8 pe-3 py-2 text-xs font-en text-slate-900 dark:text-white focus:border-rose-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="issue-report-message"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    اكتب المشكلة أو الملاحظة بالتفصيل
                  </label>
                  <textarea
                    id="issue-report-message"
                    rows={3}
                    required
                    minLength={5}
                    maxLength={2500}
                    value={reportMessage}
                    onChange={(e) => setReportMessage(e.target.value)}
                    placeholder="مثال: واجهت مشكلة عند تشغيل النطق أو أرغب في إضافة ميزة..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white focus:border-rose-500 focus:outline-none"
                  />
                </div>

                {reportError && (
                  <p className="text-xs font-medium text-rose-700 dark:text-rose-400">
                    {reportError}
                  </p>
                )}

                {reportFeedback && (
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 p-3 space-y-2">
                    <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                      {reportFeedback.text}
                    </p>
                    {reportFeedback.mailtoFallbackUrl && (
                      <a
                        href={reportFeedback.mailtoFallbackUrl}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        <span>إرسال مباشرة عبر تطبيق البريد في جهازك</span>
                      </a>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-en" dir="ltr">
                    To: engalibaba313@gmail.com
                  </span>
                  <button
                    type="submit"
                    disabled={isSendingReport}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                  >
                    {isSendingReport ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>{isSendingReport ? 'جاري الإرسال...' : 'إرسال الملاحظة'}</span>
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>

        {/* Footer with Designer Attribution */}
        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-5 py-3 text-center text-xs font-semibold text-slate-600 dark:text-slate-400">
          تصميم: المهندس علي درويش
        </div>
      </div>
    </div>
  );
}
