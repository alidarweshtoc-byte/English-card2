import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DICTIONARY_SPECIALTIES,
  type DictionarySpecialty,
  type SavedDictionaryFileRecord,
  type WordUsageContext,
} from '../src/types/vocab.ts';
import { buildDualDialectInfo, type BilingualDictionaryEntry } from './freeLexicon.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const DICTIONARIES_DIR = path.resolve(DATA_DIR, 'dictionaries');
const MANIFEST_FILE = path.resolve(DICTIONARIES_DIR, '.manifest.json');

if (!DICTIONARIES_DIR.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Unsafe dictionaries directory configuration.');
}
if (!MANIFEST_FILE.startsWith(DICTIONARIES_DIR + path.sep)) {
  throw new Error('Unsafe dictionary manifest file configuration.');
}

export interface SpecialtyDictionaryEntry extends BilingualDictionaryEntry {
  specialty: DictionarySpecialty;
  usageContext?: WordUsageContext;
}

const VALID_SPECIALTIES = new Set<DictionarySpecialty>(
  DICTIONARY_SPECIALTIES.map((s) => s.id)
);

export function normalizeSpecialty(raw: unknown): DictionarySpecialty {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return VALID_SPECIALTIES.has(clean as DictionarySpecialty)
    ? (clean as DictionarySpecialty)
    : 'general';
}

export function getSpecialtyMeta(specialty: DictionarySpecialty) {
  return (
    DICTIONARY_SPECIALTIES.find((s) => s.id === specialty) || DICTIONARY_SPECIALTIES[0]
  );
}

function makeEntry(
  specialty: DictionarySpecialty,
  raw: {
    word: string;
    arabicMeaning: string;
    partOfSpeech: BilingualDictionaryEntry['partOfSpeech'];
    phonetic: string;
    exampleEn: string;
    exampleAr: string;
    level: BilingualDictionaryEntry['level'];
    usageContext?: WordUsageContext;
  }
): SpecialtyDictionaryEntry {
  const dialect = buildDualDialectInfo(raw.word, raw.phonetic);
  const meta = getSpecialtyMeta(specialty);
  return {
    word: raw.word,
    arabicMeaning: raw.arabicMeaning,
    partOfSpeech: raw.partOfSpeech,
    phonetic: dialect.phoneticUs,
    phoneticUs: dialect.phoneticUs,
    phoneticUk: dialect.phoneticUk,
    ...(dialect.spellingUk ? { spellingUk: dialect.spellingUk } : {}),
    exampleEn: raw.exampleEn,
    exampleAr: raw.exampleAr,
    level: raw.level,
    category: meta.label,
    specialty,
    ...(raw.usageContext ? { usageContext: raw.usageContext } : {}),
  };
}

export const CURATED_SPECIALTY_ENTRIES: Record<
  Exclude<DictionarySpecialty, 'general'>,
  SpecialtyDictionaryEntry[]
