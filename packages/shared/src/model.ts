import type { BranchKey, DueStatus, IdCardFields, Payment } from './types';
import type { VerifyReason } from './match';

/**
 * نموذج البيانات الموحّد للتطبيق ولوحة التحكم — يطابق جداول Supabase (system/06-database.md) بأسماء camelCase.
 * المبالغ أعداد صحيحة بالدينار. التواريخ نصوص ISO.
 */

export type Role = 'owner' | 'admin' | 'treasurer' | 'collector' | 'member';
export const ROLE_TEXT: Record<Role, string> = {
  owner: 'الشيخ',
  admin: 'مدير',
  treasurer: 'أمين الصندوق',
  collector: 'مسؤول أسرة',
  member: 'فرد',
};
/** من يدير المال (يرى كل الدفعات ويسجّلها) */
export const isStaff = (r: Role | null | undefined) => r === 'owner' || r === 'admin' || r === 'treasurer';
/** من يسجّل دفعات (المسؤولون + مسؤول الأسرة لأسرته) */
export const canCollect = (r: Role | null | undefined) => isStaff(r) || r === 'collector';

export type MemberStatus = 'active' | 'deceased' | 'inactive';
export const MEMBER_STATUS_TEXT: Record<MemberStatus, string> = { active: 'فعّال', deceased: 'متوفى', inactive: 'موقوف' };

export interface Member {
  /** = رقم القائمة الأصلية (والجديد يأخذ الرقم التالي) */
  id: number;
  fullName: string;
  fatherId: number | null;
  branch: BranchKey;
  status: MemberStatus;
  /** الوزن الافتراضي في المناسبات (١ = حصة كاملة، ٠ = معفى دائماً) */
  defaultWeight: number;
  sortOrder: number;
  /** ملاحظات المسؤول — لا تصل للفرد العادي */
  notes?: string | null;
  createdAt: string;
}

export type AccountStatus = 'pending' | 'approved' | 'rejected' | 'blocked';
export const ACCOUNT_STATUS_TEXT: Record<AccountStatus, string> = {
  pending: 'بانتظار الموافقة',
  approved: 'معتمد',
  rejected: 'مرفوض',
  blocked: 'موقوف',
};

export interface Profile {
  id: string;
  /** null للمسؤول الذي ليس ضمن البالغين (مثل صانع التطبيق) */
  memberId: number | null;
  role: Role;
  displayName: string;
  phone: string;
  avatarUrl: string | null;
  status: AccountStatus;
  createdAt: string;
  lastSeenAt: string | null;
  appVersion: string | null;
}

export type EventMode = 'per_person' | 'total';
export type EventMethod = 'exact' | 'round_up';
export type EventStatus = 'draft' | 'published' | 'closed' | 'cancelled';
export const EVENT_STATUS_TEXT: Record<EventStatus, string> = {
  draft: 'مسودة',
  published: 'جارية',
  closed: 'مغلقة',
  cancelled: 'ملغاة',
};

/** المناسبة: عزاء، دية، فصل، زواج، مساعدة… (نص حر — لا أنواع ثابتة) */
export interface AppEvent {
  id: string;
  title: string;
  body: string;
  mode: EventMode;
  method: EventMethod;
  /** per_person: على كل فرد · total: المجموع المطلوب */
  amount: number;
  step: number;
  deadline: string | null;
  status: EventStatus;
  /** لمن يُجمع (نص حر) */
  beneficiary: string | null;
  /** سرية: الفرد يرى العنوان والمبلغ فقط */
  confidential: boolean;
  createdBy: string;
  createdAt: string;
  publishedAt: string | null;
  /** الفائض في طريقة التقريب للأعلى (يذهب للصندوق) */
  surplus: number;
}

export interface EventDue {
  eventId: string;
  memberId: number;
  weight: number;
  amount: number;
  exemptReason: string | null;
}

export type PaymentMethod = 'cash' | 'transfer' | 'other';
export const PAYMENT_METHOD_TEXT: Record<PaymentMethod, string> = { cash: 'نقداً', transfer: 'تحويل', other: 'أخرى' };

