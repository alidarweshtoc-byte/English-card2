import type {
  DictionarySpecialty,
  DifficultyLevel,
  ExtractedWordCandidate,
  PartOfSpeech,
} from '../types/vocab';
import type { CompactDictTuple, SpecialtyCode } from './offlineDictionaryTypes';
import { SPECIALTY_OFFLINE_TUPLES } from './offlineSpecialtyWords';
import { EXTRA_OFFLINE_TUPLES_PART1 } from './offlineDictionaryExtra';
import { EXTRA_OFFLINE_TUPLES_PART2 } from './offlineDictionaryExtra2';
import { EXTRA_OFFLINE_TUPLES_PART3 } from './offlineDictionaryExtra3';
import { EXTRA_OFFLINE_TUPLES_PART4 } from './offlineDictionaryExtra4';
import { EXTRA_OFFLINE_TUPLES_PART5 } from './offlineDictionaryExtra5';

export interface BuiltInDictionaryEntry extends ExtractedWordCandidate {
  category: string;
  specialty: DictionarySpecialty;
  isBuiltIn: true;
}

type PosCode = 'n' | 'v' | 'a' | 'd' | 'p' | 'o';
type LevelCode = 'b' | 'i' | 'a';

const POS_MAP: Record<PosCode, PartOfSpeech> = {
  n: 'noun',
  v: 'verb',
  a: 'adjective',
  d: 'adverb',
  p: 'phrase',
  o: 'other',
};

const LEVEL_MAP: Record<LevelCode, DifficultyLevel> = {
  b: 'beginner',
  i: 'intermediate',
  a: 'advanced',
};

const SPECIALTY_MAP: Record<SpecialtyCode, DictionarySpecialty> = {
  g: 'general',
  b: 'business',
  m: 'medical',
  t: 'tech',
  e: 'engineering',
  p: 'petroleum',
  l: 'law',
  f: 'finance',
  d: 'education',
  v: 'aviation',
  c: 'media',
};

