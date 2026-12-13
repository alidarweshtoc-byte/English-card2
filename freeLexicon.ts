import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { estimateWordStrengthFallback } from './sharedWords.ts';
import type { CompactDictTuple } from '../src/utils/offlineDictionaryTypes.ts';
import { EXTRA_OFFLINE_TUPLES_PART1 } from '../src/utils/offlineDictionaryExtra.ts';
import { EXTRA_OFFLINE_TUPLES_PART2 } from '../src/utils/offlineDictionaryExtra2.ts';
import { EXTRA_OFFLINE_TUPLES_PART3 } from '../src/utils/offlineDictionaryExtra3.ts';
import { EXTRA_OFFLINE_TUPLES_PART4 } from '../src/utils/offlineDictionaryExtra4.ts';
import { EXTRA_OFFLINE_TUPLES_PART5 } from '../src/utils/offlineDictionaryExtra5.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DICTIONARY_FILE_PATH = path.resolve(__dirname, '..', 'data', 'ar-en-dictionary.json');

export interface FreeExtractedWord {
  word: string;
  arabicMeaning: string;
  partOfSpeech: 'noun' | 'verb' | 'adjective' | 'adverb' | 'phrase' | 'other';
  phonetic: string;
  phoneticUs?: string;
  phoneticUk?: string;
  spellingUk?: string;
  exampleEn: string;
  exampleAr: string;
  level: 'beginner' | 'intermediate' | 'advanced';
}

export interface BilingualDictionaryEntry extends FreeExtractedWord {
  category: string;
}

const DUAL_DIALECT_OVERRIDES: Record<
  string,
  { us: string; uk: string; spellingUk?: string }
> = {
  resilient: { us: '/rɪˈzɪl.jənt/', uk: '/rɪˈzɪl.i.ənt/' },
  infrastructure: { us: '/ˈɪn.frəˌstrʌk.tʃər/', uk: '/ˈɪn.frəˌstrʌk.tʃə/' },
  sustainable: { us: '/səˈsteɪ.nə.bəl/', uk: '/səˈsteɪ.nə.bəl/' },
  innovative: { us: '/ˈɪn.ə.veɪ.tɪv/', uk: '/ˈɪn.ə.və.tɪv/' },
  efficiency: { us: '/ɪˈfɪʃ.ən.si/', uk: '/ɪˈfɪʃ.ən.si/' },
  strategy: { us: '/ˈstræt.ə.dʒi/', uk: '/ˈstræt.ə.dʒi/' },
  opportunity: { us: '/ˌɑː.pərˈtuː.nə.t̬i/', uk: '/ˌɒp.əˈtjuː.nə.ti/' },
  analyze: { us: '/ˈæn.ə.laɪz/', uk: '/ˈæn.ə.laɪz/', spellingUk: 'analyse' },
  collaborate: { us: '/kəˈlæb.ə.reɪt/', uk: '/kəˈlæb.ə.reɪt/' },
  confidence: { us: '/ˈkɑːn.fə.dəns/', uk: '/ˈkɒn.fɪ.dəns/' },
  deadline: { us: '/ˈded.laɪn/', uk: '/ˈded.laɪn/' },
  agenda: { us: '/əˈdʒen.də/', uk: '/əˈdʒen.də/' },
  conference: { us: '/ˈkɑːn.fər.əns/', uk: '/ˈkɒn.fər.əns/' },
  budget: { us: '/ˈbʌdʒ.ɪt/', uk: '/ˈbʌdʒ.ɪt/' },
  negotiate: { us: '/nəˈɡoʊ.ʃi.eɪt/', uk: '/nəˈɡəʊ.ʃi.eɪt/' },
  schedule: { us: '/ˈskedʒ.uːl/', uk: '/ˈʃed.juːl/' },
  itinerary: { us: '/aɪˈtɪn.ə.rer.i/', uk: '/aɪˈtɪn.ər.ər.i/' },
  passport: { us: '/ˈpæs.pɔːrt/', uk: '/ˈpɑːs.pɔːt/' },
  boarding: { us: '/ˈbɔːr.dɪŋ/', uk: '/ˈbɔː.dɪŋ/' },
  destination: { us: '/ˌdes.təˈneɪ.ʃən/', uk: '/ˌdes.tɪˈneɪ.ʃən/' },
  luggage: { us: '/ˈlʌɡ.ɪdʒ/', uk: '/ˈlʌɡ.ɪdʒ/' },
  accommodation: { us: '/əˌkɑː.məˈdeɪ.ʃən/', uk: '/əˌkɒm.əˈdeɪ.ʃən/' },
  water: { us: '/ˈwɑː.t̬ər/', uk: '/ˈwɔː.tə/' },
  color: { us: '/ˈkʌl.ər/', uk: '/ˈkʌl.ə/', spellingUk: 'colour' },
  favorite: { us: '/ˈfeɪ.vər.ɪt/', uk: '/ˈfeɪ.vər.ɪt/', spellingUk: 'favourite' },
  center: { us: '/ˈsen.t̬ər/', uk: '/ˈsen.tə/', spellingUk: 'centre' },
  theater: { us: '/ˈθiː.ə.t̬ər/', uk: '/ˈθɪə.tə/', spellingUk: 'theatre' },
  organize: { us: '/ˈɔːr.ɡə.naɪz/', uk: '/ˈɔː.ɡə.naɪz/', spellingUk: 'organise' },
  recognize: { us: '/ˈrek.əɡ.naɪz/', uk: '/ˈrek.əɡ.naɪz/', spellingUk: 'recognise' },
  travel: { us: '/ˈtræv.əl/', uk: '/ˈtræv.əl/' },
  architecture: { us: '/ˈɑːr.kə.tek.tʃər/', uk: '/ˈɑː.kɪ.tek.tʃə/' },
  curriculum: { us: '/kəˈrɪk.jə.ləm/', uk: '/kəˈrɪk.jə.ləm/' },
  culture: { us: '/ˈkʌl.tʃər/', uk: '/ˈkʌl.tʃə/' },
  important: { us: '/ɪmˈpɔːr.tənt/', uk: '/ɪmˈpɔː.tənt/' },
  airport: { us: '/ˈer.pɔːrt/', uk: '/ˈeə.pɔːt/' },
  doctor: { us: '/ˈdɑːk.tər/', uk: '/ˈdɒk.tə/' },
  better: { us: '/ˈbet̬.ər/', uk: '/ˈbet.ə/' },
  car: { us: '/kɑːr/', uk: '/kɑː/' },
  coffee: { us: '/ˈkɑː.fi/', uk: '/ˈkɒf.i/' },
};

export function buildDualDialectInfo(
  word: string,
  baseIpa?: string
): { phoneticUs: string; phoneticUk: string; spellingUk?: string } {
  const lower = word.trim().toLowerCase();
  const exact = DUAL_DIALECT_OVERRIDES[lower];
  if (exact) {
    return {
      phoneticUs: exact.us,
      phoneticUk: exact.uk,
      spellingUk: exact.spellingUk,
    };
  }

  const cleanBase = (baseIpa || '').trim() || `/${lower}/`;
  const inner = cleanBase.replace(/^\/|\/$/g, '');

  // Derive US vs UK IPA approximations cleanly from base IPA
  const ukInner = inner
    .replace(/ər\b/g, 'ə')
    .replace(/ər([ˈˌ.\s])/g, 'ə$1')
    .replace(/ɑːr/g, 'ɑː')
    .replace(/ɔːr/g, 'ɔː')
    .replace(/ɛr/g, 'eə')
    .replace(/ɪr/g, 'ɪə')
    .replace(/ʊr/g, 'ʊə')
    .replace(/oʊ/g, 'əʊ')
    .replace(/t̬/g, 't')
    .replace(/ɑː(?!r)/g, 'ɒ');

  const usInner = inner
    .replace(/əʊ/g, 'oʊ')
    .replace(/ɒ/g, 'ɑː');

  let spellingUk: string | undefined;
  if (/^[a-z]+$/.test(lower)) {
    if (lower.endsWith('ize') && lower.length > 5) {
      spellingUk = `${lower.slice(0, -3)}ise`;
    } else if (lower.endsWith('or') && /(color|favor|honor|humor|labor|neighbor|flavor)$/.test(lower)) {
      spellingUk = `${lower.slice(0, -2)}our`;
    } else if (lower.endsWith('er') && /(center|meter|liter|theater|fiber)$/.test(lower)) {
      spellingUk = `${lower.slice(0, -2)}re`;
    }
  }

  return {
    phoneticUs: `/${usInner || lower}/`,
    phoneticUk: `/${ukInner || lower}/`,
    ...(spellingUk && spellingUk !== lower ? { spellingUk } : {}),
  };
}

interface DictEntry {
  ar: string;
  pos: FreeExtractedWord['partOfSpeech'];
  ipa: string;
  exEn: string;
  exAr: string;
  level: FreeExtractedWord['level'];
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'where', 'while', 'for',
  'of', 'in', 'on', 'at', 'to', 'from', 'by', 'with', 'about', 'as', 'into', 'like', 'through',
  'after', 'over', 'between', 'out', 'against', 'during', 'without', 'before', 'under', 'around',
  'among', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do',
  'does', 'did', 'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must',
  'this', 'that', 'these', 'those', 'it', 'its', 'they', 'them', 'their', 'theirs', 'he', 'him',
  'his', 'she', 'her', 'hers', 'we', 'us', 'our', 'ours', 'you', 'your', 'yours', 'i', 'me', 'my',
  'mine', 'who', 'whom', 'whose', 'which', 'what', 'there', 'here', 'not', 'no', 'yes', 'so',
  'very', 'just', 'more', 'most', 'much', 'many', 'some', 'any', 'all', 'both', 'each', 'few',
  'other', 'such', 'only', 'own', 'same', 'than', 'too', 'also', 'well', 'now', 'then', 'how',
  'why', 'up', 'down', 'off', 'again', 'further', 'once', 'because', 'until', 'unless', 'since',
]);