/** دفعة — للإضافة فقط. التصحيح بقيد عكسي (reversesId) لا بالتعديل */
export interface PaymentRow {
  id: string;
  memberId: number;
  eventId: string | null;
  amount: number;
  method: PaymentMethod;
  receivedBy: string;
  receiptNo: number;
  note: string | null;
  /** إن كانت هذه قيداً عكسياً: معرّف الدفعة الملغاة */
  reversesId: string | null;
  createdAt: string;
}

export type ClaimStatus = 'pending' | 'confirmed' | 'rejected';
/** «دفعتُ» من الفرد — ينتظر تأكيد المستلم */
export interface PaymentClaim {
  id: string;
  memberId: number;
  eventId: string | null;
  amount: number;
  /** لمن سلّم المبلغ (معرّف حساب) */
  toProfileId: string | null;
  note: string | null;
  status: ClaimStatus;
  createdAt: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
  paymentId: string | null;
}

export interface Expense {
  id: string;
  amount: number;
  eventId: string | null;
  description: string;
  spentBy: string;
  createdAt: string;
}

export type PostKind = 'announcement' | 'obituary' | 'happy';
export const POST_KIND_TEXT: Record<PostKind, string> = { announcement: 'إعلان', obituary: 'وفاة وفاتحة', happy: 'مناسبة سعيدة' };

export interface Post {
  id: string;
  kind: PostKind;
  title: string;
  body: string;
  /** للفاتحة: المكان والموعد */
  place: string | null;
  startsAt: string | null;
  endsAt: string | null;
  eventId: string | null;
  pinned: boolean;
  createdBy: string;
  createdAt: string;
}

export type ConversationKind = 'announcements' | 'tribe' | 'branch' | 'group' | 'direct';
export interface Conversation {
  id: string;
  kind: ConversationKind;
  title: string;
  branch: BranchKey | null;
  /** للمجموعات والخاص: الأعضاء (معرّفات حسابات) — للعشيرة والفرع يُحسب من الفرع */
  memberIds: string[] | null;
  /** المسؤولون فقط يكتبون (الإعلانات) */
  readOnly: boolean;
  createdAt: string;
}

export type MessageKind = 'text' | 'image' | 'voice' | 'system';
export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  kind: MessageKind;
  body: string;
  /** للصور والصوت (للصورة: النسخة الكاملة، تُنزَّل عند فتحها فقط) */
  mediaUrl: string | null;
  /** معاينة الصورة الصغيرة داخل الفقاعة (null = تُعرض الكاملة) */
  thumbUrl?: string | null;
  /** مفتاح ثابت للملف (مساره في التخزين): به يحفظ الهاتف الملف مرة واحدة، مهما تغيّر الرابط المؤقت */
  mediaKey?: string | null;
  thumbKey?: string | null;
  durationMs: number | null;
  replyToId: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  /** emoji ← معرّفات من تفاعل */
  reactions: Record<string, string[]>;
}

export interface ConversationSummary extends Conversation {
  last: ChatMessage | null;
  unread: number;
  /** عدد الأعضاء */
  size: number;
}

