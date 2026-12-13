import React from 'react';
import {
  BookOpenCheck,
  CalendarCheck2,
  Ear,
  GitCompareArrows,
  Grid2x2,
  Keyboard,
  ListOrdered,
  MessageSquareText,
  Mic,
  PenLine,
  SquarePen,
  Target,
} from 'lucide-react';
import {
  ChatMessage,
  ChatMode,
  DailyChallengeProgress,
  ExtractedWordCandidate,
  PracticeSubTab,
  VocabWord,
  VoiceName,
} from '../types/vocab';
import { DailyChallengeView } from './DailyChallengeView';
import {
  MatchingExercise,
  PronunciationExercise,
  SentenceBuilderExercise,
} from './ExercisesView';
import { AudioQuizView } from './AudioQuizView';
import { ListeningDictationExercise } from './ListeningDictationExercise';
import { AiTutorChat } from './AiTutorChat';
import { ReadingPracticeView } from './ReadingPracticeView';
import { GuessAndLearnView } from './GuessAndLearnView';
import { ComposeSentenceExercise } from './ComposeSentenceExercise';
import { FillBlankExercise } from './FillBlankExercise';
import { SimilarWordsView } from './SimilarWordsView';
import { SemanticColorLegend } from './SemanticColorLegend';

interface PracticeHubViewProps {
  subTab: PracticeSubTab;
  onChangeSubTab: (tab: PracticeSubTab) => void;
  words: VocabWord[];
  existingWordsLower: Set<string>;
  selectedVoice: VoiceName;
  dailyProgress: DailyChallengeProgress;
  onCompleteDaily: (dateKey: string) => void;
  onSaveNewWords: (candidates: ExtractedWordCandidate[], deckName: string) => number;
  onRateWord: (id: string, outcome: 'repeat' | 'review' | 'mastered') => void;
  onUpdateWord: (id: string, patch: Partial<VocabWord>) => void;
  onGoToExtract: () => void;
  chatMessages: ChatMessage[];
  onChangeChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  chatMode: ChatMode;
  onChangeChatMode: (mode: ChatMode) => void;
}

const SUB_TABS: Array<{
  id: PracticeSubTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'daily', label: 'التحديات اليومية', icon: CalendarCheck2 },
  { id: 'fill_blank', label: 'املا الفراغ', icon: SquarePen },
  { id: 'similar_words', label: 'الكلمات المتشابهة', icon: GitCompareArrows },
  { id: 'compose', label: 'كوّن جملة من كلماتك', icon: PenLine },
  { id: 'reading', label: 'القراءة والنطق', icon: BookOpenCheck },
  { id: 'guess', label: 'خمن وتعلم', icon: Target },
  { id: 'dictation', label: 'الاستماع والكتابة', icon: Keyboard },
  { id: 'matching', label: 'مطابقة الكلمات', icon: Grid2x2 },
  { id: 'sentences', label: 'ترتيب الجمل', icon: ListOrdered },
  { id: 'pronunciation', label: 'تمارين النطق', icon: Mic },
  { id: 'quiz', label: 'اختبار السمع', icon: Ear },
  { id: 'chat', label: 'المعلم الذكي الصوتي', icon: MessageSquareText },
];