// Curated offline English-Arabic vocabulary lexicon for instant key-free extraction
const FREE_EN_AR_DICT: Record<string, DictEntry> = {
  resilient: {
    ar: 'مرن / قادر على التكيف والصمود',
    pos: 'adjective',
    ipa: '/rɪˈzɪl.i.ənt/',
    exEn: 'A resilient team adapts quickly to sudden changes.',
    exAr: 'يتكيف الفريق المرن بسرعة مع التغييرات المفاجئة.',
    level: 'advanced',
  },
  infrastructure: {
    ar: 'بنية تحتية',
    pos: 'noun',
    ipa: '/ˈɪn.frə.strʌk.tʃər/',
    exEn: 'Strong digital infrastructure supports modern online learning.',
    exAr: 'تدعم البنية التحتية الرقمية القوية التعلم الحديث عبر الإنترنت.',
    level: 'advanced',
  },
  scalable: {
    ar: 'قابل للتوسع',
    pos: 'adjective',
    ipa: '/ˈskeɪ.lə.bəl/',
    exEn: 'They designed a scalable platform for thousands of learners.',
    exAr: 'صمموا منصة قابلة للتوسع لآلاف المتعلمين.',
    level: 'advanced',
  },
  algorithm: {
    ar: 'خوارزمية',
    pos: 'noun',
    ipa: '/ˈæl.ɡə.rɪ.ðəm/',
    exEn: 'The search algorithm finds relevant words in milliseconds.',
    exAr: 'تجد خوارزمية البحث الكلمات المناسبة في أجزاء من الثانية.',
    level: 'advanced',
  },
  algorithms: {
    ar: 'خوارزميات',
    pos: 'noun',
    ipa: '/ˈæl.ɡə.rɪ.ðəmz/',
    exEn: 'Modern software relies on efficient algorithms.',
    exAr: 'تعتمد البرمجيات الحديثة على خوارزميات فعالة.',
    level: 'advanced',
  },
  dataset: {
    ar: 'مجموعة بيانات',
    pos: 'noun',
    ipa: '/ˈdeɪ.tə.set/',
    exEn: 'Researchers analyzed a large dataset of spoken English.',
    exAr: 'حلل الباحثون مجموعة بيانات كبيرة من الإنجليزية المنطوقة.',
    level: 'intermediate',
  },
  datasets: {
    ar: 'مجموعات بيانات',
    pos: 'noun',
    ipa: '/ˈdeɪ.tə.sets/',
    exEn: 'Clean datasets improve translation quality.',
    exAr: 'تحسن مجموعات البيانات النظيفة جودة الترجمة.',
    level: 'intermediate',
  },
  efficient: {
    ar: 'فعّال / كفء',
    pos: 'adjective',
    ipa: '/ɪˈfɪʃ.ənt/',
    exEn: 'Flashcards offer an efficient way to review vocabulary.',
    exAr: 'توفر البطاقات التعليمية طريقة فعالة لمراجعة المفردات.',
    level: 'intermediate',
  },
  efficiently: {
    ar: 'بكفاءة / بفعالية',
    pos: 'adverb',
    ipa: '/ɪˈfɪʃ.ənt.li/',
    exEn: 'She organizes her study schedule efficiently.',
    exAr: 'تنظم جدول دراستها بكفاءة.',
    level: 'intermediate',
  },
  intelligence: {
    ar: 'ذكاء',
    pos: 'noun',
    ipa: '/ɪnˈtel.ɪ.dʒəns/',
    exEn: 'Emotional intelligence helps in everyday communication.',
    exAr: 'يساعد الذكاء العاطفي في التواصل اليومي.',
    level: 'intermediate',
  },
  artificial: {
    ar: 'اصطناعي',
    pos: 'adjective',
    ipa: '/ˌɑːr.tɪˈfɪʃ.əl/',
    exEn: 'Artificial light fills the library at night.',
    exAr: 'يملأ الضوء الاصطناعي المكتبة ليلاً.',
    level: 'intermediate',
  },
  process: {
    ar: 'يعالج / عملية',
    pos: 'verb',
    ipa: '/ˈprɑː.ses/',
    exEn: 'It takes time to process new vocabulary naturally.',
    exAr: 'يستغرق استيعاب المفردات الجديدة بشكل طبيعي بعض الوقت.',
    level: 'intermediate',
  },
  vast: {
    ar: 'شاسع / واسع جداً',
    pos: 'adjective',
    ipa: '/væst/',
    exEn: 'The library holds a vast collection of English books.',
    exAr: 'تضم المكتبة مجموعة واسعة جداً من الكتب الإنجليزية.',
    level: 'intermediate',
  },
  modern: {
    ar: 'حديث / عصري',
    pos: 'adjective',
    ipa: '/ˈmɒd.ən/',
    exEn: 'Modern tools make self-study much easier.',
    exAr: 'تجعل الأدوات الحديثة التعلم الذاتي أسهل بكثير.',
    level: 'beginner',
  },
  articulate: {
    ar: 'فصيح / يعبّر بوضوح',
    pos: 'adjective',
    ipa: '/ɑːrˈtɪk.jə.lət/',
    exEn: 'He is an articulate speaker during presentations.',
    exAr: 'إنه متحدث فصيح أثناء العروض التقديمية.',
    level: 'advanced',
  },
  collaborate: {
    ar: 'يتعاون',
    pos: 'verb',
    ipa: '/kəˈlæb.ə.reɪt/',
    exEn: 'Students collaborate to practice speaking English.',
    exAr: 'يتعاون الطلاب للتدرب على التحدث بالإنجليزية.',
    level: 'intermediate',
  },
  deadline: {
    ar: 'الموعد النهائي',
    pos: 'noun',
    ipa: '/ˈded.laɪn/',
    exEn: 'We finished the project before the deadline.',
    exAr: 'أنهينا المشروع قبل الموعد النهائي.',
    level: 'intermediate',
  },
  milestone: {
    ar: 'إنجاز رئيسي / محطة مهمة',
    pos: 'noun',
    ipa: '/ˈmaɪl.stoʊn/',
    exEn: 'Learning 500 words is an exciting milestone.',
    exAr: 'تعلم 500 كلمة يعد إنجازاً رئيسياً مشوقاً.',
    level: 'intermediate',
  },
  strategy: {
    ar: 'استراتيجية / خطة عمل',
    pos: 'noun',
    ipa: '/ˈstræt.ə.dʒi/',
    exEn: 'Spaced repetition is a smart memory strategy.',
    exAr: 'التكرار المتباعد استراتيجية ذكية للذاكرة.',
    level: 'intermediate',
  },
  sustainable: {
    ar: 'مستدام',
    pos: 'adjective',
    ipa: '/səˈsteɪ.nə.bəl/',
    exEn: 'Daily 10-minute practice builds a sustainable habit.',
    exAr: 'الممارسة اليومية لعشر دقائق تبني عادة مستدامة.',
    level: 'advanced',
  },
  innovative: {
    ar: 'مبتكر / إبداعي',
    pos: 'adjective',
    ipa: '/ˈɪn.ə.veɪ.tɪv/',
    exEn: 'Teachers shared innovative ideas for language games.',
    exAr: 'شارك المعلمون أفكاراً مبتكرة لألعاب اللغة.',
    level: 'advanced',
  },
  boarding: {
    ar: 'صعود الطائرة / الركوب',
    pos: 'noun',
    ipa: '/ˈbɔːr.dɪŋ/',
    exEn: 'Boarding begins twenty minutes before departure.',
    exAr: 'يبدأ الصعود إلى الطائرة قبل الإقلاع بعشرين دقيقة.',
    level: 'intermediate',
  },
  gate: {
    ar: 'بوابة',
    pos: 'noun',
    ipa: '/ɡeɪt/',
    exEn: 'Our flight leaves from gate twelve.',
    exAr: 'تغادر رحلتنا من البوابة الثانية عشرة.',
    level: 'beginner',
  },
  flight: {
    ar: 'رحلة جوية',
    pos: 'noun',
    ipa: '/flaɪt/',
    exEn: 'The morning flight arrived right on time.',
    exAr: 'وصلت الرحلة الصباحية في الموعد المحدد تماماً.',
    level: 'beginner',
  },
  layover: {
    ar: 'توقف مؤقت بين الرحلات',
    pos: 'noun',
    ipa: '/ˈleɪ.oʊ.vər/',
    exEn: 'We had a two-hour layover in Istanbul.',
    exAr: 'كان لدينا توقف مؤقت لمدة ساعتين في إسطنبول.',
    level: 'intermediate',
  },
  destination: {
    ar: 'وجهة السفر',
    pos: 'noun',
    ipa: '/ˌdes.tɪˈneɪ.ʃən/',
    exEn: 'Paris is a popular tourist destination.',
    exAr: 'باريس وجهة سياحية شهيرة.',
    level: 'intermediate',
  },
  brief: {
    ar: 'موجز / قصير',
    pos: 'adjective',
    ipa: '/briːf/',
    exEn: 'Let us take a brief break before continuing.',
    exAr: 'لنأخذ استراحة قصيرة قبل المتابعة.',
    level: 'intermediate',
  },
  paradigm: {
    ar: 'نموذج فكري / إطار',
    pos: 'noun',
    ipa: '/ˈpær.ə.daɪm/',
    exEn: 'Remote work created a new paradigm for companies.',
    exAr: 'أوجد العمل عن بُعد نموذجاً جديداً للشركات.',
    level: 'advanced',
  },
  ubiquitous: {
    ar: 'منتشر في كل مكان',
    pos: 'adjective',
    ipa: '/juːˈbɪk.wɪ.təs/',
    exEn: 'Smartphones have become ubiquitous in modern life.',
    exAr: 'أصبحت الهواتف الذكية منتشرة في كل مكان في الحياة الحديثة.',
    level: 'advanced',
  },
  mitigate: {
    ar: 'يخفف من / يحدّ من',
    pos: 'verb',
    ipa: '/ˈmɪt.ɪ.ɡeɪt/',
    exEn: 'Careful planning can mitigate unexpected risks.',
    exAr: 'يمكن للتخطيط الدقيق أن يخفف من المخاطر غير المتوقعة.',
    level: 'advanced',
  },
  unprecedented: {
    ar: 'غير مسبوق',
    pos: 'adjective',
    ipa: '/ʌnˈpres.ɪ.den.tɪd/',
    exEn: 'Online education saw unprecedented growth recently.',
    exAr: 'شهد التعليم عبر الإنترنت نمواً غير مسبوق مؤخراً.',
    level: 'advanced',
  },
  opportunity: {
    ar: 'فرصة',
    pos: 'noun',
    ipa: '/ˌɒp.ərˈtuː.nə.ti/',
    exEn: 'This course is a great opportunity to improve.',
    exAr: 'هذه الدورة فرصة رائعة للتحسن.',
    level: 'intermediate',
  },
  achieve: {
    ar: 'يحقق / ينجز',
    pos: 'verb',
    ipa: '/əˈtʃiːv/',
    exEn: 'Consistent effort helps you achieve your goals.',
    exAr: 'يساعدك الجهد المستمر على تحقيق أهدافك.',
    level: 'intermediate',
  },
  confident: {
    ar: 'واثق',
    pos: 'adjective',
    ipa: '/ˈkɒn.fɪ.dənt/',
    exEn: 'Daily speaking practice makes you more confident.',
    exAr: 'التدرب اليومي على التحدث يجعلك أكثر ثقة.',
    level: 'intermediate',
  },
  communicate: {
    ar: 'يتواصل',
    pos: 'verb',
    ipa: '/kəˈmjuː.nɪ.keɪt/',
    exEn: 'Learning common phrases helps you communicate easily.',
    exAr: 'تعلم العبارات الشائعة يساعدك على التواصل بسهولة.',
    level: 'intermediate',
  },
  experience: {
    ar: 'تجربة / خبرة',
    pos: 'noun',
    ipa: '/ɪkˈspɪr.i.əns/',
    exEn: 'Traveling abroad is a valuable life experience.',
    exAr: 'السفر للخارج تجربة حياتية قيمة.',
    level: 'intermediate',
  },
  improve: {
    ar: 'يحسّن / يطوّر',
    pos: 'verb',
    ipa: '/ɪmˈpruːv/',
    exEn: 'Reading every day will quickly improve your English.',
    exAr: 'القراءة يومياً ستحسن لغتك الإنجليزية بسرعة.',
    level: 'beginner',
  },
  knowledge: {
    ar: 'معرفة / علم',
    pos: 'noun',
    ipa: '/ˈnɒl.ɪdʒ/',
    exEn: 'Sharing knowledge benefits the whole community.',
    exAr: 'مشاركة المعرفة تفيد المجتمع بأكمله.',
    level: 'intermediate',
  },
  practice: {
    ar: 'ممارسة / يتدرّب',
    pos: 'noun',
    ipa: '/ˈpræk.tɪs/',
    exEn: 'Regular practice is the key to fluency.',
    exAr: 'الممارسة المنتظمة هي مفتاح الطلاقة.',
    level: 'beginner',
  },
  remember: {
    ar: 'يتذكر',
    pos: 'verb',
    ipa: '/rɪˈmem.bər/',
    exEn: 'Visual cards help you remember new meanings.',
    exAr: 'تساعدك البطاقات المرئية على تذكر المعاني الجديدة.',
    level: 'beginner',
  },
  understand: {
    ar: 'يفهم',
    pos: 'verb',
    ipa: '/ˌʌn.dərˈstænd/',
    exEn: 'Listen slowly to understand every word.',
    exAr: 'استمع ببطء لتفهم كل كلمة.',
    level: 'beginner',
  },
  vocabulary: {
    ar: 'مفردات اللغة',
    pos: 'noun',
    ipa: '/vəˈkæb.jə.ler.i/',
    exEn: 'Building vocabulary takes a few minutes each day.',
    exAr: 'بناء المفردات يستغرق بضع دقائق كل يوم.',
    level: 'intermediate',
  },
  book: {
    ar: 'كتاب',
    pos: 'noun',
    ipa: '/bʊk/',
    exEn: 'I read an interesting book before sleep.',
    exAr: 'أقرأ كتاباً ممتعاً قبل النوم.',
    level: 'beginner',
  },
  water: {
    ar: 'ماء',
    pos: 'noun',
    ipa: '/ˈwɔː.tər/',
    exEn: 'Drink plenty of fresh water every day.',
    exAr: 'اشرب الكثير من الماء العذب كل يوم.',
    level: 'beginner',
  },
  friend: {
    ar: 'صديق',
    pos: 'noun',
    ipa: '/frend/',
    exEn: 'A true friend always supports you.',
    exAr: 'الصديق الحقيقي يدعمك دائماً.',
    level: 'beginner',
  },
  work: {
    ar: 'عمل / يعمل',
    pos: 'noun',
    ipa: '/wɜːrk/',
    exEn: 'Hard work brings lasting results.',
    exAr: 'العمل الجاد يجلب نتائج دائمة.',
    level: 'beginner',
  },
  study: {
    ar: 'يدرس / دراسة',
    pos: 'verb',
    ipa: '/ˈstʌd.i/',
    exEn: 'We study English together every evening.',
    exAr: 'ندرس الإنجليزية معاً كل مساء.',
    level: 'beginner',
  },
  learn: {
    ar: 'يتعلم',
    pos: 'verb',
    ipa: '/lɜːrn/',
    exEn: 'Children learn new languages very quickly.',
    exAr: 'يتعلم الأطفال اللغات الجديدة بسرعة كبيرة.',
    level: 'beginner',
  },
  language: {
    ar: 'لغة',
    pos: 'noun',
    ipa: '/ˈlæŋ.ɡwɪdʒ/',
    exEn: 'English is a widely spoken global language.',
    exAr: 'الإنجليزية لغة عالمية واسعة الانتشار.',
    level: 'beginner',
  },
  success: {
    ar: 'نجاح',
    pos: 'noun',
    ipa: '/səkˈses/',
    exEn: 'Patience and curiosity lead to success.',
    exAr: 'الصبر والفضول يقودان إلى النجاح.',
    level: 'intermediate',
  },
  challenge: {
    ar: 'تحدٍّ / يتحدى',
    pos: 'noun',
    ipa: '/ˈtʃæl.ɪndʒ/',
    exEn: 'Every new challenge helps us grow stronger.',
    exAr: 'كل تحدٍّ جديد يساعدنا على أن نصبح أقوى.',
    level: 'intermediate',
  },
  solution: {
    ar: 'حل',
    pos: 'noun',
    ipa: '/səˈluː.ʃən/',
    exEn: 'We found a simple solution to the problem.',
    exAr: 'وجدنا حلاً بسيطاً للمشكلة.',
    level: 'intermediate',
  },
  project: {
    ar: 'مشروع',
    pos: 'noun',
    ipa: '/ˈprɒdʒ.ekt/',
    exEn: 'Our team launched a new educational project.',
    exAr: 'أطلق فريقنا مشروعاً تعليمياً جديداً.',
    level: 'intermediate',
  },
  decision: {
    ar: 'قرار',
    pos: 'noun',
    ipa: '/dɪˈsɪʒ.ən/',
    exEn: 'Think carefully before making a major decision.',
    exAr: 'فكر جيداً قبل اتخاذ قرار مهم.',
    level: 'intermediate',
  },
  future: {
    ar: 'مستقبل',
    pos: 'noun',
    ipa: '/ˈfjuː.tʃər/',
    exEn: 'Education shapes a brighter future.',
    exAr: 'التعليم يصنع مستقبلاً أكثر إشراقاً.',
    level: 'beginner',
  },
  creative: {
    ar: 'مبدع / خلاّق',
    pos: 'adjective',
    ipa: '/kriˈeɪ.tɪv/',
    exEn: 'She has a creative approach to writing.',
    exAr: 'لديها أسلوب إبداعي في الكتابة.',
    level: 'intermediate',
  },
  focus: {
    ar: 'تركيز / يركّز',
    pos: 'verb',
    ipa: '/ˈfoʊ.kəs/',
    exEn: 'Focus on five useful words at a time.',
    exAr: 'ركز على خمس كلمات مفيدة في كل مرة.',
    level: 'intermediate',
  },
  important: {
    ar: 'مهم',
    pos: 'adjective',
    ipa: '/ɪmˈpɔːr.tənt/',
    exEn: 'Clear pronunciation is important when speaking.',
    exAr: 'النطق الواضح مهم عند التحدث.',
    level: 'beginner',
  },
  rely: {
    ar: 'يعتمد على',
    pos: 'verb',
    ipa: '/rɪˈlaɪ/',
    exEn: 'You can rely on daily notes to track progress.',
    exAr: 'يمكنك الاعتماد على الملاحظات اليومية لمتابعة التقدم.',
    level: 'intermediate',
  },
  relies: {
    ar: 'يعتمد على',
    pos: 'verb',
    ipa: '/rɪˈlaɪz/',
    exEn: 'Success relies on steady preparation.',
    exAr: 'يعتمد النجاح على التحضير المستمر.',
    level: 'intermediate',
  },
  between: {
    ar: 'بين',
    pos: 'other',
    ipa: '/bɪˈtwiːn/',
    exEn: 'Notice the difference between the two meanings.',
    exAr: 'لاحظ الفرق بين المعنيين.',
    level: 'beginner',
  },
  without: {
    ar: 'بدون / من دون',
    pos: 'other',
    ipa: '/wɪˈðaʊt/',
    exEn: 'The offline dictionary works without internet.',
    exAr: 'يعمل القاموس المدمج بدون إنترنت.',
    level: 'beginner',
  },
  although: {
    ar: 'على الرغم من / مع أن',
    pos: 'other',
    ipa: '/ɔːlˈðoʊ/',
    exEn: 'Although it was difficult, he kept practicing.',
    exAr: 'على الرغم من صعوبته، واصل التدرب.',
    level: 'intermediate',
  },
  however: {
    ar: 'مع ذلك / إلا أن',
    pos: 'adverb',
    ipa: '/haʊˈev.ər/',
    exEn: 'The task was tough; however, we completed it on time.',
    exAr: 'كانت المهمة صعبة؛ ومع ذلك، أنجزناها في الوقت المحدد.',
    level: 'intermediate',
  },
  because: {
    ar: 'لأن / بسبب',
    pos: 'other',
    ipa: '/bɪˈkɑːz/',
    exEn: 'Practice daily because consistency builds fluency.',
    exAr: 'تدرّب يومياً لأن الاستمرارية تبني الطلاقة.',
    level: 'beginner',
  },
  through: {
    ar: 'من خلال / عبر',
    pos: 'other',
    ipa: '/θruː/',
    exEn: 'You learn naturally through listening and reading.',
    exAr: 'تتعلم بشكل طبيعي من خلال الاستماع والقراءة.',
    level: 'beginner',
  },
  during: {
    ar: 'أثناء / خلال',
    pos: 'other',
    ipa: '/ˈdʊr.ɪŋ/',
    exEn: 'Stay focused during your study session.',
    exAr: 'حافظ على تركيزك أثناء جلسة الدراسة.',
    level: 'beginner',
  },
  provide: {
    ar: 'يوفر / يقدم',
    pos: 'verb',
    ipa: '/prəˈvaɪd/',
    exEn: 'Examples provide clear context for new words.',
    exAr: 'توفر الأمثلة سياقاً واضحاً للكلمات الجديدة.',
    level: 'intermediate',
  },
  require: {
    ar: 'يتطلب / يستلزم',
    pos: 'verb',
    ipa: '/rɪˈkwaɪər/',
    exEn: 'Fluency skills require steady practice.',
    exAr: 'تتطلب مهارات الطلاقة ممارسة مستمرة.',
    level: 'intermediate',
  },
  consider: {
    ar: 'يفكر في / يعتبر',
    pos: 'verb',
    ipa: '/kənˈsɪd.ər/',
    exEn: 'Consider the context before choosing a translation.',
    exAr: 'انظر في السياق قبل اختيار الترجمة.',
    level: 'intermediate',
  },
  suggest: {
    ar: 'يقترح',
    pos: 'verb',
    ipa: '/səˈdʒest/',
    exEn: 'Teachers suggest reviewing tricky words twice.',
    exAr: 'يقترح المعلمون مراجعة الكلمات الصعبة مرتين.',
    level: 'intermediate',
  },
  explain: {
    ar: 'يشرح / يوضح',
    pos: 'verb',
    ipa: '/ɪkˈspleɪn/',
    exEn: 'Please explain this rule in simple words.',
    exAr: 'يرجى شرح هذه القاعدة بكلمات بسيطة.',
    level: 'beginner',
  },
  describe: {
    ar: 'يصف',
    pos: 'verb',
    ipa: '/dɪˈskraɪb/',
    exEn: 'Try to describe your morning routine in English.',
    exAr: 'حاول أن تصف روتينك الصباحي بالإنجليزية.',
    level: 'beginner',
  },
  discover: {
    ar: 'يكتشف',
    pos: 'verb',
    ipa: '/dɪˈskʌv.ər/',
    exEn: 'Read daily to discover useful expressions.',
    exAr: 'اقرأ يومياً لتكتشف تعبيرات مفيدة.',
    level: 'beginner',
  },
  support: {
    ar: 'يدعم / دعم',
    pos: 'verb',
    ipa: '/səˈpɔːrt/',
    exEn: 'Good examples support long-term memory.',
    exAr: 'تدعم الأمثلة الجيدة الذاكرة طويلة المدى.',
    level: 'beginner',
  },
  reduce: {
    ar: 'يقلل / يخفض',
    pos: 'verb',
    ipa: '/rɪˈduːs/',
    exEn: 'Daily review helps reduce forgetting.',
    exAr: 'تساعد المراجعة اليومية على تقليل النسيان.',
    level: 'intermediate',
  },
  increase: {
    ar: 'يزيد / زيادة',
    pos: 'verb',
    ipa: '/ɪnˈkriːs/',
    exEn: 'Reading articles will increase your vocabulary.',
    exAr: 'قراءة المقالات ستزيد من مفرداتك.',
    level: 'intermediate',
  },
  available: {
    ar: 'متاح / متوفر',
    pos: 'adjective',
    ipa: '/əˈveɪ.lə.bəl/',
    exEn: 'Saved flashcards are available anytime.',
    exAr: 'البطاقات المحفوظة متاحة في أي وقت.',
    level: 'beginner',
  },
  necessary: {
    ar: 'ضروري / لازم',
    pos: 'adjective',
    ipa: '/ˈnes.ə.ser.i/',
    exEn: 'Patience is necessary when mastering a language.',
    exAr: 'الصبر ضروري عند إتقان أي لغة.',
    level: 'intermediate',
  },
  different: {
    ar: 'مختلف',
    pos: 'adjective',
    ipa: '/ˈdɪf.ər.ənt/',
    exEn: 'Words can carry different meanings in context.',
    exAr: 'قد تحمل الكلمات معاني مختلفة حسب السياق.',
    level: 'beginner',
  },
  similar: {
    ar: 'مشابه / مماثل',
    pos: 'adjective',
    ipa: '/ˈsɪm.ə.lər/',
    exEn: 'Compare similar adjectives to avoid confusion.',
    exAr: 'قارن بين الصفات المتشابهة لتجنب الخلط.',
    level: 'intermediate',
  },
  simple: {
    ar: 'بسيط',
    pos: 'adjective',
    ipa: '/ˈsɪm.pəl/',
    exEn: 'Start with simple sentences every morning.',
    exAr: 'ابدأ بجمل بسيطة كل صباح.',
    level: 'beginner',
  },
  clear: {
    ar: 'واضح',
    pos: 'adjective',
    ipa: '/klɪr/',
    exEn: 'Clear audio makes listening much easier.',
    exAr: 'الصوت الواضح يجعل الاستماع أسهل بكثير.',
    level: 'beginner',
  },
  possible: {
    ar: 'ممكن',
    pos: 'adjective',
    ipa: '/ˈpɑː.sə.bəl/',
    exEn: 'Fluent speaking is possible with daily effort.',
    exAr: 'التحدث بطلاقة ممكن مع الجهد اليومي.',
    level: 'beginner',
  },
  behavior: {
    ar: 'سلوك / تصرف',
    pos: 'noun',
    ipa: '/bɪˈheɪv.jər/',
    exEn: 'Consistent study behavior shapes strong habits.',
    exAr: 'سلوك الدراسة المنتظم يصنع عادات قوية.',
    level: 'intermediate',
  },
  environment: {
    ar: 'بيئة',
    pos: 'noun',
    ipa: '/ɪnˈvaɪ.rən.mənt/',
    exEn: 'A calm study environment boosts focus.',
    exAr: 'بيئة الدراسة الهادئة تعزز التركيز.',
    level: 'intermediate',
  },
  education: {
    ar: 'تعليم',
    pos: 'noun',
    ipa: '/ˌedʒ.əˈkeɪ.ʃən/',
    exEn: 'Modern education relies on interactive tools.',
    exAr: 'يعتمد التعليم الحديث على الأدوات التفاعلية.',
    level: 'intermediate',
  },
  research: {
    ar: 'بحث علمي / يبحث',
    pos: 'noun',
    ipa: '/rɪˈsɜːrtʃ/',
    exEn: 'Research shows spaced repetition improves recall.',
    exAr: 'تظهر الأبحاث أن التكرار المتباعد يحسن الاسترجاع.',
    level: 'intermediate',
  },
  evidence: {
    ar: 'دليل / برهان',
    pos: 'noun',
    ipa: '/ˈev.ə.dəns/',
    exEn: 'Look for clear evidence in the text.',
    exAr: 'ابحث عن دليل واضح في النص.',
    level: 'intermediate',
  },
  impact: {
    ar: 'تأثير / أثر',
    pos: 'noun',
    ipa: '/ˈɪm.pækt/',
    exEn: 'Daily reading has a strong impact on fluency.',
    exAr: 'للقراءة اليومية تأثير قوي على الطلاقة.',
    level: 'intermediate',
  },
  purpose: {
    ar: 'هدف / غرض',
    pos: 'noun',
    ipa: '/ˈpɜːr.pəs/',
    exEn: 'Set a clear purpose for every study session.',
    exAr: 'حدد غرضاً واضحاً لكل جلسة دراسة.',
    level: 'intermediate',
  },
  benefit: {
    ar: 'فائدة / منفعة',
    pos: 'noun',
    ipa: '/ˈben.ə.fɪt/',
    exEn: 'Active recall offers an immediate memory benefit.',
    exAr: 'يمنح الاسترجاع النشط فائدة فورية للذاكرة.',
    level: 'intermediate',
  },
  health: {
    ar: 'صحة',
    pos: 'noun',
    ipa: '/helθ/',
    exEn: 'Good sleep supports mental health and memory.',
    exAr: 'النوم الجيد يدعم الصحة الذهنية والذاكرة.',
    level: 'beginner',
  },
  history: {
    ar: 'تاريخ',
    pos: 'noun',
    ipa: '/ˈhɪs.tər.i/',
    exEn: 'History helps us understand how languages evolve.',
    exAr: 'يساعدنا التاريخ على فهم كيف تتطور اللغات.',
    level: 'beginner',
  },
  society: {
    ar: 'مجتمع',
    pos: 'noun',
    ipa: '/səˈsaɪ.ə.t̬i/',
    exEn: 'Education benefits every part of society.',
    exAr: 'التعليم يفيد كل جزء من المجتمع.',
    level: 'intermediate',
  },
  attention: {
    ar: 'انتباه / تركيز',
    pos: 'noun',
    ipa: '/əˈten.ʃən/',
    exEn: 'Pay attention to stress patterns in long words.',
    exAr: 'انتبه لمواضع التشديد في الكلمات الطويلة.',
    level: 'beginner',
  },
  progress: {
    ar: 'تقدّم / يتقدم',
    pos: 'noun',
    ipa: '/ˈprɑː.ɡres/',
    exEn: 'Track your weekly progress to stay motivated.',
    exAr: 'تابع تقدمك الأسبوعي لتحافظ على حماسك.',
    level: 'beginner',
  },
  prepare: {
    ar: 'يحضر / يجهز',
    pos: 'verb',
    ipa: '/prɪˈper/',
    exEn: 'Prepare a few example cards before the quiz.',
    exAr: 'جهز بضع بطاقات أمثلة قبل الاختبار.',
    level: 'beginner',
  },
  respect: {
    ar: 'احترام / يحترم',
    pos: 'noun',
    ipa: '/rɪˈspekt/',
    exEn: 'Mutual respect builds strong teamwork.',
    exAr: 'الاحترام المتبادل يبني عملاً جماعياً قوياً.',
    level: 'beginner',
  },
  responsibility: {
    ar: 'مسؤولية',
    pos: 'noun',
    ipa: '/rɪˌspɑːn.səˈbɪl.ə.t̬i/',
    exEn: 'Taking responsibility speeds up personal growth.',
    exAr: 'تحمل المسؤولية يسرّع النمو الشخصي.',
    level: 'intermediate',
  },
};

