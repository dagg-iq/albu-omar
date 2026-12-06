/** أنواع مشتركة بين التطبيق ولوحة التحكم والخادم. المبالغ كلها أعداد صحيحة بالدينار العراقي (لا كسور أبداً). */

/** فروع البو عمر كما استُنتجت من القائمة (تُؤكَّد مع الشيخ — انظر system/04-open-questions.md) */
export type BranchKey = 'khalil' | 'qasim' | 'sultan' | 'khalaf';

export interface RosterEntry {
  /** الرقم التسلسلي في قائمة البالغين الأصلية (فيها فجوتان: ١٦٦ و١٧١) */
  no: number;
  /** الاسم الثلاثي كما يُعرض */
  name: string;
  /** رقم الأب إن كان الأب نفسه ضمن القائمة */
  fatherNo: number | null;
  branch: BranchKey;
  /** إن صُحِّح خطأ إملائي ظاهر في القائمة الأصلية: الاسم كما كان مكتوباً */
  correctedFrom?: string;
}

/** حقول الهوية الوطنية العراقية (الوجه الأمامي) كما يقرؤها الذكاء الاصطناعي */
export interface IdCardFields {
  first: string;
  father: string;
  grandfather: string;
  surname?: string;
}

/** مشترك في مبلغ: الوزن ١ = حصة كاملة، ٠٫٥ = نصف حصة، ٠ = معفى */
export interface Participant {
  id: number;
  weight?: number;
}

export interface Due {
  eventId: string;
  memberId: number;
  amount: number;
}

export interface Payment {
  id: string;
  memberId: number;
  /** مبلغ لمناسبة محددة، أو null لدفعة عامة تُوزَّع على أقدم المستحقات */
  eventId: string | null;
  amount: number;
  /** ISO */
  at: string;
}

export type DueStatus = 'exempt' | 'unpaid' | 'partial' | 'paid';