const CORE_OFFLINE_TUPLES: CompactDictTuple[] = [
  ['ability', 'قدرة / استطاعة', 'n', '/əˈbɪl.ə.t̬i/', 'Practice improves your ability to speak fluently.', 'الممارسة تحسّن قدرتك على التحدث بطلاقة.', 'b', 'الحياة اليومية', 'g'],
  ['able', 'قادر على', 'a', '/ˈeɪ.bəl/', 'She is able to explain complex ideas simply.', 'هي قادرة على شرح الأفكار المعقدة ببساطة.', 'b', 'الحياة اليومية', 'g'],
  ['accept', 'يقبل / يوافق', 'v', '/əkˈsept/', 'Please accept our sincere apology.', 'يرجى قبول اعتذارنا الصادق.', 'b', 'الحياة اليومية', 'g'],
  ['access', 'وصول / دخول', 'n', '/ˈæk.ses/', 'Students have free access to the online library.', 'يحصل الطلاب على وصول مجاني للمكتبة الإلكترونية.', 'i', 'التقنية والعمل', 't'],
  ['accident', 'حادث', 'n', '/ˈæk.sɪ.dənt/', 'Wear a seatbelt to stay safe in an accident.', 'اربط حزام الأمان للبقاء آمناً في الحوادث.', 'b', 'الحياة اليومية', 'g'],
  ['accomplish', 'ينجز / يحقق', 'v', '/əˈkɑːm.plɪʃ/', 'We can accomplish great goals together.', 'يمكننا إنجاز أهداف عظيمة معاً.', 'i', 'العمل والنجاح', 'b'],
  ['account', 'حساب', 'n', '/əˈkaʊnt/', 'Sign in to sync your account across devices.', 'سجّل الدخول لمزامنة حسابك عبر الأجهزة.', 'b', 'التقنية والعمل', 'g'],
  ['accurate', 'دقيق / صحيح', 'a', '/ˈæk.jər.ət/', 'Always check for accurate pronunciation.', 'تحقق دائماً من النطق الدقيق.', 'i', 'التعليم والعمل', 'd'],
  ['achieve', 'يحقق / ينجز', 'v', '/əˈtʃiːv/', 'Daily habits help you achieve lasting success.', 'العادات اليومية تساعدك على تحقيق نجاح دائم.', 'i', 'العمل والنجاح', 'g'],
  ['action', 'فعل / إجراء', 'n', '/ˈæk.ʃən/', 'Quick action solved the problem immediately.', 'حلّ الإجراء السريع المشكلة فوراً.', 'b', 'الحياة اليومية', 'g'],
  ['active', 'نشيط / فعّال', 'a', '/ˈæk.tɪv/', 'Stay active by practicing for ten minutes daily.', 'حافظ على نشاطك بالتدرب عشر دقائق يومياً.', 'b', 'الحياة اليومية', 'g'],
  ['adapt', 'يتكيّف / يتأقلم', 'v', '/əˈdæpt/', 'Learners adapt quickly when using real examples.', 'يتكيف المتعلمون بسرعة عند استخدام أمثلة واقعية.', 'i', 'الحياة اليومية', 'g'],
  ['address', 'عنوان / يعالج', 'n', '/ˈæd.res/', 'Enter your email address to restore data.', 'أدخل عنوان بريدك الإلكتروني لاستعادة البيانات.', 'b', 'الحياة اليومية', 'g'],
  ['advantage', 'ميزة / فائدة', 'n', '/ədˈvæn.t̬ɪdʒ/', 'Speaking two languages is a huge advantage.', 'التحدث بلغتين ميزة كبيرة.', 'i', 'العمل والنجاح', 'b'],
  ['advice', 'نصيحة', 'n', '/ədˈvaɪs/', 'Follow your teacher’s advice carefully.', 'اتبع نصيحة معلمك بعناية.', 'b', 'الحياة اليومية', 'g'],
  ['afford', 'يتحمل تكلفة / يقدر على', 'v', '/əˈfɔːrd/', 'They saved enough money to afford a new laptop.', 'ادخروا مالاً كافياً لشراء حاسوب محمول جديد.', 'i', 'المال والأعمال', 'f'],
  ['agree', 'يوافق / يتفق', 'v', '/əˈɡriː/', 'Everyone agreed on the new schedule.', 'اتفق الجميع على الجدول الجديد.', 'b', 'الحياة اليومية', 'g'],
  ['airport', 'مطار', 'n', '/ˈer.pɔːrt/', 'Arrive at the airport two hours early.', 'صل إلى المطار قبل الموعد بساعتين.', 'b', 'السفر والمواصلات', 'g'],
  ['algorithm', 'خوارزمية', 'n', '/ˈæl.ɡə.rɪ.ðəm/', 'The search algorithm finds matches instantly.', 'تجد خوارزمية البحث النتائج المطابقة فوراً.', 'a', 'التقنية والبرمجة', 't'],
  ['allow', 'يسمح بـ', 'v', '/əˈlaʊ/', 'This setting will allow automatic backups.', 'سيسمح هذا الإعداد بالنسخ الاحتياطي التلقائي.', 'b', 'الحياة اليومية', 'g'],
  ['always', 'دائماً', 'd', '/ˈɔːl.weɪz/', 'Always review tricky words before sleeping.', 'راجع الكلمات الصعبة دائماً قبل النوم.', 'b', 'الحياة اليومية', 'g'],
  ['analyze', 'يحلل', 'v', '/ˈæn.ə.laɪz/', 'Let us analyze the results step by step.', 'دعنا نحلل النتائج خطوة بخطوة.', 'i', 'التقنية والعمل', 't'],
  ['answer', 'إجابة / يجيب', 'n', '/ˈæn.sər/', 'Read the question carefully before choosing an answer.', 'اقرأ السؤال بعناية قبل اختيار الإجابة.', 'b', 'التعليم والدراسة', 'd'],
  ['apologize', 'يعتذر', 'v', '/əˈpɑː.lə.dʒaɪz/', 'He called to apologize for the delay.', 'اتصل ليعتذر عن التأخير.', 'i', 'الحياة اليومية', 'g'],
  ['application', 'تطبيق / طلب', 'n', '/ˌæp.ləˈkeɪ.ʃən/', 'This application works even without internet.', 'يعمل هذا التطبيق حتى بدون إنترنت.', 'i', 'التقنية والعمل', 't'],
  ['appointment', 'موعد', 'n', '/əˈpɔɪnt.mənt/', 'I booked a doctor’s appointment for Monday.', 'حجزت موعداً عند الطبيب ليوم الإثنين.', 'i', 'الصحة والحياة', 'm'],
  ['approach', 'نهج / يقترب', 'n', '/əˈproʊtʃ/', 'Visual flashcards are a practical learning approach.', 'البطاقات المرئية نهج عملي للتعلم.', 'i', 'التعليم والعمل', 'd'],
  ['architecture', 'هندسة معمارية / بنية', 'n', '/ˈɑːr.kə.tek.tʃər/', 'Clean software architecture makes updates easier.', 'تجعل البنية البرمجية النظيفة التحديثات أسهل.', 'a', 'الهندسة والتقنية', 'e'],
  ['argue', 'يجادل / يناقش', 'v', '/ˈɑːr.ɡjuː/', 'Listen calmly instead of trying to argue.', 'استمع بهدوء بدلاً من محاولة الجدال.', 'i', 'الحياة اليومية', 'g'],
  ['arrange', 'يرتب / ينظم', 'v', '/əˈreɪndʒ/', 'We can arrange the meeting for tomorrow.', 'يمكننا ترتيب الاجتماع ليوم غد.', 'i', 'العمل والإدارة', 'b'],
  ['arrive', 'يصل', 'v', '/əˈraɪv/', 'What time does the train arrive?', 'في أي وقت يصل القطار؟', 'b', 'السفر والمواصلات', 'g'],
  ['article', 'مقال', 'n', '/ˈɑːr.t̬ɪ.kəl/', 'Read one short English article every morning.', 'اقرأ مقالاً إنجليزياً قصيراً كل صباح.', 'b', 'التعليم والقراءة', 'd'],
  ['artificial', 'اصطناعي', 'a', '/ˌɑːr.t̬əˈfɪʃ.əl/', 'Artificial intelligence tools help summarize articles.', 'تساعد أدوات الذكاء الاصطناعي في تلخيص المقالات.', 'i', 'التقنية والبرمجة', 't'],
  ['articulate', 'فصيح / يعبّر بوضوح', 'a', '/ɑːrˈtɪk.jə.lət/', 'She is an articulate and persuasive speaker.', 'هي متحدثة فصيحة ومقنعة.', 'a', 'التواصل المتقدم', 'b'],
  ['assessment', 'تقييم', 'n', '/əˈses.mənt/', 'Short quizzes provide instant assessment.', 'توفر الاختبارات القصيرة تقييماً فورياً.', 'i', 'التعليم والدراسة', 'd'],
  ['attention', 'انتباه / تركيز', 'n', '/əˈten.ʃən/', 'Pay close attention to word stress.', 'انتبه جيداً لنبرة الكلمة.', 'b', 'التعليم والدراسة', 'g'],
  ['available', 'متاح / متوفر', 'a', '/əˈveɪ.lə.bəl/', 'Offline dictionaries remain available anytime.', 'تبقى القواميس المدمجة متاحة في أي وقت.', 'b', 'الحياة اليومية', 'g'],
  ['avoid', 'يتجنب', 'v', '/əˈvɔɪd/', 'Use examples to avoid forgetting new terms.', 'استخدم الأمثلة لتجنب نسيان المصطلحات الجديدة.', 'i', 'الحياة اليومية', 'g'],
  ['balance', 'توازن / رصيد', 'n', '/ˈbæl.əns/', 'Work-life balance keeps stress low.', 'التوازن بين العمل والحياة يقلل التوتر.', 'i', 'الحياة والمال', 'f'],
  ['benefit', 'فائدة / يستفيد', 'n', '/ˈben.ə.fɪt/', 'Daily reading brings a clear benefit to memory.', 'القراءة اليومية تجلب فائدة واضحة للذاكرة.', 'i', 'الحياة اليومية', 'g'],
  ['benchmark', 'معيار قياس', 'n', '/ˈbentʃ.mɑːrk/', 'Compare performance against an industry benchmark.', 'قارن الأداء بمعيار الصناعة.', 'a', 'الأعمال والإدارة', 'b'],
  ['better', 'أفضل', 'a', '/ˈbet̬.ər/', 'Listening aloud helps you remember words better.', 'الاستماع بصوت عالٍ يساعدك على تذكر الكلمات بشكل أفضل.', 'b', 'الحياة اليومية', 'g'],
  ['boarding', 'صعود الطائرة', 'n', '/ˈbɔːr.dɪŋ/', 'Have your boarding pass ready at the gate.', 'جهّز بطاقة الصعود عند البوابة.', 'i', 'السفر والمطارات', 'g'],
  ['book', 'كتاب / يحجز', 'n', '/bʊk/', 'I borrowed a grammar book from the library.', 'استعرت كتاب قواعد من المكتبة.', 'b', 'التعليم والحياة', 'd'],
  ['brave', 'شجاع / جريء', 'a', '/breɪv/', 'Be brave when speaking a new language.', 'كن شجاعاً عند التحدث بلغة جديدة.', 'b', 'الصفات الشخصية', 'g'],
  ['brief', 'موجز / قصير', 'a', '/briːf/', 'Let us take a brief pause before the quiz.', 'لنأخذ استراحة قصيرة قبل الاختبار.', 'i', 'العمل والحياة', 'g'],
  ['budget', 'ميزانية', 'n', '/ˈbʌdʒ.ɪt/', 'We planned the project within a modest budget.', 'خططنا المشروع ضمن ميزانية متواضعة.', 'i', 'المالية والأعمال', 'f'],
  ['build', 'يبني / يُنشئ', 'v', '/bɪld/', 'Flashcards help you build strong vocabulary.', 'تساعدك البطاقات في بناء حصيلة مفردات قوية.', 'b', 'الحياة اليومية', 'g'],
  ['business', 'عمل تجاري / أعمال', 'n', '/ˈbɪz.nəs/', 'Clear communication is essential in business.', 'التواصل الواضح أساسي في مجال الأعمال.', 'b', 'الأعمال والإدارة', 'b'],
  ['busy', 'مشغول', 'a', '/ˈbɪz.i/', 'Even on a busy day, review five cards.', 'حتى في اليوم المزدحم، راجع خمس بطاقات.', 'b', 'الحياة اليومية', 'g'],
  ['calculate', 'يحسب', 'v', '/ˈkæl.kjə.leɪt/', 'Calculate your total score after finishing.', 'احسب مجموع نقاطك بعد الانتهاء.', 'i', 'المال والتعليم', 'f'],
  ['calm', 'هادئ', 'a', '/kɑːm/', 'Stay calm and speak slowly.', 'ابقَ هادئاً وتحدث ببطء.', 'b', 'الصفات والمشاعر', 'g'],
  ['career', 'مسار مهني / وظيفة', 'n', '/kəˈrɪr/', 'Learning English opens new career opportunities.', 'تعلم الإنجليزية يفتح فرصاً مهنية جديدة.', 'i', 'العمل والنجاح', 'b'],
  ['careful', 'حذر / حريص', 'a', '/ˈker.fəl/', 'Be careful with spelling similar words.', 'كن حريصاً عند تهجئة الكلمات المتشابهة.', 'b', 'الحياة اليومية', 'g'],
  ['challenge', 'تحدٍّ / يتحدى', 'n', '/ˈtʃæl.ɪndʒ/', 'Complete the daily challenge to keep your streak.', 'أكمل التحدي اليومي للحفاظ على سلسلتك.', 'i', 'التعلم والنجاح', 'g'],
  ['change', 'تغيير / يغيّر', 'n', '/tʃeɪndʒ/', 'Small daily changes produce big results.', 'التغييرات اليومية الصغيرة تصنع نتائج كبيرة.', 'b', 'الحياة اليومية', 'g'],
  ['choice', 'خيار / اختيار', 'n', '/tʃɔɪs/', 'Drag the correct choice into the center.', 'اسحب الخيار الصحيح إلى المنتصف.', 'b', 'الحياة اليومية', 'g'],
  ['choose', 'يختار', 'v', '/tʃuːz/', 'Choose the right Arabic meaning.', 'اختر المعنى العربي الصحيح.', 'b', 'الحياة اليومية', 'g'],
  ['clear', 'واضح', 'a', '/klɪr/', 'Her explanation was crystal clear.', 'كان شرحها واضحاً تماماً.', 'b', 'الحياة اليومية', 'g'],
  ['client', 'عميل / زبون', 'n', '/ˈklaɪ.ənt/', 'We sent the proposal to the client.', 'أرسلنا العرض إلى العميل.', 'i', 'الأعمال والإدارة', 'b'],
  ['collaborate', 'يتعاون', 'v', '/kəˈlæb.ə.reɪt/', 'Teams collaborate effectively with clear goals.', 'تتعاون الفرق بفعالية مع وجود أهداف واضحة.', 'i', 'الأعمال والإدارة', 'b'],
  ['collect', 'يجمع', 'v', '/kəˈlekt/', 'Collect useful phrases while reading.', 'اجمع العبارات المفيدة أثناء القراءة.', 'b', 'الحياة اليومية', 'g'],
  ['color', 'لون', 'n', '/ˈkʌl.ər/', 'What is your favorite color?', 'ما هو لونك المفضل؟', 'b', 'الحياة اليومية', 'g'],
  ['comfortable', 'مريح', 'a', '/ˈkʌmf.tə.bəl/', 'Practice until you feel comfortable speaking.', 'تدرّب حتى تشعر بالراحة عند التحدث.', 'b', 'الحياة اليومية', 'g'],
  ['communicate', 'يتواصل', 'v', '/kəˈmjuː.nɪ.keɪt/', 'Short sentences help you communicate clearly.', 'تساعدك الجمل القصيرة على التواصل بوضوح.', 'i', 'التواصل والعمل', 'g'],
  ['community', 'مجتمع', 'n', '/kəˈmjuː.nə.t̬i/', 'Practice with learners in our community.', 'تدرّب مع المتعلمين في مجتمعنا.', 'i', 'المجتمع والتعلم', 'g'],
  ['compare', 'يقارن', 'v', '/kəmˈper/', 'Compare US and UK pronunciation.', 'قارن بين النطق الأمريكي والبريطاني.', 'i', 'التعليم والدراسة', 'd'],
  ['complete', 'يكمل / كامل', 'v', '/kəmˈpliːt/', 'Complete the sentence with a saved word.', 'أكمل الجملة بكلمة محفوظة.', 'b', 'الحياة اليومية', 'g'],
  ['concept', 'مفهوم / فكرة', 'n', '/ˈkɑːn.sept/', 'This example clarifies the main concept.', 'يوضح هذا المثال المفهوم الرئيسي.', 'i', 'التعليم والبحث', 'd'],
  ['conference', 'مؤتمر', 'n', '/ˈkɑːn.fər.əns/', 'Engineers presented their research at the conference.', 'عرض المهندسون أبحاثهم في المؤتمر.', 'i', 'الأعمال والعمل', 'b'],
  ['confidence', 'ثقة', 'n', '/ˈkɑːn.fə.dəns/', 'Speaking aloud builds real confidence.', 'التحدث بصوت عالٍ يبني ثقة حقيقية.', 'i', 'التطوير الذاتي', 'g'],
  ['confident', 'واثق', 'a', '/ˈkɑːn.fə.dənt/', 'She feels confident during job interviews.', 'تشعر بالثقة أثناء مقابلات العمل.', 'i', 'التطوير الذاتي', 'g'],
  ['confirm', 'يؤكد', 'v', '/kənˈfɜːrm/', 'Please confirm your reservation by email.', 'يرجى تأكيد حجزك عبر البريد الإلكتروني.', 'i', 'العمل والسفر', 'b'],
  ['connect', 'يربط / يتصل', 'v', '/kəˈnekt/', 'Connect new words to personal memories.', 'اربط الكلمات الجديدة بذكريات شخصية.', 'b', 'التقنية والحياة', 't'],
  ['consider', 'يفكر في / يعتبر', 'v', '/kənˈsɪd.ər/', 'Consider the context before translating.', 'انظر إلى السياق قبل الترجمة.', 'i', 'التفكير والعمل', 'g'],
  ['consistent', 'منتظم / ثابت', 'a', '/kənˈsɪs.tənt/', 'Consistent study beats cramming.', 'الدراسة المنتظمة تتفوق على الحفظ السريع.', 'i', 'التطوير الذاتي', 'd'],
  ['contract', 'عقد قانوني', 'n', '/ˈkɑːn.trækt/', 'Read every clause in the contract carefully.', 'اقرأ كل بند في العقد بعناية.', 'i', 'القانون والأعمال', 'l'],
  ['control', 'يتحكم / سيطرة', 'v', '/kənˈtroʊl/', 'You can control the playback speed easily.', 'يمكنك التحكم في سرعة النطق بسهولة.', 'b', 'الحياة والتقنية', 'g'],
  ['create', 'ينشئ / يبتكر', 'v', '/kriˈeɪt/', 'Create your own example sentences.', 'أنشئ جمل أمثلة خاصة بك.', 'b', 'الحياة اليومية', 'g'],
  ['creative', 'مبدع / خلاّق', 'a', '/kriˈeɪ.tɪv/', 'Creative writing expands active vocabulary.', 'الكتابة الإبداعية توسّع مفرداتك النشطة.', 'i', 'الصفات الإيجابية', 'g'],
  ['culture', 'ثقافة', 'n', '/ˈkʌl.tʃər/', 'Language connects people across every culture.', 'تربط اللغة الناس عبر كل ثقافة.', 'b', 'المجتمع والسفر', 'g'],
  ['curious', 'فضولي / شغوف بالمعرفة', 'a', '/ˈkjʊr.i.əs/', 'Curious learners ask great questions.', 'المتعلمون الشغوفون يطرحون أسئلة رائعة.', 'b', 'الصفات الشخصية', 'g'],
  ['curriculum', 'منهج دراسي', 'n', '/kəˈrɪk.jə.ləm/', 'The updated curriculum emphasizes conversation.', 'يركز المنهج المحدّث على المحادثة.', 'a', 'التعليم والبحث', 'd'],
  ['daily', 'يومي', 'a', '/ˈdeɪ.li/', 'Daily repetition strengthens memory.', 'التكرار اليومي يقوي الذاكرة.', 'b', 'الحياة اليومية', 'g'],
  ['data', 'بيانات', 'n', '/ˈdeɪ.t̬ə/', 'Your synced data stays safe in the cloud.', 'تبقى بياناتك المتزامنة محفوظة في السحابة.', 'i', 'التقنية والبرمجة', 't'],
  ['deadline', 'الموعد النهائي', 'n', '/ˈded.laɪn/', 'We met the deadline ahead of schedule.', 'التزمنا بالموعد النهائي قبل الجدول المحدد.', 'i', 'الأعمال والإدارة', 'b'],
  ['decide', 'يقرر', 'v', '/dɪˈsaɪd/', 'Decide which ten words to master today.', 'قرر الكلمات العشر التي ستتقنها اليوم.', 'b', 'الحياة اليومية', 'g'],
  ['decision', 'قرار', 'n', '/dɪˈsɪʒ.ən/', 'Making a smart decision takes calm thought.', 'اتخاذ قرار ذكي يتطلب تفكيراً هادئاً.', 'i', 'الحياة والعمل', 'b'],
  ['deliverable', 'مخرَج / تسليم عمل', 'n', '/dɪˈlɪv.ər.ə.bəl/', 'Each team member reviewed the weekly deliverables.', 'راجع كل عضو في الفريق المخرجات الأسبوعية.', 'i', 'الأعمال والإدارة', 'b'],
  ['deploy', 'ينشر / يفعّل نظاماً', 'v', '/dɪˈplɔɪ/', 'We will deploy the app update tonight.', 'سننشر تحديث التطبيق الليلة.', 'i', 'التقنية والبرمجة', 't'],
  ['describe', 'يصف', 'v', '/dɪˈskraɪb/', 'Try to describe your day in five sentences.', 'حاول أن تصف يومك في خمس جمل.', 'b', 'الحياة والتواصل', 'g'],
  ['design', 'تصميم / يصمم', 'n', '/dɪˈzaɪn/', 'Good design keeps screens clean and clear.', 'التصميم الجيد يبقي الشاشات نظيفة وواضحة.', 'b', 'الهندسة والتقنية', 'e'],
  ['destination', 'وجهة السفر', 'n', '/ˌdes.təˈneɪ.ʃən/', 'Our flight reached its destination smoothly.', 'وصلت رحلتنا إلى وجهتها بسلاسة.', 'i', 'السفر والمواصلات', 'g'],
  ['detail', 'تفصيل', 'n', '/ˈdiː.teɪl/', 'Every small detail matters in accuracy.', 'كل تفصيل صغير مهم في الدقة.', 'i', 'الحياة والعمل', 'g'],
  ['develop', 'يطوّر / ينمّي', 'v', '/dɪˈvel.əp/', 'Develop a steady habit of listening.', 'طوّر عادة منتظمة للاستماع.', 'i', 'العمل والتقنية', 't'],
  ['diagnosis', 'تشخيص طبي', 'n', '/ˌdaɪ.əɡˈnoʊ.sɪs/', 'Early diagnosis leads to faster treatment.', 'التشخيص المبكر يؤدي إلى علاج أسرع.', 'i', 'الطب والصحة', 'm'],
  ['difference', 'اختلاف / فرق', 'n', '/ˈdɪf.ər.əns/', 'Notice the difference between both dialects.', 'لاحظ الفرق بين اللهجتين.', 'b', 'الحياة اليومية', 'g'],
  ['difficult', 'صعب', 'a', '/ˈdɪf.ə.kəlt/', 'Repeat difficult words three times.', 'كرر الكلمات الصعبة ثلاث مرات.', 'b', 'الحياة اليومية', 'g'],
  ['discover', 'يكتشف', 'v', '/dɪˈskʌv.ər/', 'Read widely to discover new expressions.', 'اقرأ كثيراً لتكتشف تعبيرات جديدة.', 'b', 'الحياة والتعلم', 'g'],
  ['discuss', 'يناقش', 'v', '/dɪˈskʌs/', 'Let us discuss this topic in English.', 'لنناقش هذا الموضوع بالإنجليزية.', 'b', 'التواصل والعمل', 'g'],
  ['doctor', 'طبيب', 'n', '/ˈdɑːk.tər/', 'The doctor explained the treatment clearly.', 'شرح الطبيب خطة العلاج بوضوح.', 'b', 'الطب والصحة', 'm'],
  ['document', 'مستند / وثيقة', 'n', '/ˈdɑːk.jə.mənt/', 'Upload a PDF document to extract words.', 'ارفع ملف PDF لاستخراج الكلمات.', 'i', 'العمل والتقنية', 'g'],
  ['dosage', 'جرعة دوائية', 'n', '/ˈdoʊ.sɪdʒ/', 'Follow the prescribed dosage carefully.', 'اتبع الجرعة الموصوفة بعناية.', 'i', 'الطب والصحة', 'm'],
  ['dream', 'حلم / يحلم', 'n', '/driːm/', 'Keep working toward your biggest dream.', 'واصل العمل نحو حلمك الأكبر.', 'b', 'الحياة اليومية', 'g'],
  ['early', 'مبكراً / مبكر', 'a', '/ˈɜːr.li/', 'Early preparation prevents last-minute stress.', 'التحضير المبكر يمنع توتر اللحظة الأخيرة.', 'b', 'الحياة اليومية', 'g'],
  ['easy', 'سهل', 'a', '/ˈiː.zi/', 'Consistent review makes grammar feel easy.', 'المراجعة المنتظمة تجعل القواعد سهلة.', 'b', 'الحياة اليومية', 'g'],
  ['education', 'تعليم', 'n', '/ˌedʒ.əˈkeɪ.ʃən/', 'Quality education transforms communities.', 'التعليم الجيد يغيّر المجتمعات.', 'i', 'التعليم والبحث', 'd'],
  ['effective', 'فعّال / مؤثر', 'a', '/ɪˈfek.tɪv/', 'Active recall is an effective study technique.', 'الاسترجاع النشط أسلوب دراسة فعال.', 'i', 'التعلم والعمل', 'g'],
  ['efficiency', 'كفاءة', 'n', '/ɪˈfɪʃ.ən.si/', 'Automation improves team efficiency.', 'تحسن الأتمتة كفاءة الفريق.', 'i', 'الأعمال والهندسة', 'b'],
  ['efficient', 'فعّال / كفء', 'a', '/ɪˈfɪʃ.ənt/', 'Short focused sessions are highly efficient.', 'الجلسات القصيرة المركّزة عالية الكفاءة.', 'i', 'الأعمال والعمل', 'b'],
  ['effort', 'جهد / سعي', 'n', '/ˈef.ərt/', 'Every bit of effort pays off over time.', 'كل جهد يثمر مع مرور الوقت.', 'i', 'النجاح والحياة', 'g'],
  ['encourage', 'يشجع', 'v', '/ɪnˈkɜːr.ɪdʒ/', 'Great teachers encourage curiosity.', 'المعلمون الرائعون يشجعون الفضول.', 'i', 'الحياة والتعليم', 'd'],
  ['energy', 'طاقة', 'n', '/ˈen.ər.dʒi/', 'Morning study works best with fresh energy.', 'الدراسة الصباحية أفضل مع طاقة متجددة.', 'b', 'الحياة والصحة', 'g'],
  ['engineer', 'مهندس', 'n', '/ˌen.dʒɪˈnɪr/', 'The engineer inspected the bridge design.', 'فحص المهندس تصميم الجسر.', 'b', 'الهندسة والصناعة', 'e'],
  ['enjoy', 'يستمتع بـ', 'v', '/ɪnˈdʒɔɪ/', 'Enjoy learning through interactive games.', 'استمتع بالتعلم عبر الألعاب التفاعلية.', 'b', 'الحياة اليومية', 'g'],
  ['enough', 'كافٍ / بما يكفي', 'a', '/ɪˈnʌf/', 'Ten minutes a day is enough to start.', 'عشر دقائق يومياً كافية للبداية.', 'b', 'الحياة اليومية', 'g'],
  ['environment', 'بيئة', 'n', '/ɪnˈvaɪ.rən.mənt/', 'Create a quiet environment for reading.', 'هيئ بيئة هادئة للقراءة.', 'i', 'العلم والحياة', 'g'],
  ['essential', 'ضروري / أساسي', 'a', '/ɪˈsen.ʃəl/', 'Listening practice is essential for fluency.', 'التدرب على الاستماع أساسي للطلاقة.', 'i', 'التعليم والعمل', 'g'],
  ['evidence', 'دليل / برهان', 'n', '/ˈev.ə.dəns/', 'Check the evidence before drawing conclusions.', 'تحقق من الدليل قبل استخلاص النتائج.', 'i', 'القانون والبحث', 'l'],
  ['example', 'مثال', 'n', '/ɪɡˈzæm.pəl/', 'Read the example sentence aloud.', 'اقرأ جملة المثال بصوت عالٍ.', 'b', 'التعليم والحياة', 'd'],
  ['excellent', 'ممتاز', 'a', '/ˈek.səl.ənt/', 'You made excellent progress this week.', 'لقد حققت تقدماً ممتازاً هذا الأسبوع.', 'b', 'الحياة اليومية', 'g'],
  ['experience', 'تجربة / خبرة', 'n', '/ɪkˈspɪr.i.əns/', 'Every conversation builds practical experience.', 'كل محادثة تبني خبرة عملية.', 'i', 'الحياة والعمل', 'g'],
  ['explain', 'يشرح / يوضح', 'v', '/ɪkˈspleɪn/', 'Can you explain this word in simple terms?', 'هل يمكنك شرح هذه الكلمة بعبارات بسيطة؟', 'b', 'التعليم والتواصل', 'g'],
  ['explore', 'يستكشف', 'v', '/ɪkˈsplɔːr/', 'Explore new categories in the dictionary.', 'استكشف أقساماً جديدة في القاموس.', 'i', 'الحياة والتعلم', 'g'],
  ['express', 'يعبّر عن / سريع', 'v', '/ɪkˈspres/', 'Learn phrases to express your opinion politely.', 'تعلّم عبارات للتعبير عن رأيك بلباقة.', 'i', 'التواصل والحياة', 'g'],
  ['fast', 'سريع', 'a', '/fæst/', 'Fast review keeps your memory sharp.', 'المراجعة السريعة تبقي ذاكرتك حاضرة.', 'b', 'الحياة اليومية', 'g'],
  ['favorite', 'مفضل', 'a', '/ˈfeɪ.vər.ɪt/', 'Save your favorite words into one deck.', 'احفظ كلماتك المفضلة في مجموعة واحدة.', 'b', 'الحياة اليومية', 'g'],
  ['feature', 'ميزة / خاصية', 'n', '/ˈfiː.tʃər/', 'Hands-free listening is a helpful feature.', 'الاستماع بدون لمس ميزة مفيدة.', 'i', 'التقنية والعمل', 't'],
  ['feedback', 'ملاحظات / تقييم', 'n', '/ˈfiːd.bæk/', 'Instant feedback helps correct mistakes quickly.', 'التغذية الراجعة الفورية تساعد في تصحيح الأخطاء بسرعة.', 'i', 'التعليم والعمل', 'b'],
  ['finance', 'مالية / تمويل', 'n', '/ˈfaɪ.næns/', 'Personal finance skills help families plan ahead.', 'تساعد مهارات المالية الشخصية العائلات على التخطيط.', 'i', 'المالية والمحاسبة', 'f'],
  ['flight', 'رحلة طيران', 'n', '/flaɪt/', 'Our flight departs from terminal two.', 'تغادر رحلتنا من المبنى رقم اثنين.', 'b', 'السفر والمطارات', 'g'],
  ['fluency', 'طلاقة لغوية', 'n', '/ˈfluː.ən.si/', 'Fluency grows naturally through daily speaking.', 'تنمو الطلاقة بشكل طبيعي عبر التحدث اليومي.', 'i', 'تعلم اللغات', 'd'],
  ['focus', 'يركّز / تركيز', 'v', '/ˈfoʊ.kəs/', 'Focus on understanding words inside sentences.', 'ركز على فهم الكلمات داخل الجمل.', 'i', 'التعليم والعمل', 'g'],
  ['follow', 'يتبع / يتابع', 'v', '/ˈfɑː.loʊ/', 'Follow the pronunciation guide carefully.', 'اتبع دليل النطق بعناية.', 'b', 'الحياة اليومية', 'g'],
  ['friend', 'صديق', 'n', '/frend/', 'Practice English conversations with a friend.', 'تدرّب على المحادثة الإنجليزية مع صديق.', 'b', 'الحياة اليومية', 'g'],
  ['future', 'مستقبل', 'n', '/ˈfjuː.tʃər/', 'Invest daily in your future skills.', 'استثمر يومياً في مهارات مستقبلك.', 'b', 'الحياة اليومية', 'g'],
  ['gate', 'بوابة', 'n', '/ɡeɪt/', 'Proceed to boarding gate fourteen.', 'توجّه إلى بوابة الصعود رقم أربعة عشر.', 'b', 'السفر والمطارات', 'g'],
  ['goal', 'هدف', 'n', '/ɡoʊl/', 'Set a realistic daily learning goal.', 'ضع هدفاً يومياً واقعياً للتعلم.', 'b', 'النجاح والحياة', 'g'],
  ['good', 'جيد', 'a', '/ɡʊd/', 'Good pronunciation makes listening easier.', 'النطق الجيد يجعل الاستماع أسهل.', 'b', 'الحياة اليومية', 'g'],
  ['grammar', 'قواعد اللغة', 'n', '/ˈɡræm.ər/', 'Check your grammar with sentence exercises.', 'تحقق من قواعدك عبر تمارين تكوين الجمل.', 'b', 'تعلم اللغات', 'd'],
  ['growth', 'نمو / تطور', 'n', '/ɡroʊθ/', 'Track your vocabulary growth each month.', 'تابع نمو مفرداتك كل شهر.', 'i', 'الأعمال والتطوير', 'b'],
  ['guide', 'دليل / يرشد', 'n', '/ɡaɪd/', 'Use this guide to review tough words.', 'استخدم هذا الدليل لمراجعة الكلمات الصعبة.', 'i', 'الحياة والسفر', 'g'],
  ['habit', 'عادة', 'n', '/ˈhæb.ɪt/', 'Turn language practice into a morning habit.', 'حوّل ممارسة اللغة إلى عادة صباحية.', 'b', 'التطوير الذاتي', 'g'],
  ['happy', 'سعيد', 'a', '/ˈhæp.i/', 'I am happy to help you practice.', 'يسعدني مساعدتك في التدرب.', 'b', 'المشاعر والحياة', 'g'],
  ['health', 'صحة', 'n', '/helθ/', 'Regular sleep protects your mental health.', 'النوم المنتظم يحمي صحتك الذهنية.', 'b', 'الطب والصحة', 'm'],
  ['helpful', 'مفيد / متعاون', 'a', '/ˈhelp.fəl/', 'Examples are very helpful for memory.', 'الأمثلة مفيدة جداً للذاكرة.', 'b', 'الحياة اليومية', 'g'],
  ['honest', 'صادق / أمين', 'a', '/ˈɑː.nɪst/', 'Honest feedback helps everyone improve.', 'الملاحظات الصادقة تساعد الجميع على التحسن.', 'b', 'الصفات الشخصية', 'g'],
  ['hope', 'أمل / يأمل', 'n', '/hoʊp/', 'Hope inspires steady effort every day.', 'الأمل يلهم الجهد المستمر كل يوم.', 'b', 'الحياة اليومية', 'g'],
  ['hospital', 'مستشفى', 'n', '/ˈhɑː.spɪ.t̬əl/', 'The hospital opened a new clinic.', 'افتتح المستشفى عيادة جديدة.', 'b', 'الطب والصحة', 'm'],
  ['idea', 'فكرة', 'n', '/aɪˈdiː.ə/', 'Write down every creative idea immediately.', 'دوّن كل فكرة إبداعية فوراً.', 'b', 'الحياة اليومية', 'g'],
  ['identify', 'يحدد / يتعرف على', 'v', '/aɪˈden.t̬ə.faɪ/', 'Identify keywords before translating a paragraph.', 'حدد الكلمات المفتاحية قبل ترجمة الفقرة.', 'i', 'التعليم والعمل', 'd'],
  ['important', 'مهم', 'a', '/ɪmˈpɔːr.tənt/', 'Context is important when learning vocabulary.', 'السياق مهم عند تعلم المفردات.', 'b', 'الحياة اليومية', 'g'],
  ['improve', 'يحسّن / يطوّر', 'v', '/ɪmˈpruːv/', 'Dictation exercises quickly improve spelling.', 'تمارين الإملاء تحسن التهجئة بسرعة.', 'b', 'التطوير والتعليم', 'g'],
  ['include', 'يتضمن / يشمل', 'v', '/ɪnˈkluːd/', 'Include two saved words in your sentence.', 'ضمّن كلمتين محفوظتين في جملتك.', 'i', 'الحياة اليومية', 'g'],
  ['increase', 'يزيد / زيادة', 'v', '/ɪnˈkriːs/', 'Daily reading will increase your reading speed.', 'ستزيد القراءة اليومية سرعة قراءتك.', 'i', 'العمل والمال', 'f'],
  ['information', 'معلومات', 'n', '/ˌɪn.fərˈmeɪ.ʃən/', 'Save important information in your notes.', 'احفظ المعلومات المهمة في ملاحظاتك.', 'b', 'الحياة والتقنية', 'g'],
  ['infrastructure', 'بنية تحتية', 'n', '/ˈɪn.frəˌstrʌk.tʃər/', 'Cloud infrastructure keeps services reliable.', 'تحافظ البنية التحتية السحابية على موثوقية الخدمات.', 'a', 'التقنية والهندسة', 't'],
  ['innovative', 'مبتكر / إبداعي', 'a', '/ˈɪn.ə.veɪ.tɪv/', 'Innovative tools make self-study enjoyable.', 'الأدوات المبتكرة تجعل التعلم الذاتي ممتعاً.', 'a', 'الأعمال والتقنية', 't'],
  ['inspiration', 'إلهام', 'n', '/ˌɪn.spəˈreɪ.ʃən/', 'Great stories offer endless inspiration.', 'تمنح القصص الرائعة إلهاماً لا ينتهي.', 'i', 'الحياة والإبداع', 'g'],
  ['intelligence', 'ذكاء', 'n', '/ɪnˈtel.ə.dʒəns/', 'Practice sharpens verbal intelligence.', 'تصقل الممارسة الذكاء اللغوي.', 'i', 'التقنية والعلم', 't'],
  ['interest', 'اهتمام / فائدة مالية', 'n', '/ˈɪn.trəst/', 'Pick topics that match your personal interest.', 'اختر موضوعات تناسب اهتمامك الشخصي.', 'b', 'الحياة والمال', 'f'],
  ['interview', 'مقابلة', 'n', '/ˈɪn.t̬ər.vjuː/', 'Prepare short answers for your job interview.', 'جهز إجابات قصيرة لمقابلة عملك.', 'i', 'العمل والوظائف', 'b'],
  ['invest', 'يستثمر', 'v', '/ɪnˈvest/', 'Invest fifteen minutes daily in English.', 'استثمر خمس عشرة دقيقة يومياً في الإنجليزية.', 'i', 'المالية والأعمال', 'f'],
  ['itinerary', 'خط سير الرحلة', 'n', '/aɪˈtɪn.ə.rer.i/', 'Check our travel itinerary before packing.', 'راجع خط سير رحلتنا قبل تجهيز الحقائب.', 'a', 'السفر والمواصلات', 'g'],
  ['journey', 'رحلة', 'n', '/ˈdʒɜːr.ni/', 'Enjoy every step of your learning journey.', 'استمتع بكل خطوة في رحلة تعلمك.', 'i', 'السفر والحياة', 'g'],
  ['knowledge', 'معرفة / علم', 'n', '/ˈnɑː.lɪdʒ/', 'Sharing knowledge helps everyone grow.', 'مشاركة المعرفة تساعد الجميع على التطور.', 'i', 'التعليم والحياة', 'd'],
  ['language', 'لغة', 'n', '/ˈlæŋ.ɡwɪdʒ/', 'Language is a bridge between cultures.', 'اللغة جسر بين الثقافات.', 'b', 'تعلم اللغات', 'g'],
  ['layover', 'توقف مؤقت في المطار', 'n', '/ˈleɪ.oʊ.vər/', 'We had a brief layover before the next flight.', 'كان لدينا توقف مؤقت قصير قبل الرحلة التالية.', 'i', 'السفر والمطارات', 'g'],
  ['leader', 'قائد', 'n', '/ˈliː.dər/', 'A thoughtful leader listens before deciding.', 'القائد الحكيم يستمع قبل اتخاذ القرار.', 'b', 'الأعمال والإدارة', 'b'],
  ['learn', 'يتعلم', 'v', '/lɜːrn/', 'Learn new words inside real sentences.', 'تعلّم الكلمات الجديدة داخل جمل واقعية.', 'b', 'التعليم والحياة', 'd'],
  ['legal', 'قانوني', 'a', '/ˈliː.ɡəl/', 'Consult a legal advisor before signing.', 'استشر مستشاراً قانونياً قبل التوقيع.', 'i', 'القانون والعقود', 'l'],
  ['library', 'مكتبة', 'n', '/ˈlaɪ.brer.i/', 'Your word library is saved locally and online.', 'مكتبة كلماتك محفوظة محلياً وعبر السحابة.', 'b', 'التعليم والقراءة', 'd'],
  ['listen', 'يستمع', 'v', '/ˈlɪs.ən/', 'Listen to the word and repeat it aloud.', 'استمع إلى الكلمة ورددها بصوت عالٍ.', 'b', 'التعلم والتواصل', 'g'],
  ['luggage', 'أمتعة السفر', 'n', '/ˈlʌɡ.ɪdʒ/', 'Keep your passport outside your checked luggage.', 'احتفظ بجواز سفرك خارج الأمتعة المسجلة.', 'i', 'السفر والمطارات', 'g'],
  ['manage', 'يدير / يتمكن من', 'v', '/ˈmæn.ɪdʒ/', 'Manage your study time with daily reminders.', 'نظم وقت دراستك بالتنبيهات اليومية.', 'i', 'الأعمال والإدارة', 'b'],
  ['market', 'سوق', 'n', '/ˈmɑːr.kɪt/', 'The local market opens early every morning.', 'يفتح السوق المحلي باكراً كل صباح.', 'b', 'المال والحياة', 'b'],
  ['master', 'يتقن / متقن', 'v', '/ˈmæs.tər/', 'Review flashcards regularly to master new terms.', 'راجع البطاقات بانتظام لإتقان المصطلحات الجديدة.', 'i', 'التعلم والنجاح', 'd'],
  ['meaning', 'معنى', 'n', '/ˈmiː.nɪŋ/', 'Guess the meaning from the surrounding sentence.', 'خمن المعنى من الجملة المحيطة.', 'b', 'تعلم اللغات', 'd'],
  ['measure', 'يقيس / إجراء', 'v', '/ˈmeʒ.ər/', 'Track XP to measure your weekly progress.', 'تابع نقاط XP لقياس تقدمك الأسبوعي.', 'i', 'الهندسة والعمل', 'e'],
  ['medical', 'طبي', 'a', '/ˈmed.ɪ.kəl/', 'Medical terms require accurate spelling.', 'تتطلب المصطلحات الطبية تهجئة دقيقة.', 'i', 'الطب والصحة', 'm'],
  ['meeting', 'اجتماع', 'n', '/ˈmiː.t̬ɪŋ/', 'The team scheduled a quick morning meeting.', 'حدد الفريق اجتماعاً صباحياً سريعاً.', 'b', 'الأعمال والإدارة', 'b'],
  ['memory', 'ذاكرة', 'n', '/ˈmem.ər.i/', 'Spaced repetition strengthens long-term memory.', 'التكرار المتباعد يقوي الذاكرة طويلة المدى.', 'i', 'التعليم والعلم', 'd'],
  ['message', 'رسالة', 'n', '/ˈmes.ɪdʒ/', 'Send a clear message to your teammates.', 'أرسل رسالة واضحة لزملائك.', 'b', 'التواصل اليومي', 'g'],
  ['method', 'طريقة / أسلوب', 'n', '/ˈmeθ.əd/', 'Pick a study method that keeps you motivated.', 'اختر طريقة دراسة تحافظ على حماسك.', 'i', 'التعليم والعمل', 'd'],
  ['milestone', 'محطة إنجاز رئيسية', 'n', '/ˈmaɪl.stoʊn/', 'Reaching 100 mastered words is a milestone.', 'الوصول إلى 100 كلمة متقنة محطة إنجاز رائعة.', 'i', 'الأعمال والنجاح', 'b'],
  ['mistake', 'خطأ', 'n', '/mɪˈsteɪk/', 'Every mistake shows what to review next.', 'كل خطأ يوضح لك ما ينبغي مراجعته لاحقاً.', 'b', 'التعلم والحياة', 'g'],
  ['mitigate', 'يخفف من / يحد من', 'v', '/ˈmɪt̬.ə.ɡeɪt/', 'Backups mitigate the risk of losing data.', 'تحدّ النسخ الاحتياطية من خطر فقدان البيانات.', 'a', 'الإدارة والقانون', 'l'],
  ['modern', 'حديث / عصري', 'a', '/ˈmɑː.dərn/', 'Modern dictionaries support audio playback.', 'تدعم القواميس الحديثة التشغيل الصوتي.', 'b', 'الحياة اليومية', 'g'],
  ['motivation', 'تحفيز / دافع', 'n', '/ˌmoʊ.t̬əˈveɪ.ʃən/', 'Celebrating small wins boosts motivation.', 'الاحتفاء بالإنجازات الصغيرة يعزز الدافعية.', 'i', 'التطوير الذاتي', 'g'],
  ['necessary', 'ضروري', 'a', '/ˈnes.ə.ser.i/', 'Save a backup whenever necessary.', 'احفظ نسخة احتياطية كلما لزم الأمر.', 'i', 'الحياة اليومية', 'g'],
  ['negotiate', 'يتفاوض', 'v', '/nəˈɡoʊ.ʃi.eɪt/', 'Prepare clear numbers before you negotiate.', 'جهز أرقاماً واضحة قبل أن تتفاوض.', 'i', 'الأعمال والقانون', 'b'],
  ['network', 'شبكة / يتواصل مهنياً', 'n', '/ˈnet.wɜːrk/', 'Offline features work without a network.', 'تعمل المزايا المدمجة بدون شبكة.', 'i', 'التقنية والأعمال', 't'],
  ['note', 'ملاحظة / يدوّن', 'n', '/noʊt/', 'Write a brief note next to tricky idioms.', 'اكتب ملاحظة قصيرة بجانب التعبيرات الصعبة.', 'b', 'التعليم والعمل', 'g'],
  ['objective', 'هدف / موضوعي', 'n', '/əbˈdʒek.tɪv/', 'Our main objective is daily fluency.', 'هدفنا الرئيسي هو الطلاقة اليومية.', 'i', 'الأعمال والتعليم', 'b'],
  ['offer', 'عرض / يعرض', 'v', '/ˈɑː.fər/', 'They offered practical advice to newcomers.', 'قدموا نصيحة عملية للمبتدئين.', 'b', 'الحياة والأعمال', 'g'],
  ['opinion', 'رأي', 'n', '/əˈpɪn.jən/', 'Share your opinion in polite English.', 'شارك رأيك بإنجليزية مهذبة.', 'b', 'التواصل اليومي', 'g'],
  ['opportunity', 'فرصة', 'n', '/ˌɑː.pərˈtuː.nə.t̬i/', 'Every conversation is an opportunity to learn.', 'كل محادثة فرصة للتعلم.', 'i', 'النجاح والحياة', 'b'],
  ['organize', 'ينظم / يرتب', 'v', '/ˈɔːr.ɡə.naɪz/', 'Organize your words into themed decks.', 'نظم كلماتك في مجموعات موضوعية.', 'i', 'الإدارة والتعلم', 'g'],
  ['outcome', 'نتيجة / مخرج', 'n', '/ˈaʊt.kʌm/', 'Steady effort guarantees a positive outcome.', 'يضمن الجهد المستمر نتيجة إيجابية.', 'i', 'الأعمال والعمل', 'b'],
  ['paradigm', 'نموذج فكري', 'n', '/ˈper.ə.daɪm/', 'Mobile learning created a new paradigm.', 'أوجد التعلم عبر الجوال نموذجاً تعليمياً جديداً.', 'a', 'الأبحاث والتقنية', 'd'],
  ['partner', 'شريك', 'n', '/ˈpɑːrt.nər/', 'Practice dialogues with a study partner.', 'تدرّب على الحوارات مع شريك دراسة.', 'b', 'الأعمال والحياة', 'b'],
  ['passport', 'جواز سفر', 'n', '/ˈpæs.pɔːrt/', 'Keep your passport in a safe pocket.', 'احتفظ بجواز سفرك في جيب آمن.', 'b', 'السفر والمطارات', 'g'],
  ['patient', 'صبور / مريض', 'a', '/ˈpeɪ.ʃənt/', 'Be patient as your vocabulary grows daily.', 'كن صبوراً بينما تنمو مفرداتك يومياً.', 'i', 'الطب والحياة', 'm'],
  ['pattern', 'نمط / نموذج', 'n', '/ˈpæt̬.ərn/', 'Notice common sentence patterns when reading.', 'لاحظ أنماط الجمل الشائعة أثناء القراءة.', 'i', 'التعليم والتقنية', 'd'],
  ['payment', 'دفعة مالية / سداد', 'n', '/ˈpeɪ.mənt/', 'Verify the payment details on the invoice.', 'تحقق من تفاصيل الدفع في الفاتورة.', 'i', 'المالية والمحاسبة', 'f'],
  ['perform', 'يؤدي / ينفذ', 'v', '/pərˈfɔːrm/', 'Short warm-ups help you perform better.', 'تساعدك التهيئة القصيرة على الأداء بشكل أفضل.', 'i', 'العمل والحياة', 'g'],
  ['plan', 'خطة / يخطط', 'n', '/plæn/', 'Stick to your weekly study plan.', 'التزم بخطة دراستك الأسبوعية.', 'b', 'الحياة والعمل', 'g'],
  ['policy', 'سياسة / لائحة', 'n', '/ˈpɑː.lə.si/', 'Read the privacy policy before signing.', 'اقرأ سياسة الخصوصية قبل التوقيع.', 'i', 'القانون والإدارة', 'l'],
  ['possible', 'ممكن', 'a', '/ˈpɑː.sə.bəl/', 'Speaking confidently is possible with practice.', 'التحدث بثقة ممكن مع الممارسة.', 'b', 'الحياة اليومية', 'g'],
  ['practice', 'يتمرن / ممارسة', 'n', '/ˈpræk.tɪs/', 'Consistent practice turns knowledge into skill.', 'الممارسة المنتظمة تحوّل المعرفة إلى مهارة.', 'b', 'التعليم والحياة', 'g'],
  ['prepare', 'يحضّر / يجهّز', 'v', '/prɪˈper/', 'Prepare three sentences using today’s words.', 'جهز ثلاث جمل باستخدام كلمات اليوم.', 'b', 'الحياة والعمل', 'g'],
  ['prescription', 'وصفة طبية', 'n', '/prɪˈskrɪp.ʃən/', 'Take this prescription to the pharmacy.', 'خذ هذه الوصفة الطبية إلى الصيدلية.', 'i', 'الطب والصحة', 'm'],
  ['presentation', 'عرض تقديمي', 'n', '/ˌprez.ənˈteɪ.ʃən/', 'Rehearse your presentation twice aloud.', 'تدرّب على عرضك التقديمي مرتين بصوت عالٍ.', 'i', 'الأعمال والتعليم', 'b'],
  ['priority', 'أولوية', 'n', '/praɪˈɔːr.ə.t̬i/', 'Reviewing weak words should be top priority.', 'ينبغي أن تكون مراجعة الكلمات الصعبة أولوية قصوى.', 'i', 'الإدارة والحياة', 'b'],
  ['problem', 'مشكلة', 'n', '/ˈprɑː.bləm/', 'Break every big problem into small steps.', 'قسّم كل مشكلة كبيرة إلى خطوات صغيرة.', 'b', 'الحياة اليومية', 'g'],
  ['process', 'عملية / يعالج', 'n', '/ˈprɑː.ses/', 'Learning a language is a gradual process.', 'تعلم اللغة عملية تدريجية.', 'i', 'العمل والتقنية', 't'],
  ['productive', 'مُنتج / مثمر', 'a', '/prəˈdʌk.tɪv/', 'We had a very productive study session.', 'كانت لدينا جلسة دراسة مثمرة جداً.', 'i', 'الأعمال والإنتاجية', 'b'],
  ['profit', 'ربح', 'n', '/ˈprɑː.fɪt/', 'Careful budgeting increased annual profit.', 'زادت الميزانية الدقيقة الأرباح السنوية.', 'i', 'المالية والمحاسبة', 'f'],
  ['progress', 'تقدم', 'n', '/ˈprɑː.ɡres/', 'Celebrate steady progress every week.', 'احتفِ بالتقدم المستمر كل أسبوع.', 'b', 'التعليم والحياة', 'g'],
  ['project', 'مشروع', 'n', '/ˈprɑː.dʒekt/', 'She led an international software project.', 'قادت مشروع برمجيات دولياً.', 'b', 'الأعمال والهندسة', 'b'],
  ['promise', 'وعد / يعد', 'n', '/ˈprɑː.mɪs/', 'Keep your promise to study ten minutes daily.', 'حافظ على وعدك بدراسة عشر دقائق يومياً.', 'b', 'الحياة اليومية', 'g'],
  ['pronounce', 'ينطق', 'v', '/prəˈnaʊns/', 'Listen carefully to pronounce the vowel clearly.', 'استمع بعناية لتنطق حرف العلة بوضوح.', 'i', 'تعلم اللغات', 'd'],
  ['protect', 'يحمي', 'v', '/prəˈtekt/', 'Cloud sync helps protect your saved words.', 'تساعد المزامنة السحابية في حماية كلماتك المحفوظة.', 'b', 'الحياة والتقنية', 'g'],
  ['provide', 'يزوّد / يوفر', 'v', '/prəˈvaɪd/', 'Examples provide helpful context.', 'توفر الأمثلة سياقاً مفيداً.', 'i', 'العمل والحياة', 'g'],
  ['purpose', 'غرض / هدف', 'n', '/ˈpɜːr.pəs/', 'Every exercise has a clear learning purpose.', 'لكل تمرين هدف تعليمي واضح.', 'i', 'الحياة والعمل', 'g'],
  ['quality', 'جودة', 'n', '/ˈkwɑː.lə.t̬i/', 'Focus on quality over quantity.', 'ركز على الجودة قبل الكمية.', 'i', 'الهندسة والأعمال', 'e'],
  ['quarter', 'ربع سنوي / ربع', 'n', '/ˈkwɔːr.tər/', 'Sales grew strongly in the second quarter.', 'نمت المبيعات بقوة في الربع الثاني.', 'i', 'المالية والأعمال', 'f'],
  ['question', 'سؤال', 'n', '/ˈkwes.tʃən/', 'Ask a question whenever something is unclear.', 'اسأل سؤالاً كلما كان هناك شيء غير واضح.', 'b', 'الحياة والتعليم', 'g'],
  ['quick', 'سريع', 'a', '/kwɪk/', 'Take a quick five-minute review.', 'قم بمراجعة سريعة لمدة خمس دقائق.', 'b', 'الحياة اليومية', 'g'],
  ['quiet', 'هادئ', 'a', '/ˈkwaɪ.ət/', 'Find a quiet corner to practice speaking.', 'ابحث عن ركن هادئ للتدرب على التحدث.', 'b', 'الحياة اليومية', 'g'],
  ['read', 'يقرأ', 'v', '/riːd/', 'Read aloud to train both eyes and ears.', 'اقرأ بصوت عالٍ لتدريب العين والأذن معاً.', 'b', 'التعليم والحياة', 'g'],
  ['realize', 'يدرك / يحقق', 'v', '/ˈriː.ə.laɪz/', 'Soon you will realize how much you know.', 'ستدرك قريباً كم تعلمت.', 'i', 'الحياة اليومية', 'g'],
  ['reason', 'سبب', 'n', '/ˈriː.zən/', 'Remember your main reason for learning.', 'تذكر سببك الرئيسي للتعلم.', 'b', 'الحياة اليومية', 'g'],
  ['recognize', 'يتعرف على / يدرك', 'v', '/ˈrek.əɡ.naɪz/', 'You will recognize these phrases in movies.', 'ستتعرف على هذه العبارات في الأفلام.', 'i', 'التعلم والحياة', 'g'],
  ['recommend', 'يوصي بـ / ينصح', 'v', '/ˌrek.əˈmend/', 'I recommend reviewing flashcards every evening.', 'أوصي بمراجعة البطاقات كل مساء.', 'i', 'الحياة والعمل', 'g'],
  ['record', 'سجل / يسجّل', 'n', '/ˈrek.ərd/', 'Keep a clear record of your completed sessions.', 'احتفظ بسجل واضح لجلساتك المكتملة.', 'i', 'العمل والتقنية', 'g'],
  ['reduce', 'يقلل / يخفض', 'v', '/rɪˈduːs/', 'Good habits reduce exam anxiety.', 'تقلل العادات الجيدة قلق الامتحان.', 'i', 'الحياة والعمل', 'g'],
  ['reliable', 'موثوق / يُعتمد عليه', 'a', '/rɪˈlaɪ.ə.bəl/', 'Offline mode keeps the dictionary reliable.', 'يبقي وضع عدم الاتصال القاموس موثوقاً.', 'i', 'التقنية والعمل', 't'],
  ['remember', 'يتذكر', 'v', '/rɪˈmem.bər/', 'Use vivid sentences to remember words faster.', 'استخدم جملاً معبرة لتتذكر الكلمات أسرع.', 'b', 'التعليم والحياة', 'g'],
  ['repair', 'يصلح / إصلاح', 'v', '/rɪˈper/', 'The technician will repair the network router.', 'سيصلح الفني جهاز توجيه الشبكة.', 'i', 'الهندسة والحياة', 'e'],
  ['repeat', 'يكرر / يعيد', 'v', '/rɪˈpiːt/', 'Repeat unfamiliar words until they feel natural.', 'كرر الكلمات غير المألوفة حتى تصبح طبيعية.', 'b', 'التعليم والحياة', 'g'],
  ['report', 'تقرير / يبلغ', 'n', '/rɪˈpɔːrt/', 'Submit the weekly progress report on Thursday.', 'قدّم تقرير التقدم الأسبوعي يوم الخميس.', 'b', 'الأعمال والإدارة', 'b'],
  ['request', 'طلب / يطلب', 'n', '/rɪˈkwest/', 'Your request has been saved successfully.', 'تم حفظ طلبك بنجاح.', 'i', 'العمل والتقنية', 'g'],
  ['require', 'يتطلب / يستلزم', 'v', '/rɪˈkwaɪr/', 'Complex topics require patient reading.', 'تتطلب الموضوعات المعقدة قراءة متأنية.', 'i', 'العمل والقانون', 'l'],
  ['research', 'بحث علمي / يبحث', 'n', '/rɪˈsɜːrtʃ/', 'Research supports active spaced recall.', 'تدعم الأبحاث الاسترجاع النشط المتباعد.', 'i', 'التعليم والبحث', 'd'],
  ['resilient', 'مرن وقادر على التعافي', 'a', '/rɪˈzɪl.jənt/', 'Resilient learners bounce back from mistakes.', 'المتعلمون المرنون ينهضون بسرعة بعد الأخطاء.', 'a', 'التطوير المتقدم', 'g'],
  ['resource', 'مورد / مصدر', 'n', '/ˈriː.sɔːrs/', 'This built-in dictionary is a handy resource.', 'هذا القاموس المدمج مصدر عملي.', 'i', 'التعليم والعمل', 'd'],
  ['respect', 'احترام / يحترم', 'n', '/rɪˈspekt/', 'Mutual respect strengthens teamwork.', 'الاحترام المتبادل يقوي العمل الجماعي.', 'b', 'الحياة الاجتماعية', 'g'],
  ['response', 'رد / استجابة', 'n', '/rɪˈspɑːns/', 'Thank you for your prompt response.', 'شكراً لردك السريع.', 'i', 'العمل والتواصل', 'b'],
  ['responsibility', 'مسؤولية', 'n', '/rɪˌspɑːn.səˈbɪl.ə.t̬i/', 'Taking responsibility builds trust.', 'تحمل المسؤولية يبني الثقة.', 'i', 'الأعمال والقانون', 'b'],
  ['result', 'نتيجة', 'n', '/rɪˈzʌlt/', 'Check your quiz result at the end.', 'تحقق من نتيجة اختبارك في النهاية.', 'b', 'التعليم والحياة', 'g'],
  ['revenue', 'إيرادات / عائدات', 'n', '/ˈrev.ə.nuː/', 'Annual revenue increased after launching online.', 'ارتفعت الإيرادات السنوية بعد الإطلاق عبر الإنترنت.', 'a', 'المالية والمحاسبة', 'f'],
  ['review', 'مراجعة / يراجع', 'n', '/rɪˈvjuː/', 'Evening review locks words into memory.', 'المراجعة المسائية تثبت الكلمات في الذاكرة.', 'b', 'التعليم والحياة', 'd'],
  ['risk', 'مخاطرة / خطر', 'n', '/rɪsk/', 'Identify every potential risk before starting.', 'حدد كل خطر محتمل قبل البدء.', 'i', 'المالية والقانون', 'f'],
  ['routine', 'روتين يومي', 'n', '/ruːˈtiːn/', 'A simple study routine saves willpower.', 'الروتين الدراسي البسيط يوفر الإرادة.', 'i', 'الحياة اليومية', 'g'],
  ['run', 'يركض / يدير / يشغّل', 'v', '/rʌn/', 'I run for twenty minutes every morning.', 'أركض لمدة عشرين دقيقة كل صباح.', 'b', 'الحياة اليومية', 'g'],
  ['safety', 'سلامة / أمان', 'n', '/ˈseɪf.t̬i/', 'Safety rules protect everyone at work.', 'قواعد السلامة تحمي الجميع في العمل.', 'b', 'الهندسة والصحة', 'e'],
  ['save', 'يحفظ / يدخر', 'v', '/seɪv/', 'Save unfamiliar words directly to your list.', 'احفظ الكلمات غير المألوفة مباشرة في قائمتك.', 'b', 'الحياة والتقنية', 'g'],
  ['scalable', 'قابل للتوسع', 'a', '/ˈskeɪ.lə.bəl/', 'They built a scalable cloud architecture.', 'بنوا بنية سحابية قابلة للتوسع.', 'a', 'التقنية والبرمجة', 't'],
  ['schedule', 'جدول مواعيد / يجدول', 'n', '/ˈskedʒ.uːl/', 'Schedule daily reminders at your best hour.', 'جدول تنبيهات يومية في أنسب ساعة لك.', 'i', 'الأعمال والوقت', 'b'],
  ['search', 'بحث / يبحث', 'v', '/sɜːrtʃ/', 'Search by English or Arabic meaning.', 'ابحث بالكلمة الإنجليزية أو المعنى العربي.', 'b', 'التقنية والحياة', 'g'],
  ['security', 'أمن / حماية', 'n', '/səˈkjʊr.ə.t̬i/', 'Cloud security keeps accounts private.', 'يحافظ الأمن السحابي على خصوصية الحسابات.', 'i', 'التقنية والقانون', 't'],
  ['sentence', 'جملة', 'n', '/ˈsen.təns/', 'Write one original sentence for each word.', 'اكتب جملة أصلية واحدة لكل كلمة.', 'b', 'تعلم اللغات', 'd'],
  ['service', 'خدمة', 'n', '/ˈsɜːr.vɪs/', 'Excellent customer service builds loyalty.', 'خدمة العملاء الممتازة تبني الولاء.', 'b', 'الأعمال والحياة', 'b'],
  ['share', 'يشارك / حصة', 'v', '/ʃer/', 'Share useful expressions with classmates.', 'شارك التعبيرات المفيدة مع زملاء الدراسة.', 'b', 'التواصل والحياة', 'g'],
  ['simple', 'بسيط', 'a', '/ˈsɪm.pəl/', 'Start with simple sentences before complex ones.', 'ابدأ بجمل بسيطة قبل الجمل المعقدة.', 'b', 'الحياة اليومية', 'g'],
  ['skill', 'مهارة', 'n', '/skɪl/', 'Listening is an essential communication skill.', 'الاستماع مهارة تواصل أساسية.', 'b', 'التطوير والعمل', 'g'],
  ['solution', 'حل', 'n', '/səˈluː.ʃən/', 'Look for a practical solution.', 'ابحث عن حل عملي.', 'i', 'العمل والهندسة', 'g'],
  ['solve', 'يحل (مشكلة)', 'v', '/sɑːlv/', 'Practice helps solve listening challenges.', 'تساعد الممارسة في حل تحديات الاستماع.', 'b', 'الحياة والعمل', 'g'],
  ['speak', 'يتحدث', 'v', '/spiːk/', 'Speak aloud whenever you practice cards.', 'تحدث بصوت عالٍ كلما تدربت على البطاقات.', 'b', 'التواصل والحياة', 'g'],
  ['special', 'خاص / مميز', 'a', '/ˈspeʃ.əl/', 'Celebrate every special milestone.', 'احتفِ بكل إنجاز مميز.', 'b', 'الحياة اليومية', 'g'],
  ['stakeholder', 'صاحب مصلحة / شريك معني', 'n', '/ˈsteɪkˌhoʊl.dər/', 'Keep every stakeholder updated on milestones.', 'أبقِ كل شريك معني مطّلعاً على الإنجازات.', 'i', 'الأعمال والإدارة', 'b'],
  ['start', 'يبدأ / بداية', 'v', '/stɑːrt/', 'Start with five minutes today.', 'ابدأ بخمس دقائق اليوم.', 'b', 'الحياة اليومية', 'g'],
  ['strategy', 'استراتيجية / خطة', 'n', '/ˈstræt̬.ə.dʒi/', 'Spaced review is a smart memory strategy.', 'المراجعة المتباعدة استراتيجية ذكية للذاكرة.', 'i', 'الأعمال والتعلم', 'b'],
  ['streamline', 'يبسّط ويسرّع', 'v', '/ˈstriːm.laɪn/', 'Good tools streamline daily workflows.', 'تُبسّط الأدوات الجيدة سير العمل اليومي.', 'a', 'الأعمال والإدارة', 'b'],
  ['strength', 'قوة', 'n', '/streŋθ/', 'Consistency is a quiet strength.', 'الاستمرارية قوة هادئة.', 'i', 'التطوير والعمل', 'g'],
  ['structure', 'بنية / هيكل', 'n', '/ˈstrʌk.tʃər/', 'Learn basic sentence structure early.', 'تعلّم بنية الجملة الأساسية باكراً.', 'i', 'التعليم والهندسة', 'e'],
  ['study', 'يدرس / دراسة', 'v', '/ˈstʌd.i/', 'Study a few new cards each morning.', 'ادرس بضع بطاقات جديدة كل صباح.', 'b', 'التعليم والدراسة', 'd'],
  ['success', 'نجاح', 'n', '/səkˈses/', 'Small daily steps lead to lasting success.', 'الخطوات اليومية الصغيرة تقود إلى نجاح دائم.', 'b', 'النجاح والحياة', 'g'],
  ['suggest', 'يقترح', 'v', '/səɡˈdʒest/', 'Can you suggest a natural phrasing?', 'هل يمكنك اقتراح صياغة طبيعية؟', 'i', 'التواصل والعمل', 'g'],
  ['summary', 'ملخص', 'n', '/ˈsʌm.ər.i/', 'Review the round summary at the end.', 'راجع ملخص الجولة في النهاية.', 'i', 'التعليم والعمل', 'd'],
  ['support', 'يدعم / دعم', 'v', '/səˈpɔːrt/', 'Clear examples support faster understanding.', 'تدعم الأمثلة الواضحة الفهم الأسرع.', 'b', 'الحياة والعمل', 'g'],
  ['sustainable', 'مستدام', 'a', '/səˈsteɪ.nə.bəl/', 'Build a sustainable daily learning rhythm.', 'ابنِ إيقاع تعلم يومي مستدام.', 'a', 'البيئة والأعمال', 'e'],
  ['symptom', 'عَرَض مرضي', 'n', '/ˈsɪmp.təm/', 'Describe every symptom to your doctor.', 'صف كل عرض مرضي لطبيبك.', 'b', 'الطب والصحة', 'm'],
  ['system', 'نظام', 'n', '/ˈsɪs.təm/', 'A good review system prevents forgetting.', 'يمنع نظام المراجعة الجيد النسيان.', 'i', 'التقنية والإدارة', 't'],
  ['target', 'هدف', 'n', '/ˈtɑːr.ɡət/', 'Set a target of ten words per day.', 'ضع هدفاً بعشر كلمات في اليوم.', 'i', 'الأعمال والتعلم', 'b'],
  ['task', 'مهمة', 'n', '/tæsk/', 'Finish one short task before checking messages.', 'أنهِ مهمة قصيرة قبل تفقد الرسائل.', 'b', 'العمل والحياة', 'g'],
  ['team', 'فريق', 'n', '/tiːm/', 'Our team communicates clearly every day.', 'يتواصل فريقنا بوضوح كل يوم.', 'b', 'الأعمال والعمل', 'b'],
  ['technology', 'تكنولوجيا / تقنية', 'n', '/tekˈnɑː.lə.dʒi/', 'Technology makes self-learning accessible anywhere.', 'تجعل التقنية التعلم الذاتي متاحاً في أي مكان.', 'b', 'التقنية والبرمجة', 't'],
  ['time', 'وقت', 'n', '/taɪm/', 'Protect ten minutes of quiet study time.', 'خصص عشر دقائق من وقت الدراسة الهادئ.', 'b', 'الحياة اليومية', 'g'],
  ['topic', 'موضوع', 'n', '/ˈtɑː.pɪk/', 'Choose a topic you enjoy reading about.', 'اختر موضوعاً تستمتع بالقراءة عنه.', 'b', 'التعليم والحوار', 'd'],
  ['translate', 'يترجم', 'v', '/trænsˈleɪt/', 'Translate ideas naturally rather than word for word.', 'ترجم الأفكار بشكل طبيعي لا كلمة بكلمة.', 'i', 'تعلم اللغات', 'd'],
  ['travel', 'يسافر / سفر', 'v', '/ˈtræv.əl/', 'Useful phrases help whenever you travel.', 'تساعدك العبارات المفيدة كلما سافرت.', 'b', 'السفر والمواصلات', 'g'],
  ['trust', 'ثقة / يثق', 'n', '/trʌst/', 'Reliability builds lasting trust.', 'الموثوقية تبني ثقة دائمة.', 'b', 'الحياة والأعمال', 'g'],
  ['understand', 'يفهم', 'v', '/ˌʌn.dərˈstænd/', 'Listen twice to understand every detail.', 'استمع مرتين لتفهم كل تفصيل.', 'b', 'التعليم والحياة', 'g'],
  ['update', 'تحديث / يحدّث', 'v', '/ʌpˈdeɪt/', 'Update your list with newly discovered terms.', 'حدّث قائمتك بالمصطلحات المكتشفة حديثاً.', 'i', 'التقنية والعمل', 't'],
  ['useful', 'مفيد', 'a', '/ˈjuːs.fəl/', 'Save useful expressions for daily conversation.', 'احفظ التعبيرات المفيدة للمحادثة اليومية.', 'b', 'الحياة اليومية', 'g'],
  ['value', 'قيمة / يقدّر', 'n', '/ˈvæl.juː/', 'Real-life examples add immense value.', 'تضيف الأمثلة الواقعية قيمة هائلة.', 'i', 'المال والأعمال', 'f'],
  ['verify', 'يتحقق من', 'v', '/ˈver.ə.faɪ/', 'Always verify numbers before sending reports.', 'تحقق دائماً من الأرقام قبل إرسال التقارير.', 'i', 'القانون والتقنية', 'l'],
  ['vocabulary', 'مفردات اللغة', 'n', '/voʊˈkæb.jə.ler.i/', 'Reading builds rich vocabulary effortlessly.', 'تبني القراءة مفردات غنية بسلاسة.', 'i', 'تعلم اللغات', 'd'],
  ['voice', 'صوت', 'n', '/vɔɪs/', 'Choose your preferred English voice.', 'اختر الصوت الإنجليزي المفضل لديك.', 'b', 'الحياة والتواصل', 'g'],
  ['water', 'ماء', 'n', '/ˈwɑː.t̬ər/', 'Drink clean water throughout the day.', 'اشرب ماءً نقياً طوال اليوم.', 'b', 'الحياة اليومية', 'g'],
  ['work', 'عمل / يعمل', 'n', '/wɜːrk/', 'Consistent work brings steady rewards.', 'يجلب العمل المنتظم نتائج مستمرة.', 'b', 'الحياة والعمل', 'g'],
  ['write', 'يكتب', 'v', '/raɪt/', 'Write one short paragraph using new words.', 'اكتب فقرة قصيرة باستخدام كلمات جديدة.', 'b', 'التعليم والحياة', 'g'],
];