function normalizeArabicText(input: string): string {
  return input
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove tashkeel diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

function loadDictionaryFileEntries(): BilingualDictionaryEntry[] {
  const byWordLower = new Map<string, BilingualDictionaryEntry>();

  try {
    if (fs.existsSync(DICTIONARY_FILE_PATH)) {
      const raw = fs.readFileSync(DICTIONARY_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Array<Partial<BilingualDictionaryEntry>>;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const word = String(item.word || '').trim();
          const arabicMeaning = String(item.arabicMeaning || '').trim();
          if (!word || !arabicMeaning) continue;
          const posRaw = String(item.partOfSpeech || 'other').toLowerCase();
          const partOfSpeech: FreeExtractedWord['partOfSpeech'] =
            posRaw === 'noun' ||
            posRaw === 'verb' ||
            posRaw === 'adjective' ||
            posRaw === 'adverb' ||
            posRaw === 'phrase'
              ? posRaw
              : 'other';
          const levelRaw = String(item.level || '').toLowerCase();
          const level: FreeExtractedWord['level'] =
            levelRaw === 'beginner' || levelRaw === 'intermediate' || levelRaw === 'advanced'
              ? levelRaw
              : estimateWordStrengthFallback(word);
          const entry: BilingualDictionaryEntry = {
            word,
            arabicMeaning,
            partOfSpeech,
            phonetic: String(item.phonetic || '').trim() || `/${word.toLowerCase()}/`,
            exampleEn: String(item.exampleEn || '').trim(),
            exampleAr: String(item.exampleAr || '').trim(),
            level,
            category: String(item.category || 'مفردات عامة').trim() || 'مفردات عامة',
          };
          byWordLower.set(word.toLowerCase(), entry);

          // Also enrich FREE_EN_AR_DICT in memory so offline extraction uses all file entries
          if (!FREE_EN_AR_DICT[word.toLowerCase()]) {
            FREE_EN_AR_DICT[word.toLowerCase()] = {
              ar: entry.arabicMeaning,
              pos: entry.partOfSpeech,
              ipa: entry.phonetic,
              exEn: entry.exampleEn,
              exAr: entry.exampleAr,
              level: entry.level,
            };
          }
        }
      }
    }
  } catch {
    // Fallback gracefully to in-memory FREE_EN_AR_DICT
  }

  const extraTupleArrays: CompactDictTuple[][] = [
    EXTRA_OFFLINE_TUPLES_PART1,
    EXTRA_OFFLINE_TUPLES_PART2,
    EXTRA_OFFLINE_TUPLES_PART3,
    EXTRA_OFFLINE_TUPLES_PART4,
    EXTRA_OFFLINE_TUPLES_PART5,
  ];
  const TUPLE_POS: Record<string, FreeExtractedWord['partOfSpeech']> = {
    n: 'noun',
    v: 'verb',
    a: 'adjective',
    d: 'adverb',
    p: 'phrase',
    o: 'other',
  };
  const TUPLE_LVL: Record<string, FreeExtractedWord['level']> = {
    b: 'beginner',
    i: 'intermediate',
    a: 'advanced',
  };

  for (const tupleList of extraTupleArrays) {
    for (const [word, ar, posCode, ipa, exEn, exAr, lvlCode, category] of tupleList) {
      const cleanWord = word.trim();
      const lower = cleanWord.toLowerCase();
      if (!lower || !ar.trim()) continue;
      const pos = TUPLE_POS[posCode] || 'other';
      const level = TUPLE_LVL[lvlCode] || estimateWordStrengthFallback(cleanWord);
      if (!FREE_EN_AR_DICT[lower]) {
        FREE_EN_AR_DICT[lower] = {
          ar: ar.trim(),
          pos,
          ipa: ipa.trim() || `/${lower}/`,
          exEn: exEn.trim(),
          exAr: exAr.trim(),
          level,
        };
      }
      if (!byWordLower.has(lower)) {
        byWordLower.set(lower, {
          word: cleanWord,
          arabicMeaning: ar.trim(),
          partOfSpeech: pos,
          phonetic: ipa.trim() || `/${lower}/`,
          exampleEn: exEn.trim(),
          exampleAr: exAr.trim(),
          level,
          category: category.trim() || 'مفردات عامة',
        });
      }
    }
  }

  for (const [key, val] of Object.entries(FREE_EN_AR_DICT)) {
    if (!byWordLower.has(key.toLowerCase())) {
      byWordLower.set(key.toLowerCase(), {
        word: key,
        arabicMeaning: val.ar,
        partOfSpeech: val.pos,
        phonetic: val.ipa,
        exampleEn: val.exEn,
        exampleAr: val.exAr,
        level: val.level,
        category: 'مفردات عامة',
      });
    }
  }

  for (const entry of byWordLower.values()) {
    const dialect = buildDualDialectInfo(entry.word, entry.phonetic);
    entry.phoneticUs = dialect.phoneticUs;
    entry.phoneticUk = dialect.phoneticUk;
    if (dialect.spellingUk) {
      entry.spellingUk = dialect.spellingUk;
    }
  }

  return Array.from(byWordLower.values());
}

