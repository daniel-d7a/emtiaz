import type { ChangelogEntry } from '../../../shared/api';

export const CHANGELOG_ENTRIES: readonly ChangelogEntry[] = [
  {
    id: '2026-12-23-telegram-reviews-arab-countries',
    date: '2026-12-23',
    badgeAr: 'جديد',
    badgeEn: 'New',
    titleAr: 'إشعارات تيليجرام، فيديو تعريفي، تقييمات الطلاب، ودعم كل الدول العربية',
    titleEn: 'Telegram Alerts, Intro Video, Student Reviews & All Arab Countries',
    summaryAr:
      'صارت متابعة طلابك أسهل: يمكنك الآن إرسال التنبيهات إلى قناتك أو مجموعتك على تيليجرام بخطوة واحدة، والتعريف بنفسك عبر فيديو وتقييمات طلابك في صفحتك الشخصية.',
    summaryEn:
      'Stay connected with your classes effortlessly: send updates to your Telegram channel or group in one step, and welcome new students with an intro video and real student reviews on your teacher page.',
    highlightsAr: [
      'اختيار الإشعارات التي تريد إرسالها لكل حدث (درس جديد، واجب، حصة مباشرة، غياب، تصحيح، أو شهادة) داخل المنصة وعبر تيليجرام.',
      'ربط سريع وسهل لحسابات الطلاب وأولياء الأمور وقنواتك أو مجموعاتك على تيليجرام دون أي إعدادات معقدة.',
      'إضافة فيديو تعريفي بك وعرض تقييمات الطلاب المعتمدة على صفحتك العامة لجذب طلاب جدد.',
      'دعم التسجيل للمعلمين والطلاب من جميع الدول العربية بعملة مناسبة لكل دولة.',
    ],
    highlightsEn: [
      'Choose which events send alerts (new lesson, homework, live class, absence, grading, or certificate) inside the app and on Telegram.',
      'Quick, effortless Telegram linking for students, parents, and your class channels or groups with no technical setup.',
      'Add a personal intro video and approved student reviews to your public teacher page to build trust with new families.',
      'Signup is now open across all Arab countries, with plan pricing adapted outside Oman and Egypt.',
    ],
    ctaPath: '/teacher/notifications',
    ctaLabelAr: 'إعداد إشعارات تيليجرام',
    ctaLabelEn: 'Set Up Telegram Alerts',
  },
  {
    id: '2026-12-16-certificates-qbank-live-sessions',
    date: '2026-12-16',
    badgeAr: 'تحديث رئيسي',
    badgeEn: 'Major Update',
    titleAr: 'الشهادات الموثقة، بنك الأسئلة والاختبارات الموقوتة، والحصص المباشرة',
    titleEn: 'Verified Certificates, Question Bank, Timed Quizzes & Live Classes',
    summaryAr:
      'ثلاث إضافات تساعدك على توفير وقتك وتقديم تجربة أفضل لطلابك: إصدار شهادات تقدير موثقة، مكتبة أسئلة خاصة مع اختبارات بوقت محدد، وحصص مباشرة مع تسجيل حضور تلقائي.',
    summaryEn:
      'Three additions built to save you time and elevate your classes: verified completion certificates, a reusable question bank with timed quizzes, and live classes with automatic attendance.',
    highlightsAr: [
      'إصدار شهادات إتمام رسمية لطلابك داخل كل مجموعة مع إمكانية مشاركتها والتحقق من صحتها بسهولة.',
      'مكتبة أسئلة خاصة بك مصنّفة حسب الصف ومستوى الصعوبة، مع تحديد وقت للاختبار وخلط الأسئلة والخيارات وعدد المحاولات.',
      'جدولة حصص مباشرة عبر Google Meet بموعد واضح لكل طالب، مع تسجيل حضور الطالب تلقائيًا بمجرد دخوله الحصة.',
    ],
    highlightsEn: [
      'Issue official completion certificates for students in any group, easy for families to share and verify.',
      'A private question library organized by grade and difficulty, with quiz timers, shuffled questions and answers, and attempt limits.',
      'Schedule live Google Meet classes with clear times for every student, and mark attendance automatically as soon as they join.',
    ],
    ctaPath: '/teacher/question-bank',
    ctaLabelAr: 'افتح بنك الأسئلة',
    ctaLabelEn: 'Open Question Bank',
  },
] as const;

export const LATEST_CHANGELOG_ID = CHANGELOG_ENTRIES[0].id;