export function PracticeHubView({
  subTab,
  onChangeSubTab,
  words,
  existingWordsLower,
  selectedVoice,
  dailyProgress,
  onCompleteDaily,
  onSaveNewWords,
  onRateWord,
  onUpdateWord,
  onGoToExtract,
  chatMessages,
  onChangeChatMessages,
  chatMode,
  onChangeChatMode,
}: PracticeHubViewProps) {
  return (
    <section className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6">
      <div className="mb-4">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-black dark:text-white">
          التمارين التفاعلية والتحديات اليومية
        </h1>
        <p className="mt-1.5 text-sm font-bold text-slate-700 dark:text-slate-300">
          درّب ذاكرتك وسمعك ونطقك عبر تمارين عملية قصيرة وتحديات يومية متجددة.
        </p>
      </div>

      <SemanticColorLegend compact className="mb-5" />

      {/* Sub-navigation 3D Green Buttons on Light Grey Strip — Balanced Mobile Grid */}
      <div
        role="tablist"
        aria-label="أنواع التمارين التفاعلية"
        className="mb-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-2.5 rounded-2xl border border-slate-300/90 dark:border-slate-700 bg-slate-200/90 dark:bg-slate-800/85 p-2 sm:p-2.5 shadow-inner"
      >
        {SUB_TABS.map((tab, idx) => {
          const Icon = tab.icon;
          const isActive = subTab === tab.id;
          const isLastOdd = SUB_TABS.length % 2 === 1 && idx === SUB_TABS.length - 1;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChangeSubTab(tab.id)}
              className={`min-h-[46px] flex items-center justify-center gap-1.5 sm:gap-2 rounded-xl bg-gradient-to-b text-white px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-extrabold transition-transform duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                isLastOdd ? 'col-span-2 sm:col-span-2 lg:col-span-2' : ''
              } ${
                isActive
                  ? 'from-emerald-600 to-emerald-700 border border-emerald-200 border-b-[5px] border-b-emerald-950 ring-2 ring-amber-300 -translate-y-0.5 shadow-[0_4px_0_0_rgba(6,78,59,0.6),0_8px_16px_rgba(16,185,129,0.28)]'
                  : 'from-emerald-500 to-emerald-600 border border-emerald-400/90 border-b-[4px] border-b-emerald-800 shadow-[0_3px_0_0_rgba(6,78,59,0.45),0_4px_10px_rgba(15,23,42,0.14)] hover:-translate-y-0.5 hover:from-emerald-500 hover:to-emerald-700 active:translate-y-[2px] active:border-b-[2px]'
              }`}
            >
              <Icon className="h-4 w-4 text-white shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Exercise Module */}
      {subTab === 'daily' && (
        <DailyChallengeView
          words={words}
          existingWordsLower={existingWordsLower}
          selectedVoice={selectedVoice}
          progress={dailyProgress}
          onCompleteToday={onCompleteDaily}
          onSaveNewWords={onSaveNewWords}
        />
      )}

      {subTab === 'fill_blank' && (
        <FillBlankExercise
          words={words}
          selectedVoice={selectedVoice}
          onRateWord={onRateWord}
        />
      )}

      {subTab === 'similar_words' && (
        <SimilarWordsView selectedVoice={selectedVoice} />
      )}

      {subTab === 'compose' && (
        <ComposeSentenceExercise
          words={words}
          selectedVoice={selectedVoice}
          onRateWord={onRateWord}
          onGoToExtract={onGoToExtract}
        />
      )}

      {subTab === 'reading' && (
        <ReadingPracticeView words={words} selectedVoice={selectedVoice} />
      )}

      {subTab === 'guess' && (
        <GuessAndLearnView
          words={words}
          selectedVoice={selectedVoice}
          onRateWord={onRateWord}
          onUpdateWord={onUpdateWord}
          onGoToExtract={onGoToExtract}
        />
      )}

      {subTab === 'dictation' && (
        <ListeningDictationExercise
          words={words}
          selectedVoice={selectedVoice}
          onRateWord={onRateWord}
          onUpdateWord={onUpdateWord}
          onGoToExtract={onGoToExtract}
        />
      )}

      {subTab === 'matching' && (
        <MatchingExercise
          words={words}
          selectedVoice={selectedVoice}
          onGoToExtract={onGoToExtract}
        />
      )}

      {subTab === 'sentences' && (
        <SentenceBuilderExercise words={words} selectedVoice={selectedVoice} />
      )}

      {subTab === 'pronunciation' && (
        <PronunciationExercise
          words={words}
          selectedVoice={selectedVoice}
          onRateWord={onRateWord}
        />
      )}

      {subTab === 'quiz' && (
        <AudioQuizView
          words={words}
          selectedVoice={selectedVoice}
          onRateWord={onRateWord}
          onUpdateWord={onUpdateWord}
          onGoToExtract={onGoToExtract}
        />
      )}

      {subTab === 'chat' && (
        <AiTutorChat
          messages={chatMessages}
          onChangeMessages={onChangeChatMessages}
          chatMode={chatMode}
          onChangeChatMode={onChangeChatMode}
          words={words}
          selectedVoice={selectedVoice}
        />
      )}
    </section>
  );
}