const BUILTIN_DICTIONARY_ENTRIES: BilingualDictionaryEntry[] = loadDictionaryFileEntries();

export function getBuiltInDictionaryEntries(): BilingualDictionaryEntry[] {
  return BUILTIN_DICTIONARY_ENTRIES;
}

export function searchBuiltInDictionary(options?: {
  query?: string;
  category?: string;
  level?: string;
  excludeExampleOnly?: boolean;
}): BilingualDictionaryEntry[] {
  const qRaw = (options?.query || '').trim();
  const qLower = qRaw.toLowerCase();
  const qAr = normalizeArabicText(qRaw);
  const cat = (options?.category || '').trim();
  const lvl = (options?.level || '').trim().toLowerCase();
  const candidateForms = qLower ? getCandidateBaseForms(qLower) : [];

  const filtered: Array<{ entry: BilingualDictionaryEntry; score: number }> = [];

  for (const entry of BUILTIN_DICTIONARY_ENTRIES) {
    if (cat && cat !== 'all' && entry.category !== cat) continue;
    if (lvl && lvl !== 'all' && entry.level !== lvl) continue;
    if (!qRaw) {
      filtered.push({ entry, score: 1 });
      continue;
    }

    const wLower = entry.word.toLowerCase();
    const arMeaningNorm = normalizeArabicText(entry.arabicMeaning);
    const arSegments = arMeaningNorm.split(/[\/،,]+/).map((s) => s.trim()).filter(Boolean);
    let score = 0;

    if (wLower === qLower) score = 200;
    else if (candidateForms.includes(wLower)) score = 170;
    else if (arSegments.some((s) => s === qAr) || (qAr && arMeaningNorm === qAr)) score = 150;
    else if (qLower && wLower.startsWith(qLower)) score = 120;
    else if (qLower && wLower.includes(qLower)) score = 80;
    else if (qAr && arMeaningNorm.includes(qAr)) score = 70;
    else if (!options?.excludeExampleOnly) {
      const arExNorm = normalizeArabicText(entry.exampleAr);
      if (qLower && entry.exampleEn.toLowerCase().includes(qLower)) score = 10;
      else if (qAr && arExNorm.includes(qAr)) score = 10;
    }

    if (score > 0) {
      filtered.push({ entry, score });
    }
  }

  if (qRaw) {
    filtered.sort((a, b) => b.score - a.score || a.entry.word.localeCompare(b.entry.word));
  }

  return filtered.map((item) => item.entry);
}

