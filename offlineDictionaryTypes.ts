import type {
  DictionarySpecialty,
  DifficultyLevel,
  ExtractedWordCandidate,
  PartOfSpeech,
} from '../types/vocab';

export interface BuiltInDictionaryEntry extends ExtractedWordCandidate {
  category: string;
  specialty: DictionarySpecialty;
  isBuiltIn: true;
}

export type PosCode = 'n' | 'v' | 'a' | 'd' | 'p' | 'o';
export type LevelCode = 'b' | 'i' | 'a';
export type SpecialtyCode = 'g' | 'b' | 'm' | 't' | 'e' | 'p' | 'l' | 'f' | 'd' | 'v' | 'c';

export type CompactDictTuple = [
  word: string,
  arabicMeaning: string,
  pos: PosCode,
  phonetic: string,
  exampleEn: string,
  exampleAr: string,
  level: LevelCode,
  category: string,
  specialty: SpecialtyCode,
];
