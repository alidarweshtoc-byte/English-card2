import { AVATAR_PRESETS } from '../utils/studyLevel';

interface UserAvatarProps {
  username: string;
  avatarDataUrl?: string;
  levelNumber?: number;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showLevelBadge?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  sm: 'h-7 w-7 text-xs rounded-lg',
  md: 'h-9 w-9 text-sm rounded-xl',
  lg: 'h-12 w-12 text-base rounded-2xl',
  xl: 'h-16 w-16 text-xl rounded-2xl',
};

const SAFE_IMAGE_DATA_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_HTTPS_IMAGE_RE = /^https:\/\/[^\s"'<>]+$/i;

export function UserAvatar({
  username,
  avatarDataUrl,
  levelNumber,
  size = 'md',
  showLevelBadge = false,
}: UserAvatarProps) {
  const cleanName = (username || 'متعلم').trim();
  const initial = cleanName.charAt(0).toUpperCase();
  const preset = AVATAR_PRESETS.find((p) => p.id === avatarDataUrl) || AVATAR_PRESETS[0];
  const isCustomImage = Boolean(
    avatarDataUrl &&
      (SAFE_IMAGE_DATA_RE.test(avatarDataUrl) || SAFE_HTTPS_IMAGE_RE.test(avatarDataUrl))
  );

  return (
    <div className="relative inline-flex shrink-0">
      {isCustomImage ? (
        <img
          src={avatarDataUrl}
          alt={cleanName}
          referrerPolicy="no-referrer"
          className={`${SIZE_CLASSES[size]} object-cover border border-slate-200 dark:border-slate-700 shadow-xs`}
        />
      ) : (
        <div
          aria-label={cleanName}
          className={`${SIZE_CLASSES[size]} bg-gradient-to-br ${preset.gradientClass} text-white font-bold flex items-center justify-center shadow-xs select-none border border-white/20`}
        >
          {initial}
        </div>
      )}

      {showLevelBadge && typeof levelNumber === 'number' && (
        <span
          title={`المستوى ${levelNumber}`}
          className="absolute -bottom-1 -left-1 flex h-5 min-w-5 items-center justify-center rounded-md border border-white dark:border-slate-900 bg-amber-500 px-1 text-[10px] font-extrabold text-slate-950 tabular-nums shadow-xs"
        >
          {levelNumber}
        </span>
      )}
    </div>
  );
}
