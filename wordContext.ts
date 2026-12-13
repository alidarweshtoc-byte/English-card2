import { ExtractedWordCandidate, WordUsageContext } from '../types/vocab';

const CURATED_WORD_CONTEXT: Record<string, WordUsageContext> = {
  resilient: {
    synonym: 'adaptable / tough (مرن وقادر على الصمود)',
    collocation: 'build resilient habits',
    collocationAr: 'بناء عادات مرنة تصمد أمام التحديات',
    dailySituationAr: 'تُقال عند مدح شخص أو فريق تعافى بسرعة من ضغط عمل أو موقف صعب.',
  },
  infrastructure: {
    synonym: 'foundation / framework (البنية الأساسية)',
    collocation: 'upgrade public infrastructure',
    collocationAr: 'تطوير البنية التحتية العامة',
    dailySituationAr: 'تُستخدم عند الحديث عن الطرق والإنترنت والخدمات التي يعتمد عليها الناس يومياً.',
  },
  sustainable: {
    synonym: 'eco-friendly / lasting (مستدام طويل الأمد)',
    collocation: 'sustainable energy sources',
    collocationAr: 'مصادر الطاقة المستدامة',
    dailySituationAr: 'تُقال في العمل أو الحياة اليومية عن خطة أو عادة يمكنك الاستمرار عليها دون استنزاف.',
  },
  innovative: {
    synonym: 'creative / groundbreaking (مبتكر وخلاق)',
    collocation: 'an innovative approach',
    collocationAr: 'نهج مبتكر لحل المشكلة',
    dailySituationAr: 'تُقال عندما يقترح زميلك طريقة ذكية وجديدة توفر الوقت والجهد.',
  },
  efficiency: {
    synonym: 'productivity / effectiveness (الكفاءة والإتقان)',
    collocation: 'improve work efficiency',
    collocationAr: 'تحسين كفاءة العمل',
    dailySituationAr: 'تُستخدم في المكاتب والدراسة عند إنجاز مهام أكثر بمجهود ووقت أقل.',
  },
  strategy: {
    synonym: 'plan / tactic (خطة عمل استراتيجية)',
    collocation: 'adopt a clear strategy',
    collocationAr: 'اعتماد خطة واضحة',
    dailySituationAr: 'تُقال قبل بدء مشروع أو مذاكرة امتحان لتحديد الخطوات الذكية للنجاح.',
  },
  opportunity: {
    synonym: 'chance / opening (فرصة سانحة)',
    collocation: 'seize the opportunity',
    collocationAr: 'اغتنام الفرصة',
    dailySituationAr: 'تُقال عند تلقي عرض عمل جيد أو فرصة سفر أو تعلّم مهارة جديدة.',
  },
  analyze: {
    synonym: 'examine / evaluate (يفحص ويحلل)',
    collocation: 'analyze the results carefully',
    collocationAr: 'تحليل النتائج بعناية',
    dailySituationAr: 'تُقال عند قراءة بيانات أو فهم سبب مشكلة قبل اتخاذ قرار.',
  },
  collaborate: {
    synonym: 'cooperate / team up (يتعاون مع)',
    collocation: 'collaborate closely with',
    collocationAr: 'التعاون الوثيق مع الفريق',
    dailySituationAr: 'تُستخدم عند العمل المشترك مع زملائك لإنجاز عرض أو مهمة جماعية.',
  },
  confidence: {
    synonym: 'self-assurance / trust (ثقة بالنفس)',
    collocation: 'speak with confidence',
    collocationAr: 'التحدث بثقة',
    dailySituationAr: 'تُقال لتشجيع صديق قبل مقابلة عمل أو تقديم عرض أمام الجمهور.',
  },
  deadline: {
    synonym: 'due date / cutoff (الموعد النهائي)',
    collocation: 'meet a tight deadline',
    collocationAr: 'الالتزام بموعد نهائي ضيق',
    dailySituationAr: 'تُقال كثيراً في الدراسة والعمل للسؤال عن آخر يوم لتسليم واجب أو مشروع.',
  },
  agenda: {
    synonym: 'schedule / plan (جدول الأعمال)',
    collocation: 'top of the agenda',
    collocationAr: 'على رأس جدول الأعمال',
    dailySituationAr: 'تُقال في بداية الاجتماع لتوضيح النقاط التي ستتم مناقشتها بالترتيب.',
  },
  conference: {
    synonym: 'summit / seminar (مؤتمر أو ملتقى)',
    collocation: 'attend an annual conference',
    collocationAr: 'حضور مؤتمر سنوي',
    dailySituationAr: 'تُستخدم عند الحديث عن لقاء مهني أو مكالمة جماعية كبيرة عبر الإنترنت.',
  },
  budget: {
    synonym: 'funds / allowance (ميزانية)',
    collocation: 'stick to the budget',
    collocationAr: 'الالتزام بالميزانية',
    dailySituationAr: 'تُقال عند التسوق أو تخطيط رحلة سفر لضبط المصروفات وعدم تجاوزها.',
  },
  negotiate: {
    synonym: 'bargain / discuss terms (يتفاوض)',
    collocation: 'negotiate a fair deal',
    collocationAr: 'التفاوض على صفقة عادلة',
    dailySituationAr: 'تُقال عند الاتفاق على راتب جديد أو التفاوض على سعر في السوق.',
  },
  schedule: {
    synonym: 'timetable / calendar (جدول مواعيد)',
    collocation: 'ahead of schedule',
    collocationAr: 'قبل الموعد المحدد في الجدول',
    dailySituationAr: 'تُستخدم يومياً لترتيب مواعيد الدراسة أو العمل أو رحلات القطار والطيران.',
  },
  itinerary: {
    synonym: 'travel plan / route (مسار الرحلة)',
    collocation: 'check the travel itinerary',
    collocationAr: 'مراجعة خط سير الرحلة',
    dailySituationAr: 'تُقال أثناء السفر لمعرفة توقيت الرحلات والفنادق والزيارات يوماً بيوم.',
  },
  passport: {
    synonym: 'travel document (وثيقة السفر)',
    collocation: 'renew a passport',
    collocationAr: 'تجديد جواز السفر',
    dailySituationAr: 'تُستخدم عند بوابة المطار أو حجز تذكرة سفر دولية.',
  },
  destination: {
    synonym: 'goal / stop (وجهة الوصول)',
    collocation: 'reach your destination',
    collocationAr: 'الوصول إلى وجهتك',
    dailySituationAr: 'تُسمع في إعلانات الطيران وسيارات الأجرة للإشارة إلى المكان المقصود.',
  },
  luggage: {
    synonym: 'baggage / suitcases (أمتعة السفر)',
    collocation: 'check in luggage',
    collocationAr: 'تسليم حقائب السفر',
    dailySituationAr: 'تُقال في المطار والفندق عند استلام الحقائب أو نقلها للغرفة.',
  },
  accommodation: {
    synonym: 'lodging / stay (سكن وإقامة)',
    collocation: 'book comfortable accommodation',
    collocationAr: 'حجز إقامة مريحة',
    dailySituationAr: 'تُقال عند البحث عن فندق أو شقة للإيجار أثناء السفر أو الدراسة.',
  },
  water: {
    synonym: 'hydration / liquid (ماء)',
    collocation: 'a glass of cold water',
    collocationAr: 'كوب من الماء البارد',
    dailySituationAr: 'من أكثر الكلمات استخداماً في المطاعم والبيت والتمارين الرياضية.',
  },
  color: {
    synonym: 'shade / hue (لون أو درجة لونية)',
    collocation: 'bright color contrast',
    collocationAr: 'تباين ألوان واضح',
    dailySituationAr: 'تُقال عند شراء الملابس أو اختيار تصميم واجهة أو لوحة.',
  },
  favorite: {
    synonym: 'preferred / beloved (مفضل)',
    collocation: 'all-time favorite',
    collocationAr: 'المفضل على الإطلاق',
    dailySituationAr: 'تُقال في المحادثات الودية عند السؤال عن الطعام أو الكتاب أو المكان المفضل.',
  },
  organize: {
    synonym: 'arrange / sort out (ينظم ويرتب)',
    collocation: 'organize daily tasks',
    collocationAr: 'تنظيم المهام اليومية',
    dailySituationAr: 'تُقال عند ترتيب المكتب أو تنسيق جدول المراجعة والملفات.',
  },
  recognize: {
    synonym: 'identify / acknowledge (يتعرف على / يقدّر)',
    collocation: 'immediately recognize',
    collocationAr: 'يتعرف فوراً على',
    dailySituationAr: 'تُقال عندما تتذكر وجهاً أو كلمة سمعتها سابقاً أو تشكر شخصاً على جهده.',
  },
  travel: {
    synonym: 'journey / trip (سفر وتنقل)',
    collocation: 'travel abroad',
    collocationAr: 'السفر إلى الخارج',
    dailySituationAr: 'تُستخدم عند التخطيط للإجازات أو التحدث عن خبرات زيارة مدن جديدة.',
  },
  culture: {
    synonym: 'heritage / customs (ثقافة وتقاليد)',
    collocation: 'learn about local culture',
    collocationAr: 'التعرف على الثقافة المحلية',
    dailySituationAr: 'تُقال عند زيارة بلد جديد وتجربة طعامه وعاداته اليومية.',
  },
  important: {
    synonym: 'crucial / vital (مهم وأساسي)',
    collocation: 'play an important role',
    collocationAr: 'يلعب دوراً مهماً',
    dailySituationAr: 'تُستخدم لتنبيه شخص إلى موعد أو فكرة لا يجب إهمالها.',
  },
  airport: {
    synonym: 'terminal / airfield (مطار)',
    collocation: 'head to the airport',
    collocationAr: 'التوجه إلى المطار',
    dailySituationAr: 'تُقال عند توديع مسافر أو طلب سيارة توصيل إلى صالة المغادرة.',
  },
  doctor: {
    synonym: 'physician / specialist (طبيب)',
    collocation: 'see a doctor',
    collocationAr: 'مراجعة الطبيب',
    dailySituationAr: 'تُقال عند الشعور بتعب وطلب النصيحة الصحية أو حجز موعد في العيادة.',
  },
  coffee: {
    synonym: 'espresso / brew (قهوة)',
    collocation: 'grab a cup of coffee',
    collocationAr: 'تناول فنجان قهوة سريع',
    dailySituationAr: 'تُقال عند دعوة صديق أو زميل لحديث قصير في المقهى.',
  },
  momentum: {
    synonym: 'drive / impulse (زخم وقوة دافعة)',
    collocation: 'keep the momentum going',
    collocationAr: 'الحفاظ على الزخم والاستمرارية',
    dailySituationAr: 'تُقال عندما تبدأ بالتقدم في الدراسة أو الرياضة وتريد الاستمرار بنفس الحماس.',
  },
};