const IRREGULAR_LEMMAS: Record<string, string> = {
  went: 'go',
  gone: 'go',
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
  children: 'child',
  men: 'man',
  women: 'woman',
  people: 'person',
  feet: 'foot',
  teeth: 'tooth',
  mice: 'mouse',
  had: 'have',
  has: 'have',
  did: 'do',
  done: 'do',
  made: 'make',
  said: 'say',
  took: 'take',
  taken: 'take',
  saw: 'see',
  seen: 'see',
  came: 'come',
  knew: 'know',
  known: 'know',
  thought: 'think',
  wrote: 'write',
  written: 'write',
  spoke: 'speak',
  spoken: 'speak',
  gave: 'give',
  given: 'give',
  found: 'find',
  felt: 'feel',
  left: 'leave',
  kept: 'keep',
  held: 'hold',
  brought: 'bring',
  bought: 'buy',
  taught: 'teach',
  caught: 'catch',
  understood: 'understand',
  ran: 'run',
  swam: 'swim',
  begun: 'begin',
  began: 'begin',
  ate: 'eat',
  eaten: 'eat',
  drank: 'drink',
  drunk: 'drink',
  slept: 'sleep',
  got: 'get',
  gotten: 'get',
  sent: 'send',
  built: 'build',
  lost: 'lose',
  won: 'win',
  paid: 'pay',
  met: 'meet',
  told: 'tell',
  heard: 'hear',
  drove: 'drive',
  driven: 'drive',
  broke: 'break',
  broken: 'break',
  chose: 'choose',
  chosen: 'choose',
};

