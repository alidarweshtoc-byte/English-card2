import { reportContent } from '../utils/moderation';

interface Props {
  sender: string;
  senderId: string;
  text: string;
  onBlock: (id: string) => void;
}

export function ReportBlock({ sender, senderId, text, onBlock }: Props) {
  return (
    <div className="mt-1 flex gap-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
      <button type="button" className="underline cursor-pointer" onClick={() => void reportContent(sender, senderId, text)}>
        إبلاغ
      </button>
      <button
        type="button"
        className="underline cursor-pointer"
        onClick={() => {
          if (window.confirm(`حظر ${sender}؟ لن تظهر لك رسائله.`)) onBlock(senderId);
        }}
      >
        حظر
      </button>
    </div>
  );
}