> = {
  business: [
    makeEntry('business', {
      word: 'stakeholder',
      arabicMeaning: 'صاحب مصلحة / شريك معني',
      partOfSpeech: 'noun',
      phonetic: '/ˈsteɪkˌhoʊl.dər/',
      exampleEn: 'We need approval from every key stakeholder before launching the campaign.',
      exampleAr: 'نحتاج إلى موافقة كل صاحب مصلحة رئيسي قبل إطلاق الحملة.',
      level: 'intermediate',
      usageContext: {
        synonym: 'partner / investor',
        collocation: 'key stakeholder',
        collocationAr: 'صاحب مصلحة رئيسي',
        dailySituationAr: 'يُستخدم في اجتماعات المشاريع عند مناقشة القرارات التي تؤثر على العملاء أو المديرين أو المستثمرين.',
      },
    }),
    makeEntry('business', {
      word: 'deliverable',
      arabicMeaning: 'مخرَج / تسليم متفق عليه',
      partOfSpeech: 'noun',
      phonetic: '/dɪˈlɪv.ər.ə.bəl/',
      exampleEn: 'The final design report is our main deliverable for Friday.',
      exampleAr: 'تقرير التصميم النهائي هو التسليم الرئيسي المطلوب منا ليوم الجمعة.',
      level: 'intermediate',
      usageContext: {
        synonym: 'milestone output',
        collocation: 'project deliverables',
        collocationAr: 'مخرجات المشروع',
        dailySituationAr: 'شائع في عقود الشركات وخطط العمل لتحديد النتائج الملموسة المطلوب تسليمها.',
      },
    }),
    makeEntry('business', {
      word: 'benchmark',
      arabicMeaning: 'معيار قياس / مرجع أداء',
      partOfSpeech: 'noun',
      phonetic: '/ˈbentʃ.mɑːrk/',
      exampleEn: 'Last quarter’s sales figures serve as our benchmark for growth.',
      exampleAr: 'تُعد أرقام مبيعات الربع الماضي معيارنا لقياس النمو.',
      level: 'advanced',
      usageContext: {
        synonym: 'standard / yardstick',
        collocation: 'industry benchmark',
        collocationAr: 'معيار الصناعة',
        dailySituationAr: 'يُستخدم عند مقارنة أداء فريقك أو منتجك بأفضل الشركات المنافسة.',
      },
    }),
    makeEntry('business', {
      word: 'streamline',
      arabicMeaning: 'يبسّط ويسرّع الإجراءات',
      partOfSpeech: 'verb',
      phonetic: '/ˈstriːm.laɪn/',
      exampleEn: 'Automation helped us streamline the client onboarding workflow.',
      exampleAr: 'ساعدت الأتمتة في تبسيط وتسريع إجراءات ضم العملاء الجدد.',
      level: 'advanced',
      usageContext: {
        synonym: 'simplify / optimize',
        collocation: 'streamline operations',
        collocationAr: 'تبسيط العمليات التشغيلية',
        dailySituationAr: 'مناسب لعروض الإدارة عند اقتراح تقليل الخطوات الروتينية ورفع الكفاءة.',
      },
    }),
    makeEntry('business', {
      word: 'negotiate',
      arabicMeaning: 'يتفاوض',
      partOfSpeech: 'verb',
      phonetic: '/nəˈɡoʊ.ʃi.eɪt/',
      exampleEn: 'Our procurement team will negotiate better payment terms with suppliers.',
      exampleAr: 'سيتفاوض فريق المشتريات لدينا على شروط دفع أفضل مع الموردين.',
      level: 'intermediate',
      usageContext: {
        synonym: 'bargain / discuss terms',
        collocation: 'negotiate a contract',
        collocationAr: 'التفاوض على عقد',
        dailySituationAr: 'يُقال أثناء مناقشة الأسعار والرواتب أو شروط الشراكة التجارية.',
      },
    }),
    makeEntry('business', {
      word: 'quarter',
      arabicMeaning: 'ربع سنوي (3 أشهر مالية)',
      partOfSpeech: 'noun',
      phonetic: '/ˈkwɔːr.tər/',
      exampleEn: 'Revenue increased by twelve percent in the third quarter.',
      exampleAr: 'ارتفعت الإيرادات بنسبة اثني عشر بالمئة في الربع الثالث.',
      level: 'beginner',
      usageContext: {
        synonym: 'three-month period',
        collocation: 'third quarter (Q3)',
        collocationAr: 'الربع السنوي الثالث',
        dailySituationAr: 'تُستخدم بكثرة في تقارير الأرباح ومراجعات الأداء الدورية.',
      },
    }),
  ],
  medical: [
    makeEntry('medical', {
      word: 'diagnosis',
      arabicMeaning: 'تشخيص طبي',
      partOfSpeech: 'noun',
      phonetic: '/ˌdaɪ.əɡˈnoʊ.sɪs/',
      exampleEn: 'Early diagnosis significantly improves the patient’s recovery rate.',
      exampleAr: 'يحسّن التشخيص المبكر معدل تعافي المريض بشكل ملحوظ.',
      level: 'intermediate',
      usageContext: {
        synonym: 'medical assessment',
        collocation: 'confirm a diagnosis',
        collocationAr: 'تأكيد التشخيص',
        dailySituationAr: 'يُستخدم في العيادات والمستشفيات بعد ظهور نتائج الفحوصات المخبرية.',
      },
    }),
    makeEntry('medical', {
      word: 'symptom',
      arabicMeaning: 'عَرَض مرضي',
      partOfSpeech: 'noun',
      phonetic: '/ˈsɪmp.təm/',
      exampleEn: 'Please tell the physician if any new symptom appears after taking the medication.',
      exampleAr: 'يرجى إبلاغ الطبيب إذا ظهر أي عَرَض جديد بعد تناول الدواء.',
      level: 'beginner',
      usageContext: {
        synonym: 'sign / indication',
        collocation: 'relieve symptoms',
        collocationAr: 'تخفيف الأعراض',
        dailySituationAr: 'تُستخدم عند سؤال المريض عمّا يشعر به مثل الحمى أو الصداع أو السعال.',
      },
    }),
    makeEntry('medical', {
      word: 'prescription',
      arabicMeaning: 'وصفة طبية',
      partOfSpeech: 'noun',
      phonetic: '/prɪˈskrɪp.ʃən/',
      exampleEn: 'The pharmacist verified the dosage written on the doctor’s prescription.',
      exampleAr: 'تحقّق الصيدلي من الجرعة المكتوبة في الوصفة الطبية للطبيب.',
      level: 'beginner',
      usageContext: {
        synonym: 'medical order',
        collocation: 'write a prescription',
        collocationAr: 'كتابة وصفة طبية',
        dailySituationAr: 'مهمة عند استلام الدواء من الصيدلية أو متابعة خطة العلاج.',
      },
    }),
    makeEntry('medical', {
      word: 'hypertension',
      arabicMeaning: 'ارتفاع ضغط الدم',
      partOfSpeech: 'noun',
      phonetic: '/ˌhaɪ.pərˈten.ʃən/',
      exampleEn: 'Routine blood pressure checks help monitor patients with chronic hypertension.',
      exampleAr: 'تساعد فحوصات الضغط الدورية في متابعة المرضى المصابين بارتفاع ضغط الدم المزمن.',
      level: 'advanced',
      usageContext: {
        synonym: 'high blood pressure',
        collocation: 'manage hypertension',
        collocationAr: 'السيطرة على ارتفاع ضغط الدم',
        dailySituationAr: 'يُستخدم في السجلات السريرية والملفات الصحية للرعاية الأولية.',
      },
    }),
    makeEntry('medical', {
      word: 'dosage',
      arabicMeaning: 'جرعة دوائية',
      partOfSpeech: 'noun',
      phonetic: '/ˈdoʊ.sɪdʒ/',
      exampleEn: 'Do not exceed the recommended daily dosage without medical advice.',
      exampleAr: 'لا تتجاوز الجرعة اليومية الموصى بها دون استشارة طبية.',
      level: 'intermediate',
      usageContext: {
        synonym: 'dose amount',
        collocation: 'recommended dosage',
        collocationAr: 'الجرعة الموصى بها',
        dailySituationAr: 'تُستخدم عند شرح تعليمات الدواء ومواعيد تناول الأقراص للمريض.',
      },
    }),
    makeEntry('medical', {
      word: 'prognosis',
      arabicMeaning: 'التوقع الطبي لتطور الحالة',
      partOfSpeech: 'noun',
      phonetic: '/prɑːɡˈnoʊ.sɪs/',
      exampleEn: 'Following surgery, the specialist shared a positive long-term prognosis.',
      exampleAr: 'بعد الجراحة، قدّم الأخصائي توقعاً طبياً إيجابياً على المدى الطويل.',
      level: 'advanced',
      usageContext: {
        synonym: 'expected outcome',
        collocation: 'favorable prognosis',
        collocationAr: 'توقع شفائي مبشّر',
        dailySituationAr: 'يُستخدم أثناء شرح الطبيب لمسار التعافي المتوقع لأسرة المريض.',
      },
    }),
  ],
  tech: [
    makeEntry('tech', {
      word: 'deploy',
      arabicMeaning: 'ينشر التطبيق على الخادم',
      partOfSpeech: 'verb',
      phonetic: '/dɪˈplɔɪ/',
      exampleEn: 'We will deploy the updated API service after all automated tests pass.',
      exampleAr: 'سننشر خدمة واجهة البرمجة المحدّثة بعد نجاح جميع الاختبارات الآلية.',
      level: 'intermediate',
      usageContext: {
        synonym: 'release / ship',
        collocation: 'deploy to production',
        collocationAr: 'النشر إلى بيئة الإنتاج',
        dailySituationAr: 'مصطلح يومي لدى المطورين عند رفع نسخة جديدة من الموقع أو التطبيق.',
      },
    }),
    makeEntry('tech', {
      word: 'latency',
      arabicMeaning: 'زمن الاستجابة / التأخير الشبكي',
      partOfSpeech: 'noun',
      phonetic: '/ˈleɪ.tən.si/',
      exampleEn: 'Caching frequent queries reduced server latency by forty percent.',
      exampleAr: 'أدى التخزين المؤقت للاستعلامات المتكررة إلى خفض زمن استجابة الخادم بنسبة أربعين بالمئة.',
      level: 'advanced',
      usageContext: {
        synonym: 'response delay',
        collocation: 'low latency',
        collocationAr: 'استجابة فائقة السرعة',
        dailySituationAr: 'يُستخدم في قياس أداء الخوادم وقواعد البيانات وتجربة المستخدم.',
      },
    }),
    makeEntry('tech', {
      word: 'authentication',
      arabicMeaning: 'المصادقة والتحقق من الهوية',
      partOfSpeech: 'noun',
      phonetic: '/ɔːˌθen.tɪˈkeɪ.ʃən/',
      exampleEn: 'Two-factor authentication protects user accounts from unauthorized access.',
      exampleAr: 'تحمي المصادقة الثنائية حسابات المستخدمين من الدخول غير المصرح به.',
      level: 'intermediate',
      usageContext: {
        synonym: 'identity verification',
        collocation: 'two-factor authentication',
        collocationAr: 'المصادقة الثنائية',
        dailySituationAr: 'أساسي في أنظمة تسجيل الدخول وحماية بيانات التطبيقات.',
      },
    }),
    makeEntry('tech', {
      word: 'scalable',
      arabicMeaning: 'قابل للتوسع مع زيادة الحمل',
      partOfSpeech: 'adjective',
      phonetic: '/ˈskeɪ.lə.bəl/',
      exampleEn: 'The cloud database uses a scalable architecture to handle traffic spikes.',
      exampleAr: 'تستخدم قاعدة البيانات السحابية بنية قابلة للتوسع لاستيعاب ذروات الضغط.',
      level: 'advanced',
      usageContext: {
        synonym: 'expandable',
        collocation: 'scalable architecture',
        collocationAr: 'بنية قابلة للتوسع',
        dailySituationAr: 'يُقال عند تصميم الأنظمة لاستيعاب آلاف أو ملايين المستخدمين دون بطء.',
      },
    }),
    makeEntry('tech', {
      word: 'debug',
      arabicMeaning: 'يتتبع ويُصلح الأخطاء البرمجية',
      partOfSpeech: 'verb',
      phonetic: '/ˌdiːˈbʌɡ/',
      exampleEn: 'She spent the morning helping a teammate debug a memory leak.',
      exampleAr: 'أمضت الصباح في مساعدة زميلها على تتبع وإصلاح تسرب في الذاكرة.',
      level: 'beginner',
      usageContext: {
        synonym: 'troubleshoot / fix',
        collocation: 'debug an issue',
        collocationAr: 'تشخيص وإصلاح خلل برمجي',
        dailySituationAr: 'فعل يومي يستخدمه المبرمجون عند فحص سجل الأخطاء وإصلاح الكود.',
      },
    }),
    makeEntry('tech', {
      word: 'repository',
      arabicMeaning: 'مستودع الكود البرمجي',
      partOfSpeech: 'noun',
      phonetic: '/rɪˈpɑːz.ə.tɔːr.i/',
      exampleEn: 'Clone the Git repository before creating a new feature branch.',
      exampleAr: 'انسخ مستودع Git قبل إنشاء فرع ميزة جديد.',
      level: 'intermediate',
      usageContext: {
        synonym: 'codebase / repo',
        collocation: 'remote repository',
        collocationAr: 'مستودع برمجي بعيد',
        dailySituationAr: 'يُستخدم في العمل الجماعي على مشاريع البرمجة وحفظ الإصدارات.',
      },
    }),
  ],
  engineering: [
    makeEntry('engineering', {
      word: 'specification',
      arabicMeaning: 'مواصفة فنية / معيار هندسي',
      partOfSpeech: 'noun',
      phonetic: '/ˌspes.ə.fɪˈkeɪ.ʃən/',
      exampleEn: 'Every structural beam must meet the exact safety specification.',
      exampleAr: 'يجب أن تستوفي كل عارضة إنشائية المواصفة الفنية الدقيقة للسلامة.',
      level: 'intermediate',
      usageContext: {
        synonym: 'technical requirement',
        collocation: 'technical specifications',
        collocationAr: 'المواصفات الفنية',
        dailySituationAr: 'يُستخدم في مراجعة المخططات الهندسية وفحص جودة المواد.',
      },
    }),
    makeEntry('engineering', {
      word: 'prototype',
      arabicMeaning: 'نموذج أولي للاختبار',
      partOfSpeech: 'noun',
      phonetic: '/ˈproʊ.tə.taɪp/',
      exampleEn: 'The mechanical team tested a working prototype inside the lab.',
      exampleAr: 'اختبر فريق الميكانيكا نموذجاً أولياً عاملاً داخل المختبر.',
      level: 'intermediate',
      usageContext: {
        synonym: 'initial model',
        collocation: 'build a prototype',
        collocationAr: 'بناء نموذج أولي',
        dailySituationAr: 'تُستخدم قبل الإنتاج التجاري للتأكد من عمل التصميم بكفاءة.',
      },
    }),
    makeEntry('engineering', {
      word: 'tolerance',
      arabicMeaning: 'حد التفاوت المسموح به',
      partOfSpeech: 'noun',
      phonetic: '/ˈtɑːl.ər.əns/',
      exampleEn: 'Precision machining requires a tight tolerance of less than one millimeter.',
      exampleAr: 'يتطلب التشغيل الدقيق حد تفاوت ضيقاً يقل عن مليمتر واحد.',
      level: 'advanced',
      usageContext: {
        synonym: 'permissible margin',
        collocation: 'tight tolerance',
        collocationAr: 'تفاوت دقيق للغاية',
        dailySituationAr: 'مصطلح أساسي في المصانع وضبط جودة القياسات الميكانيكية.',
      },
    }),
    makeEntry('engineering', {
      word: 'calibration',
      arabicMeaning: 'معايرة الأجهزة والقياسات',
      partOfSpeech: 'noun',
      phonetic: '/ˌkæl.əˈbreɪ.ʃən/',
      exampleEn: 'Schedule sensor calibration every six months to ensure accurate readings.',
      exampleAr: 'جدوِل معايرة الحساسات كل ستة أشهر لضمان قراءات دقيقة.',
      level: 'advanced',
      usageContext: {
        synonym: 'instrument tuning',
        collocation: 'equipment calibration',
        collocationAr: 'معايرة المعدات',
        dailySituationAr: 'يُستخدم في المختبرات وخطوط الإنتاج للتأكد من دقة العدادات.',
      },
    }),
    makeEntry('engineering', {
      word: 'maintenance',
      arabicMeaning: 'صيانة وقائية أو دورية',
      partOfSpeech: 'noun',
      phonetic: '/ˈmeɪn.tən.əns/',
      exampleEn: 'Preventive maintenance reduces unexpected turbine downtime.',
      exampleAr: 'تقلل الصيانة الوقائية من التوقف المفاجئ للتوربينات.',
      level: 'beginner',
      usageContext: {
        synonym: 'upkeep / servicing',
        collocation: 'preventive maintenance',
        collocationAr: 'صيانة وقائية',
        dailySituationAr: 'تُستخدم في جداول فحص الآلات والمباني قبل حدوث الأعطال.',
      },
    }),
  ],
  law: [
    makeEntry('law', {
      word: 'clause',
      arabicMeaning: 'بند أو فقرة في عقد',
      partOfSpeech: 'noun',
      phonetic: '/klɔːz/',
      exampleEn: 'Review the confidentiality clause carefully before signing the agreement.',
      exampleAr: 'راجع بند السرية بعناية قبل توقيع الاتفاقية.',
      level: 'intermediate',
      usageContext: {
        synonym: 'provision / article',
        collocation: 'confidentiality clause',
        collocationAr: 'بند السرية',
        dailySituationAr: 'يُستخدم عند صياغة أو تدقيق العقود التجارية واتفاقيات العمل.',
      },
    }),
    makeEntry('law', {
      word: 'compliance',
      arabicMeaning: 'الامتثال للأنظمة والقوانين',
      partOfSpeech: 'noun',
      phonetic: '/kəmˈplaɪ.əns/',
      exampleEn: 'Strict regulatory compliance protects the organization from legal penalties.',
      exampleAr: 'يحمي الامتثال التنظيمي الصارم المؤسسة من الغرامات القانونية.',
      level: 'advanced',
      usageContext: {
        synonym: 'adherence / conformity',
        collocation: 'regulatory compliance',
        collocationAr: 'الامتثال التنظيمي',
        dailySituationAr: 'شائع في الإدارات القانونية والبنوك للتأكد من تطبيق اللوائح.',
      },
    }),
    makeEntry('law', {
      word: 'liability',
      arabicMeaning: 'المسؤولية القانونية',
      partOfSpeech: 'noun',
      phonetic: '/ˌlaɪ.əˈbɪl.ə.ti/',
      exampleEn: 'The contract limits the vendor’s liability in case of force majeure.',
      exampleAr: 'يُقيّد العقد المسؤولية القانونية للمورد في حالات القوة القاهرة.',
      level: 'advanced',
      usageContext: {
        synonym: 'legal responsibility',
        collocation: 'limited liability',
        collocationAr: 'مسؤولية محدودة',
        dailySituationAr: 'يُستخدم في تحديد التبعات القانونية والمالية عند الإخلال بالعقد.',
      },
    }),
    makeEntry('law', {
      word: 'arbitration',
      arabicMeaning: 'التحكيم القانوني لحل النزاع',
      partOfSpeech: 'noun',
      phonetic: '/ˌɑːr.bəˈtreɪ.ʃən/',
      exampleEn: 'Both parties agreed to settle any commercial dispute through arbitration.',
      exampleAr: 'اتفق الطرفان على تسوية أي نزاع تجاري عن طريق التحكيم.',
      level: 'advanced',
      usageContext: {
        synonym: 'mediation / settlement',
        collocation: 'binding arbitration',
        collocationAr: 'تحكيم مُلزِم',
        dailySituationAr: 'بديل رسمي للمحاكم لحل الخلافات التجارية بسرعة وسرية.',
      },
    }),
    makeEntry('law', {
      word: 'jurisdiction',
      arabicMeaning: 'الاختصاص القضائي',
      partOfSpeech: 'noun',
      phonetic: '/ˌdʒʊr.ɪsˈdɪk.ʃən/',
      exampleEn: 'This agreement falls under the jurisdiction of the local commercial court.',
      exampleAr: 'تخضع هذه الاتفاقية للاختصاص القضائي للمحكمة التجارية المحلية.',
      level: 'advanced',
      usageContext: {
        synonym: 'legal authority',
        collocation: 'under the jurisdiction of',
        collocationAr: 'تحت الاختصاص القضائي لـ',
        dailySituationAr: 'يُذكر في نهاية العقود الدولية لتحديد المحكمة المختصة بالنزاع.',
      },
    }),
  ],
  finance: [
    makeEntry('finance', {
      word: 'revenue',
      arabicMeaning: 'الإيرادات / الدخل الإجمالي',
      partOfSpeech: 'noun',
      phonetic: '/ˈrev.ə.nuː/',
      exampleEn: 'Subscription renewals generated steady monthly revenue for the firm.',
      exampleAr: 'حققت تجديدات الاشتراكات إيرادات شهرية مستقرة للشركة.',
      level: 'intermediate',
      usageContext: {
        synonym: 'gross income',
        collocation: 'annual revenue',
        collocationAr: 'الإيرادات السنوية',
        dailySituationAr: 'يُستخدم في القوائم المالية لقياس إجمالي المبيعات قبل خصم المصاريف.',
      },
    }),
    makeEntry('finance', {
      word: 'audit',
      arabicMeaning: 'تدقيق ومراجعة مالية',
      partOfSpeech: 'noun',
      phonetic: '/ˈɔː.dɪt/',
      exampleEn: 'An independent financial audit verified all quarterly balance sheets.',
      exampleAr: 'تحقّق تدقيق مالي مستقل من جميع الميزانيات العمومية الفصلية.',
      level: 'intermediate',
      usageContext: {
        synonym: 'financial inspection',
        collocation: 'internal audit',
        collocationAr: 'تدقيق داخلي',
        dailySituationAr: 'إجراء سنوي أو دوري لمراجعة دقة السجلات والحسابات المحاسبية.',
      },
    }),
    makeEntry('finance', {
      word: 'liquidity',
      arabicMeaning: 'السيولة النقدية',
      partOfSpeech: 'noun',
      phonetic: '/lɪˈkwɪd.ə.ti/',
      exampleEn: 'Maintaining healthy liquidity ensures the company can pay short-term obligations.',
      exampleAr: 'يضمن الحفاظ على سيولة نقدية جيدة قدرة الشركة على سداد التزاماتها قصيرة الأجل.',
      level: 'advanced',
      usageContext: {
        synonym: 'cash availability',
        collocation: 'cash liquidity',
        collocationAr: 'السيولة النقدية',
        dailySituationAr: 'مؤشر أساسي في البنوك والشركات لقياس توفر النقد السريع.',
      },
    }),
    makeEntry('finance', {
      word: 'forecast',
      arabicMeaning: 'توقع مالي مستقبلي',
      partOfSpeech: 'noun',
      phonetic: '/ˈfɔːr.kæst/',
      exampleEn: 'Our updated cash-flow forecast reflects lower operating expenses.',
      exampleAr: 'يعكس توقع التدفق النقدي المحدّث انخفاض المصروفات التشغيلية.',
      level: 'intermediate',
      usageContext: {
        synonym: 'financial projection',
        collocation: 'budget forecast',
        collocationAr: 'توقعات الميزانية',
        dailySituationAr: 'يُعد قبل بداية العام المالي لتقدير الأرباح والمصاريف المتوقعة.',
      },
    }),
    makeEntry('finance', {
      word: 'equity',
      arabicMeaning: 'حقوق الملكية / الأسهم',
      partOfSpeech: 'noun',
      phonetic: '/ˈek.wə.ti/',
      exampleEn: 'Founders retained sixty percent equity after the seed investment round.',
      exampleAr: 'احتفظ المؤسسون بستين بالمئة من حقوق الملكية بعد جولة التمويل التأسيسية.',
      level: 'advanced',
      usageContext: {
        synonym: 'ownership stake',
        collocation: 'shareholder equity',
        collocationAr: 'حقوق المساهمين',
        dailySituationAr: 'يُستخدم في الاستثمار والشركات الناشئة لتحديد حصص الملكية.',
      },
    }),
  ],
  education: [
    makeEntry('education', {
      word: 'curriculum',
      arabicMeaning: 'منهج دراسي',
      partOfSpeech: 'noun',
      phonetic: '/kəˈrɪk.jə.ləm/',
      exampleEn: 'The updated curriculum integrates practical problem-solving workshops.',
      exampleAr: 'يدمج المنهج الدراسي المحدّث ورش عمل تطبيقية لحل المشكلات.',
      level: 'intermediate',
      usageContext: {
        synonym: 'syllabus / study plan',
        collocation: 'core curriculum',
        collocationAr: 'المنهج الأساسي',
        dailySituationAr: 'يُستخدم في المدارس والجامعات لوصف خطة المواد والمحتوى التعليمي.',
      },
    }),
    makeEntry('education', {
      word: 'assessment',
      arabicMeaning: 'تقييم تعليمي / اختبار',
      partOfSpeech: 'noun',
      phonetic: '/əˈses.mənt/',
      exampleEn: 'Continuous formative assessment helps teachers support struggling students early.',
      exampleAr: 'يساعد التقييم التكويني المستمر المعلمين على دعم الطلاب المتعثرين مبكراً.',
      level: 'intermediate',
      usageContext: {
        synonym: 'evaluation / testing',
        collocation: 'formative assessment',
        collocationAr: 'تقييم تكويني مستمر',
        dailySituationAr: 'مصطلح شائع لقياس مدى استيعاب الطالب للمهارات الدراسية.',
      },
    }),
    makeEntry('education', {
      word: 'hypothesis',
      arabicMeaning: 'فرضية بحثية',
      partOfSpeech: 'noun',
      phonetic: '/haɪˈpɑːθ.ə.sɪs/',
      exampleEn: 'The researchers designed an experiment to test their initial hypothesis.',
      exampleAr: 'صمّم الباحثون تجربة لاختبار فرضيتهم الأولية.',
      level: 'advanced',
      usageContext: {
        synonym: 'proposed theory',
        collocation: 'test a hypothesis',
        collocationAr: 'اختبار فرضية',
        dailySituationAr: 'أساسي في كتابة الأبحاث الجامعية والمشاريع العلمية.',
      },
    }),
    makeEntry('education', {
      word: 'pedagogy',
      arabicMeaning: 'أصول التدريس وطرق التعليم',
      partOfSpeech: 'noun',
      phonetic: '/ˈped.ə.ɡɑː.dʒi/',
      exampleEn: 'Interactive pedagogy encourages learners to ask questions rather than memorize passively.',
      exampleAr: 'تشجع طرق التدريس التفاعلية المتعلمين على طرح الأسئلة بدلاً من الحفظ السلبي.',
      level: 'advanced',
      usageContext: {
        synonym: 'teaching methodology',
        collocation: 'modern pedagogy',
        collocationAr: 'طرائق التدريس الحديثة',
        dailySituationAr: 'يُستخدم في الدورات التربوية وتطوير أساليب الشرح في الصف.',
      },
    }),
    makeEntry('education', {
      word: 'scholarship',
      arabicMeaning: 'منحة دراسية',
      partOfSpeech: 'noun',
      phonetic: '/ˈskɑː.lər.ʃɪp/',
      exampleEn: 'She received a merit scholarship to pursue her master’s degree abroad.',
      exampleAr: 'حصلت على منحة تفوق دراسية لمتابعة درجة الماجستير في الخارج.',
      level: 'beginner',
      usageContext: {
        synonym: 'academic grant',
        collocation: 'full scholarship',
        collocationAr: 'منحة دراسية كاملة',
        dailySituationAr: 'مهمة عند التقديم للجامعات وبرامج التمويل الطلابي.',
      },
    }),
  ],
  petroleum: [
    makeEntry('petroleum', {
      word: 'reservoir',
      arabicMeaning: 'مكمن نفطي / خزان جوفي',
      partOfSpeech: 'noun',
      phonetic: '/ˈrez.ər.vwɑːr/',
      exampleEn: 'Reservoir engineers monitored pressure levels across the producing field.',
      exampleAr: 'راقب مهندسو المكامن مستويات الضغط عبر الحقل المنتج.',
      level: 'advanced',
      usageContext: {
        synonym: 'oil deposit / underground trap',
        collocation: 'reservoir pressure',
        collocationAr: 'ضغط المكمن',
        dailySituationAr: 'يُستخدم في تقارير الإنتاج وهندسة المكامن وحساب الاحتياطيات النفطية.',
      },
    }),
    makeEntry('petroleum', {
      word: 'refinery',
      arabicMeaning: 'مصفاة نفط',
      partOfSpeech: 'noun',
      phonetic: '/rɪˈfaɪ.nər.i/',
      exampleEn: 'The coastal refinery processes crude oil into aviation fuel and diesel.',
      exampleAr: 'تعالج المصفاة الساحلية النفط الخام وتحوله إلى وقود طائرات وديزل.',
      level: 'intermediate',
      usageContext: {
        synonym: 'processing plant',
        collocation: 'oil refinery',
        collocationAr: 'مصفاة تكرير النفط',
        dailySituationAr: 'شائع في قطاع التكرير والبتروكيماويات وسلاسل التوريد.',
      },
    }),
    makeEntry('petroleum', {
      word: 'pipeline',
      arabicMeaning: 'خط أنابيب نقل النفط والغاز',
      partOfSpeech: 'noun',
      phonetic: '/ˈpaɪp.laɪn/',
      exampleEn: 'Inspection teams tested every weld along the export pipeline.',
      exampleAr: 'اختبرت فرق الفحص كل لحام على طول خط أنابيب التصدير.',
      level: 'intermediate',
      usageContext: {
        synonym: 'transport conduit',
        collocation: 'pipeline integrity',
        collocationAr: 'سلامة خط الأنابيب',
        dailySituationAr: 'مهم في مشاريع النقل والصيانة الوقائية وسلامة الحقول.',
      },
    }),
    makeEntry('petroleum', {
      word: 'wellhead',
      arabicMeaning: 'رأس البئر النفطي',
      partOfSpeech: 'noun',
      phonetic: '/ˈwel.hed/',
      exampleEn: 'Operators verified the safety valve mounted on the wellhead.',
      exampleAr: 'تحقق المشغلون من صمام الأمان المثبت على رأس البئر.',
      level: 'advanced',
      usageContext: {
        synonym: 'surface control assembly',
        collocation: 'wellhead pressure',
        collocationAr: 'ضغط رأس البئر',
        dailySituationAr: 'يُستخدم في مواقع الحفر ومنصات الإنتاج اليومية.',
      },
    }),
  ],
  aviation: [
    makeEntry('aviation', {
      word: 'altitude',
      arabicMeaning: 'الارتفاع الجوي',
      partOfSpeech: 'noun',
      phonetic: '/ˈæl.tə.tuːd/',
      exampleEn: 'The captain announced that the flight reached cruising altitude.',
      exampleAr: 'أعلن القبطان أن الرحلة وصلت إلى ارتفاع التحليق المقرر.',
      level: 'intermediate',
      usageContext: {
        synonym: 'elevation / flight level',
        collocation: 'cruising altitude',
        collocationAr: 'ارتفاع التحليق',
        dailySituationAr: 'شائع في إعلانات الطيران والملاحة الجوية.',
      },
    }),
    makeEntry('aviation', {
      word: 'logistics',
      arabicMeaning: 'الخدمات اللوجستية والشحن',
      partOfSpeech: 'noun',
      phonetic: '/ləˈdʒɪs.tɪks/',
      exampleEn: 'Air freight logistics cut international delivery times in half.',
      exampleAr: 'قلصت لوجستيات الشحن الجوي أوقات التسليم الدولية إلى النصف.',
      level: 'advanced',
      usageContext: {
        synonym: 'supply coordination',
        collocation: 'freight logistics',
        collocationAr: 'لوجستيات الشحن',
        dailySituationAr: 'يُستخدم في إدارة المطارات والموانئ وسلاسل الإمداد.',
      },
    }),
  ],
  media: [
    makeEntry('media', {
      word: 'campaign',
      arabicMeaning: 'حملة إعلامية / تسويقية',
      partOfSpeech: 'noun',
      phonetic: '/kæmˈpeɪn/',
      exampleEn: 'The digital campaign reached half a million viewers in one week.',
      exampleAr: 'وصلت الحملة الرقمية إلى نصف مليون مشاهد خلال أسبوع واحد.',
      level: 'intermediate',
      usageContext: {
        synonym: 'promotional drive',
        collocation: 'marketing campaign',
        collocationAr: 'حملة تسويقية',
        dailySituationAr: 'أساسي في اجتماعات التسويق الرقمي والإعلام.',
      },
    }),
    makeEntry('media', {
      word: 'engagement',
      arabicMeaning: 'تفاعل الجمهور',
      partOfSpeech: 'noun',
      phonetic: '/ɪnˈɡeɪdʒ.mənt/',
      exampleEn: 'Clear storytelling increased audience engagement across all channels.',
      exampleAr: 'رفع السرد الواضح تفاعل الجمهور عبر جميع القنوات.',
      level: 'intermediate',
      usageContext: {
        synonym: 'audience interaction',
        collocation: 'engagement rate',
        collocationAr: 'معدل التفاعل',
        dailySituationAr: 'يُستخدم في تقارير المحتوى الرقمي ومنصات التواصل.',
      },
    }),
  ],
};

