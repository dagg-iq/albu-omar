import type { IdCardFields } from './types';
import type {
  AppEvent, AppNotification, AppSettings, AuditEntry, ChatMessage, ConversationSummary, EventDue, EventMethod, EventMode,
  EventProgress, Expense, IdVerification, Member, MemberStatus, MyDueLine, PaymentClaim, PaymentMethod, PaymentRow, Post,
  PostKind, Profile, Role, StorageUsage,
} from './model';
import type { BranchKey } from './types';

/**
 * واجهة الخادم الموحّدة. لها تنفيذان: MockBackend (بيانات تجريبية في الذاكرة — للتطوير والاختبار)
 * و SupabaseBackend (المرحلة ٥). الشاشات لا تعرف أيّهما يعمل.
 *
 * الصلاحيات تُفرض هنا (وفي RLS لاحقاً)، لا في الشاشة: الفرد العادي لا يستلم أصلاً دفعات غيره ولا أسماءهم.
 */

export interface Session {
  profile: Profile;
  member: Member | null;
  /** نطاق تسجيل الدفعات: 'all' للمسؤولين، فروع لمسؤول الأسرة، null للفرد */
  scope: 'all' | BranchKey[] | null;
}

export class BackendError extends Error {
  constructor(
    public code:
      | 'unauthenticated' | 'forbidden' | 'not_found' | 'invalid' | 'conflict' | 'bad_credentials' | 'pending' | 'blocked'
      | 'offline',
    message: string,
  ) {
    super(message);
    this.name = 'BackendError';
  }
}

export interface EventDraft {
  title: string;
  body: string;
  mode: EventMode;
  method: EventMethod;
  amount: number;
  step: number;
  deadline: string | null;
  beneficiary: string | null;
  confidential: boolean;
}

export interface PublishParticipant {
  memberId: number;
  weight: number;
  exemptReason?: string | null;
}

export interface RecordPaymentInput {
  memberId: number;
  /** null = دفعة عامة تسدد الأقدم */
  eventId: string | null;
  amount: number;
  method: PaymentMethod;
  note?: string | null;
  /** معرّف محلي يمنع التكرار عند إعادة الإرسال من صندوق الصادر */
  clientId?: string;
}

export interface RegistrationInput {
  typedName: string;
  phone: string;
  pin: string;
  card: IdCardFields | null;
  cardImage: string | null;
  faceImage: string | null;
  /** نسخة صغيرة من صورة الوجه للقوائم والدردشة (توفّر التنزيل) */
  faceSmall?: string | null;
}

/** إرسال رسالة: mediaUrl للصورة الكاملة أو الصوت، thumbUrl لمعاينة الصورة (data URL) */
export interface SendMessageInput {
  body: string;
  kind?: ChatMessage['kind'];
  mediaUrl?: string | null;
  thumbUrl?: string | null;
  durationMs?: number | null;
  replyToId?: string | null;
}

/** نتيجة قراءة الهوية بالذكاء الاصطناعي (دالة id-read على الخادم) */
export interface IdReadResult {
  /** هل الصورة هوية وطنية عراقية (الوجه الأمامي)؟ */
  isIdCard: boolean;
  /** الحقول المقروءة، أو null إن تعذّرت القراءة */
  card: IdCardFields | null;
  /** مربع الوجه بالبكسل داخل الصورة المرسلة، إن وُجد */
  faceBox: { x: number; y: number; w: number; h: number } | null;
  /** صحيح في الوضع التجريبي فقط: القراءة محاكاة لا حقيقية */
  simulated?: boolean;
}

export interface RegistrationResult {
  profile: Profile;
  verification: IdVerification;
}

export interface MemberInput {
  fullName: string;
  fatherId: number | null;
  branch: BranchKey;
  defaultWeight?: number;
  notes?: string | null;
}

export interface PostInput {
  kind: PostKind;
  title: string;
  body: string;
  place?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  eventId?: string | null;
  pinned?: boolean;
}

/** حدث تغيير عام (يعادل Realtime): الشاشات تعيد التحميل عند وصوله */
export type ChangeTopic = 'members' | 'profiles' | 'events' | 'payments' | 'claims' | 'posts' | 'chat' | 'notifications' | 'verifications' | 'settings' | 'expenses';

/**
 * تفاصيل اختيارية للتغيير (للدردشة): بها تجلب الشاشة الرسالة الجديدة أو المتغيرة وحدها بدل إعادة تحميل المحادثة.
 * بدونها: إعادة تحميل كاملة.
 */
export interface ChangeDetail {
  conversationId?: string;
  messageId?: string;
  /** read: قراءة المحادثة (تتغير أعداد غير المقروء فقط) */
  op?: 'insert' | 'update' | 'reaction' | 'read';
}
export type ChangeListener = (topic: ChangeTopic, detail?: ChangeDetail) => void;

export interface Backend {
  readonly kind: 'mock' | 'supabase';