function getCandidateBaseForms(wordLower: string): string[] {
  const clean = wordLower.trim().toLowerCase();
  const candidates: string[] = [];
  const push = (...words: string[]) => {
    for (const w of words) {
      if (w && w.length >= 2 && !candidates.includes(w)) {
        candidates.push(w);
      }
    }
  };
  push(clean);
  if (IRREGULAR_LEMMAS[clean]) push(IRREGULAR_LEMMAS[clean]);
  if (clean.endsWith('ies') && clean.length > 4) push(`${clean.slice(0, -3)}y`);
  if (clean.endsWith('ied') && clean.length > 4) push(`${clean.slice(0, -3)}y`);
  if (clean.endsWith('ves') && clean.length > 4) {
    push(`${clean.slice(0, -3)}f`, `${clean.slice(0, -3)}fe`);
  }
  if (clean.endsWith('es') && clean.length > 3) push(clean.slice(0, -2), clean.slice(0, -1));
  if (clean.endsWith('s') && clean.length > 3 && !clean.endsWith('ss')) push(clean.slice(0, -1));
  if (clean.endsWith('ing') && clean.length > 5) {
    const stem = clean.slice(0, -3);
    push(stem, `${stem}e`);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      push(stem.slice(0, -1));
    }
  }
  if (clean.endsWith('ed') && clean.length > 4) {
    const stem = clean.slice(0, -2);
    push(stem, `${stem}e`);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      push(stem.slice(0, -1));
    }
  }
  if (clean.endsWith('ly') && clean.length > 4) push(clean.slice(0, -2));
  if (clean.endsWith('er') && clean.length > 4) push(clean.slice(0, -2), clean.slice(0, -1));
  if (clean.endsWith('est') && clean.length > 5) push(clean.slice(0, -3), clean.slice(0, -2));
  return candidates;
}

function lookupLocalLexiconEntry(wordLower: string): DictEntry | undefined {
  for (const form of getCandidateBaseForms(wordLower)) {
    const hit = FREE_EN_AR_DICT[form];
    if (hit) return hit;
  }
  return undefined;
}

const translationPhraseCache = new Map<string, string>();

const dictionaryCache = new Map<
  string,
  {
    ipa?: string;
    pos?: FreeExtractedWord['partOfSpeech'];
    exampleEn?: string;
    exampleAr?: string;
    arabicMeaning?: string;
  }
>();

const DICTIONARY_API_BASE = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const TRANSLATE_API_BASE = 'https://api.mymemory.translated.net/get';
const GOOGLE_GTX_TRANSLATE_BASE = 'https://translate.googleapis.com/translate_a/single';

function mapPos(raw?: string): FreeExtractedWord['partOfSpeech'] {
  const lower = (raw || '').toLowerCase().trim();
  if (lower === 'noun' || lower === 'verb' || lower === 'adjective' || lower === 'adverb') {
    return lower;
  }
  return 'other';
}

function isValidArabicTranslation(candidate: string, sourceText: string): boolean {
  const cleaned = candidate.replace(/[<>]/g, '').trim();
  if (!cleaned) return false;
  if (!/[\u0600-\u06FF]/.test(cleaned)) return false;
  if (/MYMEMORY WARNING|INVALID QUERY|PLEASE SELECT|QUERY LENGTH LIMIT/i.test(cleaned)) {
    return false;
  }
  if (cleaned.toLowerCase() === sourceText.trim().toLowerCase()) return false;
  return true;
}

function setBoundedPhraseCache(key: string, val: string) {
  if (!val) return;
  if (translationPhraseCache.size >= 600) {
    const oldest = translationPhraseCache.keys().next().value;
    if (oldest) translationPhraseCache.delete(oldest);
  }
  translationPhraseCache.set(key, val);
}

async function fetchGoogleGtxTranslate(
  text: string,
  sourceLang: 'en' | 'ar',
  targetLang: 'en' | 'ar',
  isSingleWord = false
): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `${GOOGLE_GTX_TRANSLATE_BASE}?client=gtx&sl=${sourceLang}&tl=${targetLang}&dt=t&dt=bd&q=${encodeURIComponent(
      text
    )}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    clearTimeout(timer);
    if (!res.ok) return '';

    const data = (await res.json()) as unknown[];
    const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[]) : [];
    const primary = segments
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();

    if (isSingleWord && targetLang === 'ar' && Array.isArray(data?.[1])) {
      const dictTerms: string[] = [];
      if (primary && isValidArabicTranslation(primary, text)) {
        dictTerms.push(primary);
      }
      for (const group of data[1] as unknown[]) {
        if (!Array.isArray(group) || !Array.isArray(group[1])) continue;
        for (const term of group[1] as unknown[]) {
          if (typeof term === 'string') {
            const cleanTerm = term.trim();
            if (
              cleanTerm &&
              /[\u0600-\u06FF]/.test(cleanTerm) &&
              !dictTerms.includes(cleanTerm)
            ) {
              dictTerms.push(cleanTerm);
            }
          }
          if (dictTerms.length >= 2) break;
        }
        if (dictTerms.length >= 2) break;
      }
      if (dictTerms.length > 0) {
        return dictTerms.slice(0, 2).join(' / ').slice(0, 120);
      }
    }

    if (targetLang === 'ar') {
      return isValidArabicTranslation(primary, text) ? primary.slice(0, 220) : '';
    }
    return primary && primary.toLowerCase() !== text.trim().toLowerCase()
      ? primary.slice(0, 220)
      : '';
  } catch {
    return '';
  }
}

async function fetchMyMemoryTranslate(
  text: string,
  sourceLang: 'en' | 'ar',
  targetLang: 'en' | 'ar'
): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const langpair = `${sourceLang}|${targetLang}`;
    const url = `${TRANSLATE_API_BASE}?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(
      langpair
    )}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return '';
    const json = (await res.json()) as {
      responseData?: { translatedText?: string };
    };
    const candidate = (json.responseData?.translatedText || '').replace(/[<>]/g, '').trim();
    if (!candidate || candidate.toLowerCase() === text.trim().toLowerCase()) return '';
    if (targetLang === 'ar' && !isValidArabicTranslation(candidate, text)) return '';
    if (/MYMEMORY WARNING|INVALID QUERY|PLEASE SELECT/i.test(candidate)) return '';
    return candidate.slice(0, 220);
  } catch {
    return '';
  }
}