export function getSpecialtyEntries(specialty: DictionarySpecialty): SpecialtyDictionaryEntry[] {
  if (specialty === 'general') return [];
  return CURATED_SPECIALTY_ENTRIES[specialty] || [];
}

export function adaptCardContextForSpecialty(
  word: string,
  arabicMeaning: string,
  specialty: DictionarySpecialty
): { exampleEn: string; exampleAr: string; usageContext: WordUsageContext } {
  const cleanWord = word.trim();
  const cleanMeaning = arabicMeaning.trim();
  switch (specialty) {
    case 'business':
      return {
        exampleEn: `During our strategy meeting, we focused on "${cleanWord}" to improve team outcomes.`,
        exampleAr: `خلال اجتماع الاستراتيجية، ركّزنا على "${cleanMeaning}" لتحسين نتائج الفريق.`,
        usageContext: {
          synonym: cleanWord,
          collocation: `use ${cleanWord} in meetings`,
          collocationAr: `استخدام "${cleanMeaning}" في اجتماعات العمل`,
          dailySituationAr: 'مفيد في مراسلات العمل، تقارير الأداء، واجتماعات الإدارة.',
        },
      };
    case 'medical':
      return {
        exampleEn: `In the clinic report, the doctor noted "${cleanWord}" while reviewing the patient file.`,
        exampleAr: `في التقرير الطبي، دوّن الطبيب "${cleanMeaning}" أثناء مراجعة ملف المريض.`,
        usageContext: {
          synonym: cleanWord,
          collocation: `clinical ${cleanWord}`,
          collocationAr: `تطبيق "${cleanMeaning}" في السياق الطبي`,
          dailySituationAr: 'مناسب للملاحظات السريرية، استشارات المرضى، والتقارير الصحية.',
        },
      };
    case 'tech':
      return {
        exampleEn: `Our engineering team documented "${cleanWord}" before deploying the software update.`,
        exampleAr: `وثّق فريق التطوير "${cleanMeaning}" قبل نشر التحديث البرمجي.`,
        usageContext: {
          synonym: cleanWord,
          collocation: `system ${cleanWord}`,
          collocationAr: `توظيف "${cleanMeaning}" في الأنظمة التقنية`,
          dailySituationAr: 'شائع في مراجعات الكود، الوثائق التقنية، واجتماعات المبرمجين.',
        },
      };
    case 'engineering':
      return {
        exampleEn: `On the project site, the engineer verified "${cleanWord}" against safety standards.`,
        exampleAr: `في موقع المشروع، تحقّق المهندس من "${cleanMeaning}" وفق معايير السلامة.`,
        usageContext: {
          synonym: cleanWord,
          collocation: `technical ${cleanWord}`,
          collocationAr: `تطبيق "${cleanMeaning}" هندسياً`,
          dailySituationAr: 'يُستخدم في تقارير المواقع الهندسية، الفحص الفني، وضبط الجودة.',
        },
      };
    case 'law':
      return {
        exampleEn: `The legal advisor highlighted "${cleanWord}" in the drafted agreement.`,
        exampleAr: `أبرز المستشار القانوني "${cleanMeaning}" في مسودة الاتفاقية.`,
        usageContext: {
          synonym: cleanWord,
          collocation: `legal ${cleanWord}`,
          collocationAr: `صياغة "${cleanMeaning}" في العقود`,
          dailySituationAr: 'مناسب لصياغة العقود، المذكرات القانونية، ومراجعة اللوائح.',
        },
      };
    case 'finance':
      return {
        exampleEn: `The financial analyst reviewed "${cleanWord}" in the quarterly budget sheet.`,
        exampleAr: `راجع المحلل المالي "${cleanMeaning}" في جدول الميزانية الفصلية.`,
        usageContext: {
          synonym: cleanWord,
          collocation: `financial ${cleanWord}`,
          collocationAr: `مراجعة "${cleanMeaning}" مالياً`,
          dailySituationAr: 'مفيد في التقارير المحاسبية، قوائم الدخل، وتحليل الاستثمار.',
        },
      };
    case 'education':
      return {
        exampleEn: `In today’s lecture, the professor explained "${cleanWord}" using a clear study case.`,
        exampleAr: `في محاضرة اليوم، شرح الأستاذ "${cleanMeaning}" عبر حالة دراسية واضحة.`,
        usageContext: {
          synonym: cleanWord,
          collocation: `academic ${cleanWord}`,
          collocationAr: `شرح "${cleanMeaning}" أكاديمياً`,
          dailySituationAr: 'يُستخدم في المحاضرات الجامعية، الأوراق البحثية، وتدريس المقررات.',
        },
      };
    case 'petroleum':
      return {
        exampleEn: `At the oilfield, engineers checked "${cleanWord}" across the pipeline and refinery unit.`,
        exampleAr: `في حقل النفط، فحص المهندسون "${cleanMeaning}" عبر خط الأنابيب ووحدة التكرير.`,
        usageContext: {
          synonym: cleanWord,
          collocation: `oilfield ${cleanWord}`,
          collocationAr: `تطبيق "${cleanMeaning}" في قطاع النفط والغاز`,
          dailySituationAr: 'يُستخدم في مواقع الحفر، المصافي، وتقارير السلامة والإنتاج النفطي.',
        },
      };
    case 'aviation':
      return {
        exampleEn: `Flight operations confirmed "${cleanWord}" before departure clearance.`,
        exampleAr: `أكدت عمليات الطيران "${cleanMeaning}" قبل تصريح الإقلاع.`,
        usageContext: {
          synonym: cleanWord,
          collocation: `aviation ${cleanWord}`,
          collocationAr: `استخدام "${cleanMeaning}" في الطيران والسفر`,
          dailySituationAr: 'مناسب لعمليات المطارات، الشحن الجوي، وخدمة المسافرين.',
        },
      };
    case 'media':
      return {
        exampleEn: `The media team highlighted "${cleanWord}" in this week’s digital campaign.`,
        exampleAr: `أبرز فريق الإعلام "${cleanMeaning}" في الحملة الرقمية لهذا الأسبوع.`,
        usageContext: {
          synonym: cleanWord,
          collocation: `digital ${cleanWord}`,
          collocationAr: `توظيف "${cleanMeaning}" في الإعلام والتسويق`,
          dailySituationAr: 'شائع في إدارة الحملات الإعلانية وصناعة المحتوى والتجارة.',
        },
      };
    default:
      return {
        exampleEn: `We use "${cleanWord}" naturally in everyday conversations.`,
        exampleAr: `نستخدم "${cleanMeaning}" بشكل طبيعي في المحادثات اليومية.`,
        usageContext: {
          synonym: cleanWord,
          collocation: cleanWord,
          collocationAr: cleanMeaning,
          dailySituationAr: 'كلمة عملية للاستخدام اليومي والقراءة العامة.',
        },
      };
  }
}