const UK_SPELLING_OVERRIDES: Record<string, string> = {
  color: 'colour',
  favor: 'favour',
  favorite: 'favourite',
  flavor: 'flavour',
  honor: 'honour',
  humor: 'humour',
  labor: 'labour',
  neighbor: 'neighbour',
  rumor: 'rumour',
  behavior: 'behaviour',
  center: 'centre',
  meter: 'metre',
  theater: 'theatre',
  fiber: 'fibre',
  analyze: 'analyse',
  organize: 'organise',
  realize: 'realise',
  recognize: 'recognise',
  apologize: 'apologise',
  criticize: 'criticise',
  emphasize: 'emphasise',
  memorize: 'memorise',
  summarize: 'summarise',
  defense: 'defence',
  offense: 'offence',
  license: 'licence',
  practice: 'practise',
  program: 'programme',
  catalog: 'catalogue',
  dialog: 'dialogue',
  check: 'cheque',
  traveler: 'traveller',
  traveling: 'travelling',
  traveled: 'travelled',
  canceled: 'cancelled',
  jewelry: 'jewellery',
  gray: 'grey',
  tire: 'tyre',
  skillful: 'skilful',
};

function preserveCase(source: string, targetLower: string): string {
  if (!source) return targetLower;
  if (source === source.toUpperCase()) return targetLower.toUpperCase();
  if (source[0] === source[0].toUpperCase()) {
    return targetLower.charAt(0).toUpperCase() + targetLower.slice(1);
  }
  return targetLower;
}