export function getWordUsageContext(
  item: Pick<ExtractedWordCandidate, 'word' | 'arabicMeaning' | 'partOfSpeech' | 'level' | 'usageContext'>
): WordUsageContext {
  if (
    item.usageContext &&
    item.usageContext.synonym &&
    item.usageContext.collocation &&
    item.usageContext.dailySituationAr
  ) {
    return item.usageContext;
  }

  const cleanWord = item.word.trim();
  const lower = cleanWord.toLowerCase();
  const curated = CURATED_WORD_CONTEXT[lower];
  if (curated) return curated;

  const shortArabic = (item.arabicMeaning || '').split('/')[0]?.trim() || 'هذا المعنى';

  switch (item.partOfSpeech) {
    case 'verb':
      return {
        synonym: 'perform / carry out (فعل عملي مرتبط بالمعنى)',
        collocation: `${lower} effectively / ${lower} in time`,
        collocationAr: `${shortArabic} بفاعلية أو في الوقت المناسب`,
        dailySituationAr: `يُستخدم الفعل "${cleanWord}" عند وصف القيام بـ (${shortArabic}) في المحادثات والعمل اليومي.`,
      };
    case 'adjective':
      return {
        synonym: 'notable / characteristic (صفة وصفية دقيقة)',
        collocation: `truly ${lower} / very ${lower}`,
        collocationAr: `${shortArabic} بشكل واضح ولافت`,
        dailySituationAr: `تُقال الصفة "${cleanWord}" لوصف شخص أو فكرة أو موقف يتسم بـ (${shortArabic}).`,
      };
    case 'adverb':
      return {
        synonym: 'clearly / consistently (ظرف يوضح الكيفية)',
        collocation: `act ${lower} / respond ${lower}`,
        collocationAr: `التصرف أو الاستجابة بطريقة (${shortArabic})`,
        dailySituationAr: `يُضاف الظرف "${cleanWord}" لتوضيح كيف يتم الفعل في الجملة بشكل طبيعي.`,
      };
    case 'phrase':
      return {
        synonym: 'everyday expression (تعبير شائع في المحادثة)',
        collocation: `use "${lower}" naturally`,
        collocationAr: `استخدام التعبير في سياق (${shortArabic})`,
        dailySituationAr: `عبارة جاهزة تُقال مباشرة في الحديث اليومي للتعبير عن (${shortArabic}) بسلاسة.`,
      };
    default:
      return {
        synonym: 'key concept / term (مصطلح شائع)',
        collocation: `an essential ${lower} / focus on ${lower}`,
        collocationAr: `التركيز على (${shortArabic}) في السياق`,
        dailySituationAr: `تظهر كلمة "${cleanWord}" بشكل طبيعي عند الحديث عن (${shortArabic}) في القراءة أو النقاش اليومي.`,
      };
  }
}
