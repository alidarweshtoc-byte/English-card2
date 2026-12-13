import { Settings } from 'lucide-react';
import { isDesktopApp, isNativeApp } from '../platform';
import { AppTab, StudyLevelInfo, UserAccount } from '../types/vocab';
import appIconUrl from '../assets/images/english_card_icon_1795418458246.jpg';
import { UserAvatar } from './UserAvatar';
import { PWAInstallButton } from './PWAInstallBanner';

interface HeaderProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onPrefetchTab?: (tab: AppTab) => void;
  totalWords: number;
  sharedWordsCount: number;
  currentUser: UserAccount | null;
  displayName: string;
  displayAvatar?: string;
  studyStats: StudyLevelInfo;
  onOpenAccountModal: () => void;
  onOpenSettings: () => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: 'extract', label: 'إضافة كلمات' },
  { id: 'dictionary', label: 'القاموس والترجمة' },
  { id: 'list', label: 'المفردات' },
  { id: 'shared', label: 'المكتبة' },
  { id: 'flashcards', label: 'البطاقات' },
  { id: 'practice', label: 'التمارين' },
  { id: 'grammar', label: 'القواعد' },
];

export function Header({
  activeTab,
  onSelectTab,
  onPrefetchTab,
  totalWords,
  sharedWordsCount,
  currentUser,
  displayName,
  displayAvatar,
  studyStats,
  onOpenAccountModal,
  onOpenSettings,
}: HeaderProps) {
  return (
    <header className="pt-[env(safe-area-inset-top)] bg-sky-200 dark:bg-sky-800 sticky top-0 z-30 border-b border-blue-800/30 dark:border-blue-950 backdrop-blur-sm transition-colors">
      {/* Top Strip: Light Sky-Blue Bar with 3D Buttons matching the section strip alignment */}
      <div className="w-full bg-gradient-to-b from-sky-200 via-sky-300 to-sky-300/95 dark:from-sky-700 dark:via-sky-700 dark:to-sky-800 border-b border-sky-400/50 dark:border-sky-600/60 shadow-inner">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between lg:justify-center gap-2 lg:gap-4 px-2 sm:px-6 py-2">
          {/* Brand 3D Button */}
          <button
            type="button"
            onClick={() => onSelectTab('extract')}
            dir="ltr"
            className="inline-flex items-center gap-2 rounded-xl bg-white text-black border border-sky-200 border-b-[4px] border-b-slate-300 shadow-[0_3px_0_0_rgba(15,23,42,0.22),0_4px_10px_rgba(15,23,42,0.14)] hover:-translate-y-0.5 hover:bg-slate-50 active:translate-y-[2px] active:border-b-[2px] transition-transform duration-150 px-3.5 sm:px-4 py-1.5 sm:py-2 font-en text-xs sm:text-sm font-extrabold tracking-tight whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <img
              src={appIconUrl}
              alt="English Card"
              referrerPolicy="no-referrer"
              className="h-5 w-5 sm:h-6 sm:w-6 rounded-md object-cover shadow-xs"
            />
            <span className="max-[419px]:hidden">English Card</span>
          </button>

          {/* Tight Cluster: PWA Install + Settings + Account close together */}
          <div className="flex items-center gap-1.5 min-w-0">
            {!isNativeApp && !isDesktopApp && (
              <span className="hidden sm:contents">
                <PWAInstallButton variant="3d" />
              </span>
            )}

            {/* Settings ("الضبط") 3D Button */}
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="الضبط والإعدادات"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white text-black border border-sky-200 border-b-[4px] border-b-slate-300 shadow-[0_3px_0_0_rgba(15,23,42,0.22),0_4px_10px_rgba(15,23,42,0.14)] hover:-translate-y-0.5 hover:bg-slate-50 active:translate-y-[2px] active:border-b-[2px] transition-transform duration-150 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-extrabold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Settings className="h-4 w-4 text-sky-600 shrink-0" />
              <span className="max-[339px]:hidden">الضبط</span>
            </button>

            {/* Account 3D Button */}
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="inline-flex items-center gap-2 rounded-xl bg-white text-black border border-sky-200 border-b-[4px] border-b-slate-300 shadow-[0_3px_0_0_rgba(15,23,42,0.22),0_4px_10px_rgba(15,23,42,0.14)] hover:-translate-y-0.5 hover:bg-slate-50 active:translate-y-[2px] active:border-b-[2px] transition-transform duration-150 px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-extrabold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <UserAvatar
                username={displayName}
                avatarDataUrl={displayAvatar}
                levelNumber={studyStats.levelNumber}
                size="sm"
              />
              <span className="max-w-[90px] sm:max-w-[125px] truncate">
                {currentUser ? currentUser.username : 'تسجيل الدخول'}
              </span>
              <span className="hidden sm:inline text-xs font-bold text-sky-700 tabular-nums">
                · م{studyStats.levelNumber}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Blue Bar Strip containing 3D White Buttons with Black Text */}
      <div className="w-full bg-gradient-to-b from-blue-600 via-blue-600 to-blue-700 dark:from-blue-800 dark:via-blue-800 dark:to-blue-900 border-t border-blue-500/60 dark:border-blue-700/70 shadow-inner">
        <nav
          aria-label="التنقل الرئيسي"
          className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-center gap-x-2 gap-y-2.5 sm:gap-2.5 px-2 sm:px-6 py-2"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                onMouseEnter={() => onPrefetchTab?.(item.id)}
                onFocus={() => onPrefetchTab?.(item.id)}
                onTouchStart={() => onPrefetchTab?.(item.id)}
                className={`relative inline-flex items-center justify-center rounded-xl bg-white text-black px-3.5 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  isActive
                    ? 'border border-amber-300 border-b-[5px] border-b-amber-500 ring-2 ring-amber-300/90 -translate-y-0.5 shadow-[0_4px_0_0_rgba(180,83,9,0.55),0_8px_16px_rgba(15,23,42,0.28)]'
                    : 'border border-slate-200 border-b-[4px] border-b-slate-300 shadow-[0_3px_0_0_rgba(15,23,42,0.28),0_4px_10px_rgba(15,23,42,0.18)] hover:-translate-y-0.5 hover:bg-slate-50 active:translate-y-[2px] active:border-b-[2px]'
                }`}
              >
                <span>{item.label}</span>
                {item.id === 'list' && totalWords > 0 && (
                  <span className="ms-1.5 text-xs font-bold text-black/75 tabular-nums">
                    ({totalWords})
                  </span>
                )}
                {item.id === 'shared' && sharedWordsCount > 0 && (
                  <span className="ms-1.5 text-xs font-bold text-black/75 tabular-nums">
                    ({sharedWordsCount})
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