export function buildDualDialectInfoClient(word: string, basePhonetic?: string): {
  phonetic: string;
  phoneticUs: string;
  phoneticUk: string;
  spellingUk?: string;
} {
  const cleanUs = (basePhonetic || `/${word.toLowerCase()}/`).trim();
  const body = cleanUs.replace(/^\/+|\/+$/g, '');
  let ukBody = body
    .replace(/t̬/g, 't')
    .replace(/oʊ/g, 'əʊ')
    .replace(/ɜːr/g, 'ɜː')
    .replace(/ɑːr/g, 'ɑː')
    .replace(/ɔːr/g, 'ɔː')
    .replace(/ɪr/g, 'ɪə')
    .replace(/er/g, 'eə')
    .replace(/ʊr/g, 'ʊə')
    .replace(/ər/g, 'ə')
    .replace(/r(?=[bcdfghjklmnpqrstvwxzʃθðŋʒdʒtʃ]|$)/g, '');

  if (/\b(?:can't|ask|fast|last|past|pass|class|glass|grass|half|path|dance|chance|answer|example)\b/i.test(word)) {
    ukBody = ukBody.replace(/æ/g, 'ɑː');
  }

  const lower = word.trim().toLowerCase();
  const ukOverride = UK_SPELLING_OVERRIDES[lower];
  const spellingUk = ukOverride ? preserveCase(word.trim(), ukOverride) : undefined;

  return {
    phonetic: cleanUs,
    phoneticUs: cleanUs,
    phoneticUk: `/${ukBody || body}/`,
    ...(spellingUk && spellingUk.toLowerCase() !== lower ? { spellingUk } : {}),
  };
}

function expandTuple(tuple: CompactDictTuple): BuiltInDictionaryEntry {
  const [word, arabicMeaning, posCode, phonetic, exampleEn, exampleAr, levelCode, category, specCode] = tuple;
  const dialect = buildDualDialectInfoClient(word, phonetic);
  return {
    word,
    arabicMeaning,
    partOfSpeech: POS_MAP[posCode] || 'other',
    phonetic: dialect.phonetic,
    phoneticUs: dialect.phoneticUs,
    phoneticUk: dialect.phoneticUk,
    ...(dialect.spellingUk ? { spellingUk: dialect.spellingUk } : {}),
    exampleEn,
    exampleAr,
    level: LEVEL_MAP[levelCode] || 'beginner',
    category,
    specialty: SPECIALTY_MAP[specCode] || 'general',
    isBuiltIn: true,
  };
}

const OFFLINE_CACHE_KEY = 'mufradat_offline_dict_cache_v1';
const OFFLINE_DICT_IDB_NAME = 'english_card_offline_db';
const OFFLINE_DICT_IDB_VERSION = 1;
const OFFLINE_DICT_IDB_STORE = 'dictionary_entries';
const OFFLINE_DICT_IDB_BASE_KEY = 'base_dictionary_v1';
const OFFLINE_DICT_IDB_EXTRA_KEY = 'extra_dictionary_v1';
const OFFLINE_DICT_CACHE_STORAGE = 'english-card-dictionary-v1';
const OFFLINE_DICT_CACHE_URL = '/__offline_dictionary_v1__.json';

let cachedEntries: BuiltInDictionaryEntry[] | null = null;
let cachedMapLower: Map<string, BuiltInDictionaryEntry> | null = null;
let builtInCoreKeysLower: Set<string> = new Set();
let ensureCachePromise: Promise<{ totalEntries: number; persistedToIdb: boolean }> | null = null;

function openOfflineDictionaryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(OFFLINE_DICT_IDB_NAME, OFFLINE_DICT_IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(OFFLINE_DICT_IDB_STORE)) {
          db.createObjectStore(OFFLINE_DICT_IDB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readFromIdb<T>(db: IDBDatabase, key: string): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(OFFLINE_DICT_IDB_STORE, 'readonly');
      const store = tx.objectStore(OFFLINE_DICT_IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeToIdb(db: IDBDatabase, key: string, value: unknown): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(OFFLINE_DICT_IDB_STORE, 'readwrite');
      const store = tx.objectStore(OFFLINE_DICT_IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function normalizeExtraEntries(
  parsed: Array<Partial<BuiltInDictionaryEntry>>
): BuiltInDictionaryEntry[] {
  const result: BuiltInDictionaryEntry[] = [];
  for (const item of parsed) {
    const w = typeof item.word === 'string' ? item.word.trim() : '';
    const ar = typeof item.arabicMeaning === 'string' ? item.arabicMeaning.trim() : '';
    if (!w || !ar) continue;
    const lower = w.toLowerCase();
    result.push({
      word: w,
      arabicMeaning: ar,
      partOfSpeech: item.partOfSpeech || 'other',
      phonetic: item.phonetic || `/${lower}/`,
      phoneticUs: item.phoneticUs || item.phonetic || `/${lower}/`,
      phoneticUk: item.phoneticUk || item.phonetic || `/${lower}/`,
      ...(item.spellingUk ? { spellingUk: item.spellingUk } : {}),
      exampleEn: item.exampleEn || '',
      exampleAr: item.exampleAr || '',
      level: item.level || 'intermediate',
      category: item.category || 'مفردات مضافة',
      specialty: item.specialty || 'general',
      isBuiltIn: true,
    });
  }
  return result;
}

function buildBaseEntries(): BuiltInDictionaryEntry[] {
  const byLower = new Map<string, BuiltInDictionaryEntry>();
  const allTuples: CompactDictTuple[] = [
    ...CORE_OFFLINE_TUPLES,
    ...SPECIALTY_OFFLINE_TUPLES,
    ...EXTRA_OFFLINE_TUPLES_PART1,
    ...EXTRA_OFFLINE_TUPLES_PART2,
    ...EXTRA_OFFLINE_TUPLES_PART3,
    ...EXTRA_OFFLINE_TUPLES_PART4,
    ...EXTRA_OFFLINE_TUPLES_PART5,
  ];
  for (const tuple of allTuples) {
    const expanded = expandTuple(tuple);
    const key = expanded.word.toLowerCase();
    if (!byLower.has(key)) {
      byLower.set(key, expanded);
    }
  }
  builtInCoreKeysLower = new Set(byLower.keys());
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(OFFLINE_CACHE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Array<Partial<BuiltInDictionaryEntry>>;
      if (Array.isArray(parsed)) {
        for (const entry of normalizeExtraEntries(parsed)) {
          const lower = entry.word.toLowerCase();
          if (!byLower.has(lower)) {
            byLower.set(lower, entry);
          }
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return Array.from(byLower.values());
}

async function persistExtraEntriesToIdb(entries: BuiltInDictionaryEntry[]): Promise<void> {
  const idb = await openOfflineDictionaryDb();
  if (!idb) return;
  try {
    await writeToIdb(idb, OFFLINE_DICT_IDB_EXTRA_KEY, entries);
  } finally {
    idb.close();
  }
}

export async function ensureOfflineDictionaryCached(): Promise<{
  totalEntries: number;
  persistedToIdb: boolean;
}> {
  if (ensureCachePromise) {
    return ensureCachePromise;
  }
  ensureCachePromise = (async () => {
    const current = getAllBuiltInDictionaryWords();
    let persistedToIdb = false;

    const idb = await openOfflineDictionaryDb();
    if (idb) {
      try {
        const storedExtra = await readFromIdb<Array<Partial<BuiltInDictionaryEntry>>>(
          idb,
          OFFLINE_DICT_IDB_EXTRA_KEY
        );
        if (Array.isArray(storedExtra) && storedExtra.length > 0 && cachedMapLower) {
          for (const entry of normalizeExtraEntries(storedExtra)) {
            const lower = entry.word.toLowerCase();
            if (!cachedMapLower.has(lower)) {
              current.push(entry);
              cachedMapLower.set(lower, entry);
            }
          }
        }

        const baseEntries = current.filter((e) => builtInCoreKeysLower.has(e.word.toLowerCase()));
        const existingBase = await readFromIdb<{ count?: number; version?: number }>(
          idb,
          OFFLINE_DICT_IDB_BASE_KEY
        );
        if (!existingBase || existingBase.version !== 1 || existingBase.count !== baseEntries.length) {
          persistedToIdb = await writeToIdb(idb, OFFLINE_DICT_IDB_BASE_KEY, {
            version: 1,
            count: baseEntries.length,
            updatedAt: Date.now(),
            entries: baseEntries,
          });
        } else {
          persistedToIdb = true;
        }
      } catch {
        persistedToIdb = false;
      } finally {
        idb.close();
      }
    }

    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(OFFLINE_DICT_CACHE_STORAGE);
        const existingResp = await cache.match(OFFLINE_DICT_CACHE_URL);
        if (!existingResp) {
          const payload = JSON.stringify({
            version: 1,
            count: current.length,
            updatedAt: Date.now(),
            entries: current,
          });
          await cache.put(
            OFFLINE_DICT_CACHE_URL,
            new Response(payload, {
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            })
          );
        }
      } catch {
        // ignore Cache Storage quota/sandbox restrictions
      }
    }

    return {
      totalEntries: current.length,
      persistedToIdb,
    };
  })();

  return ensureCachePromise;
}

export function mergeRemoteDictionaryIntoOfflineCache(
  entries: Array<ExtractedWordCandidate & { category?: string; specialty?: DictionarySpecialty }>
): void {
  if (!entries.length) return;
  const current = getAllBuiltInDictionaryWords();
  const seen = new Set(current.map((e) => e.word.toLowerCase()));
  let added = false;
  for (const item of entries) {
    const cleanWord = item.word.trim();
    const cleanAr = item.arabicMeaning?.trim();
    const lower = cleanWord.toLowerCase();
    if (!lower || !cleanAr || seen.has(lower)) continue;
    seen.add(lower);
    const expanded: BuiltInDictionaryEntry = {
      ...item,
      word: cleanWord,
      arabicMeaning: cleanAr,
      category: item.category || 'مفردات مضافة',
      specialty: item.specialty || 'general',
      isBuiltIn: true,
    };
    current.push(expanded);
    cachedMapLower?.set(lower, expanded);
    added = true;
  }
  if (added) {
    const remoteOnly = current.filter((e) => !builtInCoreKeysLower.has(e.word.toLowerCase()));
    try {
      localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(remoteOnly.slice(-600)));
    } catch {
      // ignore quota limits
    }
    void persistExtraEntriesToIdb(remoteOnly.slice(-1500));
  }
}

export function getAllBuiltInDictionaryWords(): BuiltInDictionaryEntry[] {
  if (!cachedEntries) {
    const built = buildBaseEntries();
    cachedEntries = built;
    cachedMapLower = new Map(built.map((entry) => [entry.word.toLowerCase(), entry]));
    if (typeof window !== 'undefined') {
      void ensureOfflineDictionaryCached();
    }
    return built;
  }
  return cachedEntries;
}

const IRREGULAR_LEMMAS: Record<string, string> = {
  took: 'take', taken: 'take',
  went: 'go', gone: 'go',
  ate: 'eat', eaten: 'eat',
  bought: 'buy',
  brought: 'bring',
  caught: 'catch',
  chose: 'choose', chosen: 'choose',
  came: 'come',
  did: 'do', done: 'do',
  drank: 'drink', drunk: 'drink',
  drove: 'drive', driven: 'drive',
  fell: 'fall', fallen: 'fall',
  felt: 'feel',
  fought: 'fight',
  found: 'find',
  flew: 'fly', flown: 'fly',
  forgot: 'forget', forgotten: 'forget',
  forgave: 'forgive', forgiven: 'forgive',
  froze: 'freeze', frozen: 'freeze',
  got: 'get', gotten: 'get',
  gave: 'give', given: 'give',
  grew: 'grow', grown: 'grow',
  had: 'have', has: 'have',
  heard: 'hear',
  held: 'hold',
  kept: 'keep',
  knew: 'know', known: 'know',
  laid: 'lay',
  led: 'lead',
  left: 'leave',
  lent: 'lend',
  lost: 'lose',
  made: 'make',
  meant: 'mean',
  met: 'meet',
  paid: 'pay',
  ran: 'run',
  rang: 'ring', rung: 'ring',
  rose: 'rise', risen: 'rise',
  said: 'say',
  saw: 'see', seen: 'see',
  sold: 'sell',
  sent: 'send',
  shook: 'shake', shaken: 'shake',
  shot: 'shoot',
  shown: 'show',
  sang: 'sing', sung: 'sing',
  sat: 'sit',
  slept: 'sleep',
  spoke: 'speak', spoken: 'speak',
  spent: 'spend',
  stood: 'stand',
  stole: 'steal', stolen: 'steal',
  swam: 'swim', swum: 'swim',
  taught: 'teach',
  thought: 'think',
  threw: 'throw', thrown: 'throw',
  told: 'tell',
  understood: 'understand',
  woke: 'wake', woken: 'wake',
  wore: 'wear', worn: 'wear',
  won: 'win',
  wrote: 'write', written: 'write',
  children: 'child',
  men: 'man',
  women: 'woman',
  feet: 'foot',
  teeth: 'tooth',
  mice: 'mouse',
  geese: 'goose',
  better: 'good', best: 'good',
  worse: 'bad', worst: 'bad',
  are: 'be', am: 'be', is: 'be', was: 'be', were: 'be', been: 'be',
};

function getCandidateLemmas(wordLower: string): string[] {
  const candidates: string[] = [wordLower];
  const push = (...words: string[]) => {
    for (const w of words) {
      if (w && !candidates.includes(w)) candidates.push(w);
    }
  };

  const irregular = IRREGULAR_LEMMAS[wordLower];
  if (irregular) push(irregular);

  if (wordLower.endsWith('ies') && wordLower.length > 4) push(`${wordLower.slice(0, -3)}y`);
  if (wordLower.endsWith('ied') && wordLower.length > 4) push(`${wordLower.slice(0, -3)}y`);
  if (wordLower.endsWith('ier') && wordLower.length > 4) push(`${wordLower.slice(0, -3)}y`);
  if (wordLower.endsWith('iest') && wordLower.length > 5) push(`${wordLower.slice(0, -4)}y`);
  if (wordLower.endsWith('ves') && wordLower.length > 4) {
    push(`${wordLower.slice(0, -3)}f`, `${wordLower.slice(0, -3)}fe`);
  }
  if (wordLower.endsWith('es') && wordLower.length > 3) {
    push(wordLower.slice(0, -2), wordLower.slice(0, -1));
  }
  if (wordLower.endsWith('s') && wordLower.length > 3) push(wordLower.slice(0, -1));
  if (wordLower.endsWith('ing') && wordLower.length > 5) {
    const stem = wordLower.slice(0, -3);
    push(stem, `${stem}e`);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      push(stem.slice(0, -1));
    }
  }
  if (wordLower.endsWith('ed') && wordLower.length > 4) {
    const stem = wordLower.slice(0, -2);
    push(stem, `${stem}e`);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      push(stem.slice(0, -1));
    }
  }
  if (wordLower.endsWith('er') && wordLower.length > 4) {
    const stem = wordLower.slice(0, -2);
    push(stem, `${stem}e`);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      push(stem.slice(0, -1));
    }
  }
  if (wordLower.endsWith('est') && wordLower.length > 5) {
    const stem = wordLower.slice(0, -3);
    push(stem, `${stem}e`);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      push(stem.slice(0, -1));
    }
  }
  if (wordLower.endsWith('ly') && wordLower.length > 4) {
    const stem = wordLower.slice(0, -2);
    push(stem);
    if (stem.endsWith('i')) push(`${stem.slice(0, -1)}y`);
  }
  return candidates;
}

export function lookupBuiltInWord(word: string): BuiltInDictionaryEntry | undefined {
  getAllBuiltInDictionaryWords();
  const clean = word.trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/gi, '');
  if (!clean) return undefined;
  for (const candidate of getCandidateLemmas(clean)) {
    const hit = cachedMapLower?.get(candidate);
    if (hit) return hit;
  }
  return undefined;
}