export async function translateEnToArFree(text: string): Promise<string> {
  const clean = text.trim();
  if (!clean) return '';
  const cleanLower = clean.toLowerCase();

  // 1. Check local lexicon & lemmatized forms
  if (!cleanLower.includes(' ')) {
    const localHit = lookupLocalLexiconEntry(cleanLower);
    if (localHit?.ar) return localHit.ar;
  }

  const cacheKey = `en-ar::${cleanLower}`;
  const cached = translationPhraseCache.get(cacheKey);
  if (cached) return cached;

  const isSingle = !/\s/.test(clean);

  // 2. Google Translate public GTX endpoint (fast, accurate bilingual dictionary + translation)
  let translated = await fetchGoogleGtxTranslate(clean, 'en', 'ar', isSingle);
  if (translated) {
    setBoundedPhraseCache(cacheKey, translated);
    return translated;
  }

  // 3. MyMemory public translation endpoint
  translated = await fetchMyMemoryTranslate(clean, 'en', 'ar');
  if (translated) {
    setBoundedPhraseCache(cacheKey, translated);
    return translated;
  }

  // 4. Retry using lemmatized base form if inflected single word failed
  if (isSingle) {
    const baseForms = getCandidateBaseForms(cleanLower).slice(1);
    for (const lemma of baseForms) {
      translated = await fetchGoogleGtxTranslate(lemma, 'en', 'ar', true);
      if (!translated) {
        translated = await fetchMyMemoryTranslate(lemma, 'en', 'ar');
      }
      if (translated) {
        setBoundedPhraseCache(cacheKey, translated);
        return translated;
      }
    }
  }

  return '';
}

async function fetchFreePublicWordInfo(word: string): Promise<{
  ipa?: string;
  pos?: FreeExtractedWord['partOfSpeech'];
  exampleEn?: string;
  exampleAr?: string;
  arabicMeaning?: string;
}> {
  const clean = word.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!/^[a-z][a-z\s'-]{0,46}[a-z]$/.test(clean) && !/^[a-z]{2,48}$/.test(clean)) {
    return {};
  }

  const cached = dictionaryCache.get(clean);
  if (cached && cached.arabicMeaning) return cached;

  const result: {
    ipa?: string;
    pos?: FreeExtractedWord['partOfSpeech'];
    exampleEn?: string;
    exampleAr?: string;
    arabicMeaning?: string;
  } = {};

  const isSingleWord = /^[a-z]+(?:-[a-z]+)?$/.test(clean);

  const dictLookupPromise = (async () => {
    if (!isSingleWord) return;
    const candidates = getCandidateBaseForms(clean).slice(0, 2);
    for (const lookupToken of candidates) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        const res = await fetch(`${DICTIONARY_API_BASE}${encodeURIComponent(lookupToken)}`, {
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) continue;

        const json = (await res.json()) as Array<{
          phonetic?: string;
          phonetics?: Array<{ text?: string }>;
          meanings?: Array<{
            partOfSpeech?: string;
            definitions?: Array<{ example?: string }>;
          }>;
        }>;
        const first = json?.[0];
        const ipa =
          first?.phonetic ||
          first?.phonetics?.find((p) => typeof p.text === 'string' && p.text.trim())?.text;
        if (ipa) result.ipa = ipa.trim();

        const firstMeaning = first?.meanings?.[0];
        if (firstMeaning?.partOfSpeech) {
          result.pos = mapPos(firstMeaning.partOfSpeech);
        }
        for (const m of first?.meanings ?? []) {
          const ex = m.definitions?.find((d) => typeof d.example === 'string' && d.example.trim())
            ?.example;
          if (ex) {
            result.exampleEn = ex.trim().slice(0, 220);
            break;
          }
        }
        break;
      } catch {
        // ignore offline/timeout cleanly
      }
    }
  })();

  const translationPromise = translateEnToArFree(clean);
  const [, arabicMeaning] = await Promise.all([dictLookupPromise, translationPromise]);

  if (arabicMeaning && /[\u0600-\u06FF]/.test(arabicMeaning)) {
    result.arabicMeaning = arabicMeaning;
  }

  if (result.exampleEn) {
    const exAr = await translateEnToArFree(result.exampleEn);
    if (exAr && /[\u0600-\u06FF]/.test(exAr)) {
      result.exampleAr = exAr;
    }
  }

  // Never poison cache with empty/untranslated failures
  if (result.arabicMeaning) {
    if (dictionaryCache.size >= 500) {
      const oldest = dictionaryCache.keys().next().value;
      if (oldest) dictionaryCache.delete(oldest);
    }
    dictionaryCache.set(clean, result);
  }
  return result;
}

export async function resolveWordArabicInfoFree(word: string): Promise<FreeExtractedWord> {
  const cleanDisplay = word.trim();
  const lower = cleanDisplay.toLowerCase();
  const localHit = lookupLocalLexiconEntry(lower);
  if (localHit) {
    const dialect = buildDualDialectInfo(cleanDisplay, localHit.ipa);
    return {
      word: cleanDisplay,
      arabicMeaning: localHit.ar,
      partOfSpeech: localHit.pos,
      phonetic: dialect.phoneticUs,
      phoneticUs: dialect.phoneticUs,
      phoneticUk: dialect.phoneticUk,
      spellingUk: dialect.spellingUk,
      exampleEn: localHit.exEn,
      exampleAr: localHit.exAr,
      level: localHit.level,
    };
  }

  const publicInfo = await fetchFreePublicWordInfo(lower);
  const baseIpa = publicInfo.ipa || `/${lower}/`;
  const dialect = buildDualDialectInfo(cleanDisplay, baseIpa);
  const exampleEn =
    publicInfo.exampleEn || `Practice using "${cleanDisplay}" in a simple sentence.`;
  const exampleAr =
    publicInfo.exampleAr ||
    (publicInfo.arabicMeaning
      ? `تدرّب على استخدام "${cleanDisplay}" (${publicInfo.arabicMeaning}) في جملة مفيدة.`
      : `تدرّب على استخدام "${cleanDisplay}" في جملة مفيدة.`);

  const resolvedArabic =
    publicInfo.arabicMeaning || (await translateEnToArFree(cleanDisplay)) || '';

  return {
    word: cleanDisplay,
    arabicMeaning: resolvedArabic,
    partOfSpeech: publicInfo.pos || (lower.includes(' ') ? 'phrase' : 'other'),
    phonetic: dialect.phoneticUs,
    phoneticUs: dialect.phoneticUs,
    phoneticUk: dialect.phoneticUk,
    spellingUk: dialect.spellingUk,
    exampleEn,
    exampleAr,
    level: estimateWordStrengthFallback(lower),
  };
}

/**
 * Extracts readable ASCII/English text from a PDF buffer locally without external APIs
 * (supports uncompressed and FlateDecode text streams).
 */