export type NotificationKind = 'due' | 'payment' | 'reminder' | 'post' | 'chat' | 'account' | 'claim';
export interface AppNotification {
  id: string;
  profileId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** مسار داخل التطبيق: /event/x، /receipt/y… */
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

export type VerificationDecision = 'approve' | 'review' | 'reject';
export interface IdVerification {
  id: string;
  profileId: string;
  typedName: string;
  /** القراءة الآلية للهوية (الاسم/الأب/الجد/اللقب فقط — لا رقم وطني أبداً) */
  card: IdCardFields | null;
  decision: VerificationDecision;
  reasons: VerifyReason[];
  candidateIds: number[];
  /** الفرد المقترح */
  memberId: number | null;
  cardImageUrl: string | null;
  faceUrl: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  /** نتيجة المراجعة النهائية */
  outcome: 'pending' | 'approved' | 'rejected';
  rejectNote: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  actorId: string;
  action: string;
  /** وصف عربي جاهز للعرض */
  summary: string;
  target: string | null;
  at: string;
}

export interface AppSettings {
  /** فئة التقريب الافتراضية */
  defaultStep: number;
  /** قبول المطابق تماماً دون مراجعة */
  autoApproveExact: boolean;
  /** حذف صور الهويات بعد كذا يوماً (٠ = لا تُحذف) */
  idRetentionDays: number;
  /** تذكير من لم يدفع كل كذا يوماً (٠ = لا تذكير) */
  reminderEveryDays: number;
  /** يرى الفرد نسبة الجمع الكلية للمناسبة (لا الأسماء أبداً) */
  showCollectedPercent: boolean;
  /** رقم هاتف التواصل مع المسؤول */
  contactPhone: string;
  /** السماح بإرسال الصور في الدردشة (زر طوارئ لتوفير المساحة) */
  chatImages: boolean;
  /** حذف صور الدردشة ورسائلها الصوتية الأقدم من كذا شهراً (٠ = تبقى). النص يبقى دائماً */
  chatMediaMonths: number;
}

/** استهلاك المساحة (للشيخ والمدير): قاعدة البيانات والملفات مقابل حدود الخطة المجانية */
export interface StorageUsage {
  dbBytes: number;
  dbLimit: number;
  filesBytes: number;
  filesLimit: number;
  /** حسب نوع الملفات: id-cards, avatars, chat, receipts */
  buckets: { bucket: string; bytes: number; count: number }[];
  /** أعلى النسبتين (٠–١٠٠) */
  percent: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  defaultStep: 250,
  autoApproveExact: true,
  idRetentionDays: 0,
  reminderEveryDays: 7,
  showCollectedPercent: true,
  contactPhone: '',
  chatImages: true,
  chatMediaMonths: 0,
};

/** حالة مستحق واحد للعرض */
export interface MyDueLine {
  event: AppEvent;
  due: number;
  paid: number;
  remaining: number;
  status: DueStatus;
  weight: number;
  exemptReason: string | null;
}

/** إحصاء مناسبة يصل للفرد: أرقام فقط بلا أسماء */
export interface EventProgress {
  eventId: string;
  members: number;
  paidCount: number;
  totalDue: number;
  collected: number;
  percent: number;
}

/** الدفعات الفعّالة: تُسقط كل دفعة أُلغيت وقيدها العكسي، وتحوّل للشكل الذي يفهمه ledger.ts */
export function effectivePayments(rows: readonly PaymentRow[]): Payment[] {
  const reversed = new Set(rows.filter((r) => r.reversesId).map((r) => r.reversesId!));
  return rows
    .filter((r) => !r.reversesId && !reversed.has(r.id))
    .map((r) => ({ id: r.id, memberId: r.memberId, eventId: r.eventId, amount: r.amount, at: r.createdAt }));
}

/** ترتيب المناسبات المنشورة من الأقدم للأحدث (أولوية السداد) */
export function eventOrder(events: readonly AppEvent[]): string[] {
  return events
    .filter((e) => e.status === 'published' || e.status === 'closed')
    .sort((a, b) => (a.publishedAt ?? a.createdAt).localeCompare(b.publishedAt ?? b.createdAt))
    .map((e) => e.id);
}

/** رقم هاتف عراقي ← صيغة موحّدة 07XXXXXXXXX، أو null إن لم يكن صالحاً */
export function normalizePhone(input: string): string | null {
  const d = input.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[^\d+]/g, '');
  let n = d;
  if (n.startsWith('+964')) n = '0' + n.slice(4);
  else if (n.startsWith('00964')) n = '0' + n.slice(5);
  else if (n.startsWith('964')) n = '0' + n.slice(3);
  else if (n.startsWith('7') && n.length === 10) n = '0' + n;
  return /^07[3-9]\d{8}$/.test(n) ? n : null;
}

/** الرمز السري: ٦ أرقام، ليس متسلسلاً ولا مكرراً بالكامل */
export function pinProblem(pin: string): string | null {
  if (!/^\d{6}$/.test(pin)) return 'الرمز ٦ أرقام';
  if (/^(\d)\1{5}$/.test(pin)) return 'رمز سهل التخمين (أرقام متكررة)';
  if ('0123456789'.includes(pin) || '9876543210'.includes(pin)) return 'رمز سهل التخمين (أرقام متسلسلة)';
  return null;
}