  // ── الجلسة
  session(): Promise<Session | null>;
  signIn(phone: string, pin: string): Promise<Session>;
  signOut(): Promise<void>;
  /** قراءة صورة الهوية (data URL بصيغة JPEG). لا يحتاج جلسة. demoName للوضع التجريبي فقط ويُتجاهَل على الخادم. */
  readIdCard(image: string, opts?: { demoName?: string }): Promise<IdReadResult>;
  register(input: RegistrationInput): Promise<RegistrationResult>;
  /** تسجيل رمز الإشعارات للجهاز الحالي */
  registerPushToken(token: string, platform: 'android' | 'ios' | 'web'): Promise<void>;
  /** حالة طلب التسجيل للمستخدم الحالي (حتى قبل الموافقة) */
  myVerification(): Promise<IdVerification | null>;
  changePin(oldPin: string, newPin: string): Promise<void>;
  updateMyAvatar(url: string): Promise<void>;

  // ── الأفراد (يراها الجميع: الاسم والفرع والأب فقط)
  listMembers(): Promise<Member[]>;
  addMember(input: MemberInput): Promise<Member>;
  updateMember(id: number, patch: Partial<MemberInput> & { status?: MemberStatus }): Promise<Member>;
  /** صورة الوجه لكل فرد مسجّل معتمد */
  avatars(): Promise<Record<number, string>>;

  // ── المناسبات
  listEvents(): Promise<AppEvent[]>;
  createEvent(draft: EventDraft): Promise<AppEvent>;
  updateEvent(id: string, patch: Partial<EventDraft>): Promise<AppEvent>;
  /** يحسب الحصص بـ allocate() ويكتبها دفعة واحدة، ويرسل إشعاراً لكل مشترك */
  publishEvent(id: string, participants: PublishParticipant[]): Promise<AppEvent>;
  setEventStatus(id: string, status: 'closed' | 'cancelled' | 'published'): Promise<AppEvent>;
  /** نسبة الجمع بلا أسماء (يراها الجميع إن سمح الإعداد) */
  eventProgress(): Promise<EventProgress[]>;

  // ── حسابي
  myDues(): Promise<{ lines: MyDueLine[]; outstanding: number; credit: number; totalPaid: number }>;
  myPayments(): Promise<PaymentRow[]>;

  // ── المال (للمسؤولين)
  listDues(eventId?: string): Promise<EventDue[]>;
  listPayments(filter?: { memberId?: number; eventId?: string }): Promise<PaymentRow[]>;
  recordPayment(input: RecordPaymentInput): Promise<PaymentRow>;
  reversePayment(id: string, reason: string): Promise<PaymentRow>;
  getPayment(id: string): Promise<PaymentRow | null>;
  listClaims(status?: PaymentClaim['status']): Promise<PaymentClaim[]>;
  createClaim(input: { eventId: string | null; amount: number; toProfileId: string | null; note?: string | null }): Promise<PaymentClaim>;
  resolveClaim(id: string, confirm: boolean): Promise<PaymentClaim>;
  listExpenses(): Promise<Expense[]>;
  addExpense(input: { amount: number; eventId: string | null; description: string }): Promise<Expense>;
  /** رصيد الصندوق (للمسؤولين) */
  fund(): Promise<{ income: number; expenses: number; balance: number }>;

  // ── الأخبار
  listPosts(): Promise<Post[]>;
  createPost(input: PostInput): Promise<Post>;
  deletePost(id: string): Promise<void>;

  // ── الدردشة
  listConversations(): Promise<ConversationSummary[]>;
  /** آخر ٦٠ رسالة (أو ما قبل before). after: الأحدث من لحظة فقط. ids: رسائل محددة (بعد تفاعل أو حذف) */
  listMessages(conversationId: string, before?: string, more?: { after?: string; ids?: string[] }): Promise<ChatMessage[]>;
  sendMessage(conversationId: string, input: SendMessageInput): Promise<ChatMessage>;
  deleteMessage(id: string): Promise<void>;
  react(messageId: string, emoji: string): Promise<void>;
  markRead(conversationId: string): Promise<void>;
  openDirect(profileId: string): Promise<string>;

  // ── الإشعارات
  listNotifications(): Promise<AppNotification[]>;
  markNotificationsRead(): Promise<void>;

  // ── الحسابات والتسجيل (للمسؤولين)
  listProfiles(): Promise<Profile[]>;
  /** حسابات من يظهر في الدردشة (الأسماء والصور فقط) */
  directory(): Promise<Pick<Profile, 'id' | 'memberId' | 'displayName' | 'avatarUrl' | 'role'>[]>;
  setRole(profileId: string, role: Role, scope?: BranchKey[]): Promise<void>;
  setAccountStatus(profileId: string, status: Profile['status']): Promise<void>;
  resetPin(profileId: string): Promise<string>;
  listVerifications(): Promise<IdVerification[]>;
  decideVerification(id: string, approve: boolean, opts?: { memberId?: number; note?: string }): Promise<IdVerification>;

  // ── الإعدادات والسجل
  settings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  listAudit(): Promise<AuditEntry[]>;
  /** استهلاك المساحة مقابل حدود الخطة المجانية (للشيخ والمدير) */
  storageUsage(): Promise<StorageUsage>;

  /** الاشتراك في التغييرات (Realtime). يعيد دالة الإلغاء */
  subscribe(listener: ChangeListener): () => void;
}