export function extractReadableTextFromPdfBuffer(buffer: Buffer): string {
  const chunks: string[] = [];
  const rawLatin = buffer.toString('latin1');

  // Inspect FlateDecode streams first
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let streamCount = 0;
  while ((match = streamRe.exec(rawLatin)) !== null && streamCount < 60) {
    streamCount += 1;
    const rawStream = Buffer.from(match[1], 'latin1');
    let decodedText = '';
    try {
      decodedText = zlib.inflateSync(rawStream).toString('latin1');
    } catch {
      decodedText = rawStream.toString('latin1');
    }
    const pdfLiteralStrings = decodedText.match(/\(([^()\\]{2,200})\)/g);
    if (pdfLiteralStrings) {
      for (const lit of pdfLiteralStrings) {
        const inner = lit.slice(1, -1).replace(/[^\x20-\x7E]/g, ' ').trim();
        if (/[A-Za-z]{2,}/.test(inner)) {
          chunks.push(inner);
        }
      }
    }
  }

  // Fallback scan for readable English word sequences
  if (chunks.join(' ').trim().length < 20) {
    const asciiRuns = rawLatin.match(/[A-Za-z][A-Za-z0-9\s,.'"-]{4,160}/g) || [];
    for (const run of asciiRuns.slice(0, 300)) {
      if (/[A-Za-z]{3,}/.test(run) && !/obj|endobj|FlateDecode|FontDescriptor|MediaBox/.test(run)) {
        chunks.push(run.trim());
      }
    }
  }

  return chunks.join(' ').replace(/\s+/g, ' ').trim().slice(0, 25000);
}

/**
 * Extracts meaningful English vocabulary words from plain text completely free & without any API key.
 */
export async function extractVocabularyFreeLocal(
  rawText: string
): Promise<{
  sourceSummary: string;
  preservedLayoutText?: string;
  words: FreeExtractedWord[];
}> {
  const cleanText = rawText.trim().slice(0, 25000);
  const commaOrLineParts = cleanText
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const rawTokens = cleanText.match(/\b[A-Za-z][A-Za-z'-]{1,36}\b/g) || [];

  // Treat short inputs (1-12 words) or delimited lists directly so no typed word is dropped
  const isDelimitedList =
    commaOrLineParts.length >= 2 &&
    commaOrLineParts.every((part) => part.split(/\s+/).length <= 4) &&
    commaOrLineParts.length <= 35;
  const isDirectList = isDelimitedList || rawTokens.length <= 12;

  const uniqueLower = new Set<string>();
  const candidateWords: string[] = [];

  if (isDelimitedList) {
    for (const segment of commaOrLineParts) {
      const normalized = segment
        .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const lower = normalized.toLowerCase();
      if (lower.length < 2 || lower.length > 48) continue;
      if (!/[a-z]/i.test(lower) || !/[aeiouy]/i.test(lower)) continue;
      if (uniqueLower.has(lower)) continue;
      uniqueLower.add(lower);
      candidateWords.push(normalized);
      if (candidateWords.length >= 30) break;
    }
  } else {
    for (const token of rawTokens) {
      const normalized = token.replace(/^['-]+|['-]+$/g, '');
      const lower = normalized.toLowerCase();
      if (lower.length < 2 || lower.length > 36) continue;
      if (!isDirectList && STOPWORDS.has(lower)) continue;
      if (!/[aeiouy]/i.test(lower)) continue;
      if (uniqueLower.has(lower)) continue;
      uniqueLower.add(lower);
      candidateWords.push(normalized);
      if (candidateWords.length >= 25) break;
    }
  }

  const enriched = await Promise.all(
    candidateWords.map(async (origWord): Promise<FreeExtractedWord> => {
      const lower = origWord.toLowerCase();
      const displayWord = lower === origWord || /^[a-z]+$/.test(origWord) ? lower : origWord;
      const resolved = await resolveWordArabicInfoFree(displayWord);
      return {
        ...resolved,
        arabicMeaning:
          resolved.arabicMeaning.trim() || 'معنى غير متوفر دون إنترنت (أضفه يدوياً عند الحفظ)',
      };
    })
  );

  const linesPreview = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 12)
    .join('\n')
    .slice(0, 1800);

  return {
    sourceSummary: `تم استخراج ${enriched.length} كلمة مجاناً عبر القاموس المدمج (بدون الحاجة لمفتاح).`,
    preservedLayoutText: linesPreview || undefined,
    words: enriched,
  };
}

export function lookupBuiltInLocalExact(params: {
  text: string;
  direction?: 'auto' | 'en-ar' | 'ar-en';
}): {
  sourceText: string;
  translatedText: string;
  sourceLang: 'ar' | 'en';
  targetLang: 'ar' | 'en';
  matchedEntry: BilingualDictionaryEntry;
  relatedMatches: BilingualDictionaryEntry[];
  suggestedCard: FreeExtractedWord;
  translationMode: 'builtin-dictionary';
} | null {
  const cleanText = params.text.trim().replace(/\s+/g, ' ').slice(0, 800);
  if (!cleanText) return null;

  const hasArabic = /[\u0600-\u06FF]/.test(cleanText);
  const resolvedDirection: 'en-ar' | 'ar-en' =
    params.direction === 'en-ar' || params.direction === 'ar-en'
      ? params.direction
      : hasArabic
        ? 'ar-en'
        : 'en-ar';

  const sourceLang: 'ar' | 'en' = resolvedDirection === 'ar-en' ? 'ar' : 'en';
  const targetLang: 'ar' | 'en' = resolvedDirection === 'ar-en' ? 'en' : 'ar';

  const cleanLower =
    cleanText.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/gi, '') || cleanText.toLowerCase();
  const cleanArNorm = normalizeArabicText(cleanText);

  let exactEntry: BilingualDictionaryEntry | undefined;
  if (sourceLang === 'en') {
    for (const form of getCandidateBaseForms(cleanLower)) {
      exactEntry = BUILTIN_DICTIONARY_ENTRIES.find((e) => e.word.toLowerCase() === form);
      if (exactEntry) break;
    }
  } else {
    exactEntry = BUILTIN_DICTIONARY_ENTRIES.find((e) => {
      const segments = e.arabicMeaning.split(/[\/،,]+/).map((s) => normalizeArabicText(s));
      return segments.includes(cleanArNorm) || normalizeArabicText(e.arabicMeaning) === cleanArNorm;
    });
  }

  if (!exactEntry) return null;

  const relatedMatches = searchBuiltInDictionary({
    query: cleanText,
    excludeExampleOnly: true,
  }).slice(0, 6);

  const translatedText =
    sourceLang === 'en' ? exactEntry.arabicMeaning : exactEntry.word;

  return {
    sourceText: cleanText,
    translatedText,
    sourceLang,
    targetLang,
    matchedEntry: exactEntry,
    relatedMatches,
    suggestedCard: {
      word: exactEntry.word,
      arabicMeaning: exactEntry.arabicMeaning,
      partOfSpeech: exactEntry.partOfSpeech,
      phonetic: exactEntry.phonetic,
      phoneticUs: exactEntry.phoneticUs,
      phoneticUk: exactEntry.phoneticUk,
      spellingUk: exactEntry.spellingUk,
      exampleEn: exactEntry.exampleEn,
      exampleAr: exactEntry.exampleAr,
      level: exactEntry.level,
    },
    translationMode: 'builtin-dictionary',
  };
}

export async function translateBilingualFree(params: {
  text: string;
  direction?: 'auto' | 'en-ar' | 'ar-en';
}): Promise<{
  sourceText: string;
  translatedText: string;
  sourceLang: 'ar' | 'en';
  targetLang: 'ar' | 'en';
  matchedEntry?: BilingualDictionaryEntry;
  relatedMatches: BilingualDictionaryEntry[];
  suggestedCard?: FreeExtractedWord;
  translationMode: 'builtin-dictionary' | 'free-translator';
  isNotFound?: boolean;
}> {
  const cleanText = params.text.trim().replace(/\s+/g, ' ').slice(0, 800);
  const localExact = lookupBuiltInLocalExact({ text: cleanText, direction: params.direction });
  if (localExact) {
    return localExact;
  }

  const hasArabic = /[\u0600-\u06FF]/.test(cleanText);
  const resolvedDirection: 'en-ar' | 'ar-en' =
    params.direction === 'en-ar' || params.direction === 'ar-en'
      ? params.direction
      : hasArabic
        ? 'ar-en'
        : 'en-ar';

  const sourceLang: 'ar' | 'en' = resolvedDirection === 'ar-en' ? 'ar' : 'en';
  const targetLang: 'ar' | 'en' = resolvedDirection === 'ar-en' ? 'en' : 'ar';

  const cleanLower =
    cleanText.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/gi, '') || cleanText.toLowerCase();

  const relatedMatches = searchBuiltInDictionary({
    query: cleanText,
    excludeExampleOnly: true,
  }).slice(0, 6);

  // 2. Cached or live key-less translation via Google GTX + MyMemory
  const cacheKey = `${resolvedDirection}::${cleanLower}`;
  let translatedText = translationPhraseCache.get(cacheKey) || '';

  if (!translatedText) {
    if (sourceLang === 'en') {
      translatedText = await translateEnToArFree(cleanText);
    } else {
      translatedText =
        (await fetchGoogleGtxTranslate(cleanText, 'ar', 'en', false)) ||
        (await fetchMyMemoryTranslate(cleanText, 'ar', 'en'));
      if (translatedText) {
        setBoundedPhraseCache(cacheKey, translatedText);
      }
    }
  }

  // 3. Word-by-word offline dictionary stitch for multi-word English text
  if (!translatedText && sourceLang === 'en') {
    const tokens = cleanText.split(/\s+/).filter(Boolean);
    if (tokens.length > 1) {
      let matchedTokens = 0;
      const mapped = tokens.map((tok) => {
        const stripped = tok.replace(/[^a-zA-Z'-]/g, '').toLowerCase();
        const hit = lookupLocalLexiconEntry(stripped);
        if (hit) {
          matchedTokens += 1;
          return hit.ar.split(/[\/،,]+/)[0].trim();
        }
        return tok;
      });
      const candidate = mapped.join(' ').trim();
      if (matchedTokens > 0 && candidate.toLowerCase() !== cleanLower) {
        translatedText = candidate;
      }
    }
  }

  const isNotFound = !translatedText;
  if (isNotFound) {
    translatedText =
      'الكلمة غير مدرجة حالياً في القاموس المحلي بدون إنترنت — يمكنك إضافتها يدوياً إلى بطاقاتك أدناه.';
  }

  let suggestedCard: FreeExtractedWord | undefined;
  if (!isNotFound) {
    const englishWordCandidate = (
      sourceLang === 'en' ? cleanText : translatedText
    ).replace(/[.!?,،؛]+$/g, '').trim();
    const cleanEnSingle = englishWordCandidate.toLowerCase();

    if (/^[a-z][a-z\s'-]{1,46}$/.test(cleanEnSingle)) {
      const resolved = await resolveWordArabicInfoFree(englishWordCandidate.trim());
      const arSide = sourceLang === 'ar' ? cleanText : resolved.arabicMeaning || translatedText;
      if (arSide.trim()) {
        suggestedCard = {
          ...resolved,
          arabicMeaning: arSide,
          exampleEn:
            resolved.exampleEn ||
            `Use "${englishWordCandidate.trim()}" in an everyday English sentence.`,
          exampleAr:
            resolved.exampleAr ||
            (sourceLang === 'ar'
              ? `جملة توضح استخدام (${cleanText}).`
              : `مثال يوضح معنى (${arSide}).`),
        };
      }
    }
  }

  return {
    sourceText: cleanText,
    translatedText,
    sourceLang,
    targetLang,
    relatedMatches,
    suggestedCard,
    translationMode: 'free-translator',
    ...(isNotFound ? { isNotFound: true } : {}),
  };
}