function ensureDictionariesDir() {
  if (!fs.existsSync(DICTIONARIES_DIR)) {
    fs.mkdirSync(DICTIONARIES_DIR, { recursive: true });
  }
}

const SAFE_DICTIONARY_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(csv|json)$/;

export function getSafeDictionaryFilePath(fileName: string): string | null {
  const clean = fileName.trim();
  if (!SAFE_DICTIONARY_FILENAME_RE.test(clean) || clean.includes('..')) {
    return null;
  }
  const target = path.resolve(DICTIONARIES_DIR, clean);
  if (!target.startsWith(DICTIONARIES_DIR + path.sep)) {
    return null;
  }
  return target;
}

function readManifest(): Record<string, SavedDictionaryFileRecord> {
  try {
    if (!fs.existsSync(MANIFEST_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf-8')) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, SavedDictionaryFileRecord>;
  } catch {
    return {};
  }
}

function writeManifest(records: Record<string, SavedDictionaryFileRecord>) {
  ensureDictionariesDir();
  const tempFile = path.resolve(DICTIONARIES_DIR, `manifest.${crypto.randomUUID()}.tmp`);
  if (!tempFile.startsWith(DICTIONARIES_DIR + path.sep)) {
    throw new Error('Invalid manifest path.');
  }
  fs.writeFileSync(tempFile, JSON.stringify(records, null, 2), 'utf-8');
  fs.renameSync(tempFile, MANIFEST_FILE);
}

export function buildDictionaryCsvString(entries: BilingualDictionaryEntry[]): string {
  const csvEscape = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const header = [
    'Word (EN)',
    'Meaning (AR)',
    'Phonetic US (IPA)',
    'Phonetic UK (IPA)',
    'UK Spelling',
    'Part of Speech',
    'Level',
    'Category',
    'Example (EN)',
    'Example (AR)',
  ]
    .map(csvEscape)
    .join(',');

  const rows = entries.map((e) =>
    [
      e.word,
      e.arabicMeaning,
      e.phoneticUs || e.phonetic,
      e.phoneticUk || e.phonetic,
      e.spellingUk || e.word,
      e.partOfSpeech,
      e.level,
      e.category,
      e.exampleEn,
      e.exampleAr,
    ]
      .map((field) => csvEscape(String(field || '')))
      .join(',')
  );

  return '\uFEFF' + [header, ...rows].join('\r\n');
}

export function saveDictionaryFileToAppPath(params: {
  entries: BilingualDictionaryEntry[];
  format: 'csv' | 'json';
  specialty: DictionarySpecialty;
  customSlug?: string;
}): { record: SavedDictionaryFileRecord; content: string } {
  ensureDictionariesDir();
  const meta = getSpecialtyMeta(params.specialty);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const timeStamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
  const slugBase = (params.customSlug || `dictionary-${params.specialty}`)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'dictionary';

  const fileName = `${slugBase}-${dateStamp}-${timeStamp}.${params.format}`;
  const targetPath = getSafeDictionaryFilePath(fileName);
  if (!targetPath) {
    throw new Error('تعذر تحديد مسار آمن لحفظ القاموس.');
  }

  const cleanEntries = params.entries.map((entry) => ({
    word: entry.word,
    arabicMeaning: entry.arabicMeaning,
    partOfSpeech: entry.partOfSpeech,
    phonetic: entry.phonetic,
    phoneticUs: entry.phoneticUs || entry.phonetic,
    phoneticUk: entry.phoneticUk || entry.phonetic,
    ...(entry.spellingUk ? { spellingUk: entry.spellingUk } : {}),
    exampleEn: entry.exampleEn,
    exampleAr: entry.exampleAr,
    level: entry.level,
    category: entry.category || meta.label,
  }));

  const content =
    params.format === 'json'
      ? JSON.stringify(cleanEntries, null, 2)
      : buildDictionaryCsvString(cleanEntries);

  const tempFile = path.resolve(DICTIONARIES_DIR, `dict.${crypto.randomUUID()}.tmp`);
  if (!tempFile.startsWith(DICTIONARIES_DIR + path.sep)) {
    throw new Error('Unsafe temp dictionary path.');
  }
  fs.writeFileSync(tempFile, content, 'utf-8');
  fs.renameSync(tempFile, targetPath);

  const stat = fs.statSync(targetPath);
  const record: SavedDictionaryFileRecord = {
    fileName,
    relativePath: `data/dictionaries/${fileName}`,
    format: params.format,
    specialty: params.specialty,
    specialtyLabel: meta.label,
    entryCount: cleanEntries.length,
    sizeBytes: stat.size,
    createdAt: Date.now(),
  };

  const manifest = readManifest();
  manifest[fileName] = record;
  writeManifest(manifest);

  return { record, content };
}

export function listSavedDictionaryFiles(): SavedDictionaryFileRecord[] {
  ensureDictionariesDir();
  const manifest = readManifest();
  const filesOnDisk = fs.readdirSync(DICTIONARIES_DIR).filter((name) =>
    SAFE_DICTIONARY_FILENAME_RE.test(name)
  );

  const records: SavedDictionaryFileRecord[] = [];
  for (const name of filesOnDisk) {
    const full = getSafeDictionaryFilePath(name);
    if (!full) continue;
    try {
      const stat = fs.statSync(full);
      const fromManifest = manifest[name];
      if (fromManifest) {
        records.push({
          ...fromManifest,
          sizeBytes: stat.size,
        });
      } else {
        const format: 'csv' | 'json' = name.endsWith('.json') ? 'json' : 'csv';
        records.push({
          fileName: name,
          relativePath: `data/dictionaries/${name}`,
          format,
          specialty: 'general',
          specialtyLabel: 'عام (يومي)',
          entryCount: 0,
          sizeBytes: stat.size,
          createdAt: Math.round(stat.mtimeMs),
        });
      }
    } catch {
      // skip unreadable file
    }
  }

  return records.sort((a, b) => b.createdAt - a.createdAt);
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

export function readSavedDictionaryEntries(fileName: string): {
  record: SavedDictionaryFileRecord;
  entries: BilingualDictionaryEntry[];
} | null {
  const target = getSafeDictionaryFilePath(fileName);
  if (!target || !fs.existsSync(target)) return null;

  const raw = fs.readFileSync(target, 'utf-8').replace(/^\uFEFF/, '');
  const manifest = readManifest();
  const stat = fs.statSync(target);
  const format: 'csv' | 'json' = fileName.endsWith('.json') ? 'json' : 'csv';

  let entries: BilingualDictionaryEntry[] = [];
  if (format === 'json') {
    const parsed = JSON.parse(raw) as Array<Partial<BilingualDictionaryEntry>>;
    if (Array.isArray(parsed)) {
      entries = parsed
        .filter((e) => e.word && e.arabicMeaning)
        .map((e) => {
          const word = String(e.word || '').trim();
          const dialect = buildDualDialectInfo(word, String(e.phonetic || ''));
          return {
            word,
            arabicMeaning: String(e.arabicMeaning || '').trim(),
            partOfSpeech:
              e.partOfSpeech === 'noun' ||
              e.partOfSpeech === 'verb' ||
              e.partOfSpeech === 'adjective' ||
              e.partOfSpeech === 'adverb' ||
              e.partOfSpeech === 'phrase'
                ? e.partOfSpeech
                : 'other',
            phonetic: String(e.phonetic || dialect.phoneticUs),
            phoneticUs: String(e.phoneticUs || dialect.phoneticUs),
            phoneticUk: String(e.phoneticUk || dialect.phoneticUk),
            ...(e.spellingUk || dialect.spellingUk
              ? { spellingUk: String(e.spellingUk || dialect.spellingUk) }
              : {}),
            exampleEn: String(e.exampleEn || '').trim(),
            exampleAr: String(e.exampleAr || '').trim(),
            level:
              e.level === 'beginner' || e.level === 'intermediate' || e.level === 'advanced'
                ? e.level
                : 'intermediate',
            category: String(e.category || 'مفردات محفوظة').trim(),
          };
        });
    }
  } else {
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    for (let i = 1; i < lines.length; i += 1) {
      const cols = parseCsvLine(lines[i]);
      const word = (cols[0] || '').trim().replace(/^'/, '');
      const arabicMeaning = (cols[1] || '').trim().replace(/^'/, '');
      if (!word || !arabicMeaning) continue;
      const phoneticUs = (cols[2] || '').trim() || `/${word.toLowerCase()}/`;
      const phoneticUk = (cols[3] || '').trim() || phoneticUs;
      const spellingUk = (cols[4] || '').trim();
      const posRaw = (cols[5] || '').trim().toLowerCase();
      const lvlRaw = (cols[6] || '').trim().toLowerCase();
      entries.push({
        word,
        arabicMeaning,
        phonetic: phoneticUs,
        phoneticUs,
        phoneticUk,
        ...(spellingUk && spellingUk.toLowerCase() !== word.toLowerCase()
          ? { spellingUk }
          : {}),
        partOfSpeech:
          posRaw === 'noun' ||
          posRaw === 'verb' ||
          posRaw === 'adjective' ||
          posRaw === 'adverb' ||
          posRaw === 'phrase'
            ? posRaw
            : 'other',
        level:
          lvlRaw === 'beginner' || lvlRaw === 'intermediate' || lvlRaw === 'advanced'
            ? lvlRaw
            : 'intermediate',
        category: (cols[7] || 'مفردات محفوظة').trim(),
        exampleEn: (cols[8] || '').trim(),
        exampleAr: (cols[9] || '').trim(),
      });
    }
  }

  const existingRecord = manifest[fileName];
  const record: SavedDictionaryFileRecord = existingRecord || {
    fileName,
    relativePath: `data/dictionaries/${fileName}`,
    format,
    specialty: 'general',
    specialtyLabel: 'عام (يومي)',
    entryCount: entries.length,
    sizeBytes: stat.size,
    createdAt: Math.round(stat.mtimeMs),
  };

  return { record, entries };
}

export function deleteSavedDictionaryFile(fileName: string): boolean {
  const target = getSafeDictionaryFilePath(fileName);
  if (!target || !fs.existsSync(target)) return false;
  fs.rmSync(target, { force: true });
  const manifest = readManifest();
  if (manifest[fileName]) {
    delete manifest[fileName];
    writeManifest(manifest);
  }
  return true;
}