export function getBuiltInCategories(entries: BuiltInDictionaryEntry[]): string[] {
  const counts = new Map<string, number>();
  for (const e of entries) {
    counts.set(e.category, (counts.get(e.category) || 0) + 1);
  }
  return Array.from(counts.keys()).sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0));
}

export function normalizeArabicForSearch(text: string): string {
  return text
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

export interface OfflineTranslateOutput {
  sourceText: string;
  translatedText: string;
  sourceLang: 'ar' | 'en';
  targetLang: 'ar' | 'en';
  matchedEntry?: BuiltInDictionaryEntry;
  relatedMatches: BuiltInDictionaryEntry[];
  suggestedCard?: ExtractedWordCandidate;
  translationMode: string;
  isNotFound?: boolean;
}

export function translateOfflineDictionary(
  rawText: string,
  direction: 'auto' | 'en-ar' | 'ar-en' = 'auto'
): OfflineTranslateOutput {
  const sourceText = rawText.trim().replace(/\s+/g, ' ');
  const hasArabic = /[\u0600-\u06FF]/.test(sourceText);
  const sourceLang: 'ar' | 'en' =
    direction === 'ar-en' ? 'ar' : direction === 'en-ar' ? 'en' : hasArabic ? 'ar' : 'en';
  const targetLang: 'ar' | 'en' = sourceLang === 'en' ? 'ar' : 'en';

  const all = getAllBuiltInDictionaryWords();

  if (sourceLang === 'en') {
    const cleanLower = sourceText.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/gi, '');
    const tokens = sourceText
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.replace(/[^a-z'-]/g, ''))
      .filter(Boolean);

    const exact =
      tokens.length <= 1
        ? lookupBuiltInWord(cleanLower) || lookupBuiltInWord(sourceText.toLowerCase())
        : lookupBuiltInWord(sourceText.toLowerCase());

    const related: BuiltInDictionaryEntry[] = [];
    const seen = new Set<string>();
    if (exact) {
      related.push(exact);
      seen.add(exact.word.toLowerCase());
    }

    for (const token of tokens) {
      const m = lookupBuiltInWord(token);
      if (m && !seen.has(m.word.toLowerCase())) {
        related.push(m);
        seen.add(m.word.toLowerCase());
      }
    }

    // Only suggest genuine prefix/stem word matches—never unrelated words whose example mentions the query
    if (cleanLower.length >= 2 && tokens.length <= 1) {
      for (const entry of all) {
        if (related.length >= 8) break;
        const w = entry.word.toLowerCase();
        if (seen.has(w)) continue;
        if (w.startsWith(cleanLower) || (w.length >= 3 && cleanLower.startsWith(w))) {
          related.push(entry);
          seen.add(w);
        }
      }
    }

    let translatedText = exact ? exact.arabicMeaning : '';
    let isNotFound = false;

    if (!translatedText && tokens.length > 1) {
      let matchedTokens = 0;
      const meaningfulTokens = tokens.filter((t) => t.length >= 3).length || tokens.length;
      const wordByWord = tokens
        .map((tok) => {
          const hit = lookupBuiltInWord(tok);
          if (hit) {
            matchedTokens += 1;
            return hit.arabicMeaning.split(/[\/،,]+/)[0].trim();
          }
          return tok;
        })
        .join(' ');
      if (matchedTokens > 0 && matchedTokens >= Math.ceil(meaningfulTokens / 2)) {
        translatedText = wordByWord;
      }
    }

    if (!translatedText) {
      isNotFound = true;
      translatedText =
        'الكلمة غير مدرجة حالياً في القاموس المحلي بدون إنترنت — يمكنك إضافتها يدوياً إلى بطاقاتك أدناه.';
    }

    return {
      sourceText,
      translatedText,
      sourceLang,
      targetLang,
      ...(exact ? { matchedEntry: exact } : {}),
      relatedMatches: related,
      ...(exact ? { suggestedCard: exact } : {}),
      translationMode: 'offline-dictionary',
      ...(isNotFound ? { isNotFound: true } : {}),
    };
  }

  // Arabic -> English offline lookup
  const normQuery = normalizeArabicForSearch(sourceText);
  const normQueryNoAl = normQuery.startsWith('ال') && normQuery.length > 3 ? normQuery.slice(2) : normQuery;
  const queryTokens = normQuery.split(/\s+/).filter((t) => t.length >= 2);
  const scored: Array<{ entry: BuiltInDictionaryEntry; score: number }> = [];

  for (const entry of all) {
    const normAr = normalizeArabicForSearch(entry.arabicMeaning);
    const segments = normAr.split(/[\/،,]+/).map((s) => s.trim()).filter(Boolean);
    const words = normAr.split(/\s+/).filter(Boolean);
    const wordsNoAl = words.map((w) => (w.startsWith('ال') && w.length > 3 ? w.slice(2) : w));
    let score = 0;
    if (segments.some((s) => s === normQuery || s.replace(/^ال/, '') === normQueryNoAl)) score += 100;
    else if (normAr === normQuery) score += 90;
    else if (words.some((w) => w === normQuery) || wordsNoAl.some((w) => w === normQueryNoAl)) score += 75;
    else if (normQueryNoAl.length >= 2 && normAr.includes(normQueryNoAl)) score += 60;
    else {
      for (const qt of queryTokens) {
        const qtNoAl = qt.startsWith('ال') && qt.length > 3 ? qt.slice(2) : qt;
        if (words.some((w) => w === qt) || wordsNoAl.some((w) => w === qtNoAl)) score += 30;
        else if (normAr.includes(qtNoAl)) score += 15;
      }
    }
    if (score > 0) scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const relatedMatches = scored.filter((s) => s.score >= 30).slice(0, 8).map((s) => s.entry);
  const topHit = scored[0]?.score >= 60 ? scored[0].entry : undefined;
  const isNotFound = !topHit;
  const translatedText = topHit
    ? relatedMatches
        .slice(0, 3)
        .map((m) => m.word)
        .join(' / ')
    : 'الكلمة غير مدرجة حالياً في القاموس المحلي بدون إنترنت — يمكنك إضافة معناها يدوياً إلى بطاقاتك.';

  return {
    sourceText,
    translatedText,
    sourceLang,
    targetLang,
    ...(topHit ? { matchedEntry: topHit } : {}),
    relatedMatches,
    ...(topHit ? { suggestedCard: topHit } : {}),
    translationMode: 'offline-dictionary',
    ...(isNotFound ? { isNotFound: true } : {}),
  };
}

export function extractWordsOffline(rawText: string): ExtractedWordCandidate[] {
  const tokens = rawText
    .trim()
    .split(/[^A-Za-z'-]+/)
    .map((t) => t.replace(/^'+|'+$/g, ''))
    .filter((t) => t.length >= 2);

  const seenCanonical = new Set<string>();
  const results: ExtractedWordCandidate[] = [];
  for (const tok of tokens) {
    const hit = lookupBuiltInWord(tok);
    if (hit && hit.arabicMeaning.trim()) {
      const canonical = hit.word.toLowerCase();
      if (seenCanonical.has(canonical)) continue;
      seenCanonical.add(canonical);
      results.push({ ...hit });
    }
    if (results.length >= 24) break;
  }
  return results;
}
