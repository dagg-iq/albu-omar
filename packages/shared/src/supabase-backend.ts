import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { nameTokens } from './arabic';
import type { BranchKey, IdCardFields } from './types';
import {
  normalizePhone, pinProblem,
  type AppEvent, type AppNotification, type AppSettings, type AuditEntry, type ChatMessage, type ConversationSummary, type EventDue,
  type EventProgress, type Expense, type IdVerification, type Member, type MemberStatus, type MyDueLine, type PaymentClaim,
  type PaymentRow, type Post, type Profile, type Role, type StorageUsage,
} from './model';
import { smallAvatarPath, thumbPath } from './media';
import {
  BackendError, type Backend, type ChangeDetail, type ChangeListener, type ChangeTopic, type EventDraft, type IdReadResult, type MemberInput, type PostInput,
  type PublishParticipant, type RecordPaymentInput, type RegistrationInput, type RegistrationResult, type SendMessageInput, type Session,
} from './backend';

/**
 * الخادم الحقيقي: Supabase (supabase/migrations). نفس واجهة MockBackend ونفس الصلاحيات — لكنها تُفرض في قاعدة البيانات
 * (RLS + دوال RPC)، والتحقق هنا فقط لإعطاء رسائل الخطأ نفسها مبكراً.
 *
 * الدخول: رقم الهاتف + رمز من ٦ أرقام ← Supabase Auth ببريد اصطناعي <07XXXXXXXXX>@albuomar.local
 * وكلمة سر = «albuomar-pin:» + الرمز (يطابق supabase/functions/_shared/pin.ts).
 *
 * الاستعمال:
 *   const sb = createClient(URL, ANON_KEY, { auth: { storage, persistSession: true, autoRefreshToken: true } });
 *   const backend = new SupabaseBackend(sb, { appVersion: '1.0.0' });
 */

export const phoneToEmail = (phone: string) => `${phone}@albuomar.local`;
export const pinToPassword = (pin: string) => `albuomar-pin:${pin}`;

export interface SupabaseBackendOptions {
  /** نسخة التطبيق (تظهر في لوحة التحكم) */
  appVersion?: string;
  /** مدة صلاحية روابط الصور الخاصة (ثوانٍ) */
  signedUrlSeconds?: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
interface PgError { code?: string; message: string; hint?: string | null; details?: string | null }

const CODES: Record<string, BackendError['code']> = {
  AO401: 'unauthenticated', AO403: 'forbidden', AO404: 'not_found', AO422: 'invalid', AO409: 'conflict', AO423: 'pending', AO410: 'blocked',
  '42501': 'forbidden', '23505': 'conflict', '23514': 'invalid', '23502': 'invalid', '22P02': 'invalid', '22003': 'invalid', '22023': 'invalid',
  PGRST301: 'unauthenticated', PGRST302: 'unauthenticated', PGRST116: 'not_found',
};

/** خطأ PostgREST/Auth/شبكة ← BackendError بنفس رموز MockBackend */
export function toBackendError(e: unknown): BackendError {
  if (e instanceof BackendError) return e;
  const err = (e ?? {}) as PgError & { name?: string; status?: number };
  const msg = String(err.message ?? e ?? '');
  if (!err.code && /fetch|network|timed? ?out|Failed to fetch|Load failed/i.test(msg)) return new BackendError('offline', 'لا يوجد اتصال بالإنترنت');
  const code = (err.code && CODES[err.code]) || 'invalid';
  const friendly = err.code === '42501' ? 'لا تملك صلاحية هذه العملية' : err.code === '23505' ? 'العملية مكررة أو مسجّلة مسبقاً' : msg;
  return new BackendError(code, friendly || 'حدث خطأ غير متوقع');
}

const iso = (x: unknown): string => (typeof x === 'string' && x ? new Date(x).toISOString() : '');
const isoOrNull = (x: unknown): string | null => (typeof x === 'string' && x ? new Date(x).toISOString() : null);
const num = (x: unknown): number => (x === null || x === undefined ? 0 : Number(x));

// ── تحويل الصفوف (snake_case) ← النموذج (camelCase)
export const toMember = (r: Row): Member => ({
  id: r.id, fullName: r.full_name, fatherId: r.father_id ?? null, branch: r.branch, status: r.status, defaultWeight: num(r.default_weight),
  sortOrder: r.sort_order ?? 0, notes: r.notes ?? null, createdAt: iso(r.created_at),
});
export const toProfile = (r: Row): Profile => ({
  id: r.id, memberId: r.member_id ?? null, role: r.role, displayName: r.display_name ?? '', phone: r.phone ?? '', avatarUrl: r.avatar_url ?? null,
  status: r.status, createdAt: iso(r.created_at), lastSeenAt: isoOrNull(r.last_seen_at), appVersion: r.app_version ?? null,
});
export const toEvent = (r: Row): AppEvent => ({
  id: r.id, title: r.title, body: r.body ?? '', mode: r.mode, method: r.method, amount: num(r.amount), step: num(r.step),
  deadline: isoOrNull(r.deadline), status: r.status, beneficiary: r.beneficiary ?? null, confidential: !!r.confidential,
  createdBy: r.created_by ?? '', createdAt: iso(r.created_at), publishedAt: isoOrNull(r.published_at), surplus: num(r.surplus),
});
export const toDue = (r: Row): EventDue => ({
  eventId: r.event_id, memberId: r.member_id, weight: num(r.weight), amount: num(r.amount), exemptReason: r.exempt_reason ?? null,
});
export const toPayment = (r: Row): PaymentRow => ({
  id: r.id, memberId: r.member_id, eventId: r.event_id ?? null, amount: num(r.amount), method: r.method, receivedBy: r.received_by,
  receiptNo: num(r.receipt_no), note: r.note ?? null, reversesId: r.reverses_id ?? null, createdAt: iso(r.created_at),
});
export const toClaim = (r: Row): PaymentClaim => ({
  id: r.id, memberId: r.member_id, eventId: r.event_id ?? null, amount: num(r.amount), toProfileId: r.to_profile_id ?? null, note: r.note ?? null,
  status: r.status, createdAt: iso(r.created_at), resolvedBy: r.resolved_by ?? null, resolvedAt: isoOrNull(r.resolved_at), paymentId: r.payment_id ?? null,
});
export const toExpense = (r: Row): Expense => ({
  id: r.id, amount: num(r.amount), eventId: r.event_id ?? null, description: r.description, spentBy: r.spent_by, createdAt: iso(r.created_at),
});
export const toPost = (r: Row): Post => ({
  id: r.id, kind: r.kind, title: r.title, body: r.body ?? '', place: r.place ?? null, startsAt: isoOrNull(r.starts_at), endsAt: isoOrNull(r.ends_at),
  eventId: r.event_id ?? null, pinned: !!r.pinned, createdBy: r.created_by ?? '', createdAt: iso(r.created_at),
});
export const toMessage = (r: Row): ChatMessage => ({
  id: r.id, conversationId: r.conversation_id, senderId: r.sender_id, kind: r.kind, body: r.body ?? '', mediaUrl: r.media_url ?? null,
  mediaKey: r.media_url ?? null, thumbKey: r.kind === 'image' && typeof r.media_url === 'string' ? thumbPath(r.media_url) : null,
  durationMs: r.duration_ms ?? null, replyToId: r.reply_to_id ?? null, createdAt: iso(r.created_at), editedAt: isoOrNull(r.edited_at),
  deletedAt: isoOrNull(r.deleted_at), reactions: (r.reactions ?? {}) as Record<string, string[]>,
});
export const toNotification = (r: Row): AppNotification => ({
  id: r.id, profileId: r.profile_id, kind: r.kind, title: r.title, body: r.body ?? '', link: r.link ?? null, createdAt: iso(r.created_at),
  readAt: isoOrNull(r.read_at),
});
export const toVerification = (r: Row): IdVerification => ({
  id: r.id, profileId: r.profile_id, typedName: r.typed_name, card: (r.card_fields ?? null) as IdCardFields | null, decision: r.decision,
  reasons: r.reasons ?? [], candidateIds: r.candidate_ids ?? [], memberId: r.member_id ?? null, cardImageUrl: null, faceUrl: r.face_url ?? null,
  reviewedBy: r.reviewed_by ?? null, reviewedAt: isoOrNull(r.reviewed_at), outcome: r.outcome, rejectNote: r.reject_note ?? null,
  createdAt: iso(r.created_at),
});
export const toAudit = (r: Row): AuditEntry => ({
  id: r.id, actorId: r.actor_id ?? 'system', action: r.action, summary: r.summary, target: r.target ?? null, at: iso(r.at),
});
export const toSettings = (r: Row): AppSettings => ({
  defaultStep: num(r.default_step), autoApproveExact: !!r.auto_approve_exact, idRetentionDays: num(r.id_retention_days),
  reminderEveryDays: num(r.reminder_every_days), showCollectedPercent: !!r.show_collected_percent, contactPhone: r.contact_phone ?? '',
  chatImages: r.chat_images ?? true, chatMediaMonths: num(r.chat_media_months),
});

const TOPICS = new Set<ChangeTopic>(['members', 'profiles', 'events', 'payments', 'claims', 'posts', 'chat', 'notifications', 'verifications', 'settings', 'expenses']);
/**
 * وسائط الدردشة الخاصة تُحفظ «chat:<المسار>» وتتحول عند القراءة إلى رابط مؤقت.
 * البادئة تحدد مكان الملف: عند الانتقال إلى Cloudflare R2 (إن زاد الحجم) تُكتب الجديدة «r2:<المسار>»
 * وتُوقَّع عبر دالة خادم، والقديمة تبقى تعمل كما هي — فلا يمس الانتقال باقي التطبيق.
 */
const CHAT_PREFIX = 'chat:';

function dataUrlBytes(s: string): { bytes: Uint8Array; type: string } | null {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(s);
  if (!m || !m[2]) return null;
  const bin = atob(m[3]!);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, type: m[1]! };
}
const extOf = (type: string) => (type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : type.startsWith('audio/') ? (type.split('/')[1] ?? 'm4a') : 'jpg');
const rand = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export class SupabaseBackend implements Backend {
  readonly kind = 'supabase' as const;
  private cached: { at: number; session: Session | null } | null = null;
  private lastReadToken: string | null = null;
  private listeners = new Set<ChangeListener>();
  /** قناة Realtime واحدة مشتركة لكل الشاشات (كل قناة إضافية تضاعف رسائل البث المحسوبة من الحصة) */
  private channel: RealtimeChannel | null = null;
  /** روابط الوسائط المؤقتة المحفوظة: الرابط نفسه يُعاد ما دام صالحاً، فلا يعيد الهاتف أو المتصفح تنزيل الملف */
  private signed = new Map<string, { url: string; until: number }>();
  private readonly appVersion: string | null;
  private readonly signedSeconds: number;

  constructor(private readonly sb: SupabaseClient, opts: SupabaseBackendOptions = {}) {
    this.appVersion = opts.appVersion ?? null;
    this.signedSeconds = opts.signedUrlSeconds ?? 6 * 3600;
    sb.auth.onAuthStateChange(() => {
      this.cached = null;
    });
  }

  // ── أدوات داخلية
  private async rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    let res;
    try {
      res = await this.sb.rpc(fn, args);
    } catch (e) {
      throw toBackendError(e);
    }
    if (res.error) throw toBackendError(res.error);
    return res.data as T;
  }
  private async rows(q: PromiseLike<{ data: unknown; error: PgError | null }>): Promise<Row[]> {
    let res;
    try {
      res = await q;
    } catch (e) {
      throw toBackendError(e);
    }
    if (res.error) throw toBackendError(res.error);
    return (res.data ?? []) as Row[];
  }
  /** كل الصفوف على صفحات (PostgREST يعيد ١٠٠٠ صف كحد أقصى للطلب) */
  private async all(make: (from: number, to: number) => PromiseLike<{ data: unknown; error: PgError | null }>): Promise<Row[]> {
    const out: Row[] = [];
    const page = 1000;
    for (let from = 0; ; from += page) {
      const chunk = await this.rows(make(from, from + page - 1));
      out.push(...chunk);
      if (chunk.length < page) return out;
    }
  }
  private emit(...topics: ChangeTopic[]) {
    for (const t of topics) for (const l of this.listeners) l(t);
  }
  private emitChat(detail: ChangeDetail) {
    for (const l of this.listeners) l('chat', detail);
  }
  private async uid(): Promise<string | null> {
    const { data } = await this.sb.auth.getSession();
    return data.session?.user.id ?? null;
  }
  /** الجلسة الحالية (محفوظة ٣٠ ثانية) */
  private async current(fresh = false): Promise<Session | null> {
    if (!fresh && this.cached && Date.now() - this.cached.at < 30_000) return this.cached.session;
    const session = await this.session();
    return session;
  }
  private async me(): Promise<Profile> {
    const s = await this.current();
    if (!s) throw new BackendError('unauthenticated', 'سجّل الدخول أولاً');
    if (s.profile.status === 'blocked') throw new BackendError('blocked', 'الحساب موقوف');
    return s.profile;
  }
  private async approved(): Promise<Session> {
    await this.me();
    const s = (await this.current())!;
    if (s.profile.status !== 'approved') throw new BackendError('pending', 'الحساب بانتظار الموافقة');
    return s;
  }
  private async invoke<T>(name: string, body: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.functions.invoke(name, { body });
    if (error) {
      const ctx = (error as { context?: unknown }).context;
      if ((error as { name?: string }).name === 'FunctionsHttpError' && ctx && typeof (ctx as Response).json === 'function') {
        const out = (await (ctx as Response).json().catch(() => null)) as { error?: string; code?: BackendError['code'] } | null;
        throw new BackendError(out?.code ?? 'invalid', out?.error ?? 'تعذّرت العملية');
      }
      throw new BackendError('offline', 'لا يوجد اتصال بالخادم');
    }
    return data as T;
  }
  private async upload(bucket: string, path: string, dataUrl: string): Promise<string | null> {
    const f = dataUrlBytes(dataUrl);
    if (!f) return null;
    const { error } = await this.sb.storage.from(bucket).upload(path, f.bytes, { contentType: f.type, upsert: true });
    if (error) throw toBackendError(error);
    return path;
  }
  /**
   * صورة كـ data URL ← رفع إلى avatars/<uid>/… وإعادة الرابط العام. الروابط العادية تبقى كما هي.
   * small: نسخة صغيرة تُرفع بجانبها باسم ….s.jpg (للقوائم والدردشة — smallAvatarUrl).
   */
  private async avatarUrl(uid: string, image: string | null, name: string, small?: string | null): Promise<string | null> {
    if (!image) return null;
    if (!image.startsWith('data:')) return image;
    const path = await this.upload('avatars', `${uid}/${name}-${rand()}.jpg`, image);
    if (path && small?.startsWith('data:')) await this.upload('avatars', smallAvatarPath(path), small).catch(() => null);
    return path ? this.sb.storage.from('avatars').getPublicUrl(path).data.publicUrl : null;
  }
  /** روابط مؤقتة لمسارات في حاوية الدردشة، مع إعادة استعمال الصالح منها (يبقى أكثر من ربع مدته) */
  private async signPaths(paths: string[]): Promise<Map<string, string>> {
    const now = Date.now();
    const out = new Map<string, string>();
    const need: string[] = [];
    for (const p of new Set(paths)) {
      const hit = this.signed.get(p);
      if (hit && hit.until - now > (this.signedSeconds * 1000) / 4) out.set(p, hit.url);
      else need.push(p);
    }
    if (need.length) {
      const { data } = await this.sb.storage.from('chat').createSignedUrls(need, this.signedSeconds);
      for (const d of data ?? []) {
        if (!d.path || !d.signedUrl || d.error) continue;
        out.set(d.path, d.signedUrl);
        this.signed.set(d.path, { url: d.signedUrl, until: now + this.signedSeconds * 1000 });
      }
    }
    return out;
  }
  private async signChatMedia(msgs: ChatMessage[]): Promise<ChatMessage[]> {
    const stored = (u: string | null | undefined): u is string => !!u && u.startsWith(CHAT_PREFIX);
    const paths: string[] = [];
    for (const m of msgs) {
      if (!stored(m.mediaUrl)) continue;
      paths.push(m.mediaUrl.slice(CHAT_PREFIX.length));
      if (m.kind === 'image') paths.push(thumbPath(m.mediaUrl.slice(CHAT_PREFIX.length)));
    }
    if (!paths.length) return msgs;
    const urls = await this.signPaths(paths);
    return msgs.map((m) => {
      if (!stored(m.mediaUrl)) return m;
      const path = m.mediaUrl.slice(CHAT_PREFIX.length);
      return { ...m, mediaUrl: urls.get(path) ?? null, thumbUrl: m.kind === 'image' ? urls.get(thumbPath(path)) ?? null : null };
    });
  }

  // ── الجلسة
  async session(): Promise<Session | null> {
    if (!(await this.uid())) {
      this.cached = { at: Date.now(), session: null };
      return null;
    }
    const r = await this.rpc<Row | null>('my_session');
    const session: Session | null = r
      ? { profile: toProfile(r.profile), member: r.member ? toMember(r.member) : null, scope: r.scope ?? null }
      : null;
    this.cached = { at: Date.now(), session };
    return session;
  }
  async signIn(phone: string, pin: string): Promise<Session> {
    const n = normalizePhone(phone);
    if (!n || !/^\d{6}$/.test(pin)) throw new BackendError('bad_credentials', 'رقم الهاتف أو الرمز غير صحيح');
    let res;
    try {
      res = await this.sb.auth.signInWithPassword({ email: phoneToEmail(n), password: pinToPassword(pin) });
    } catch (e) {
      throw toBackendError(e);
    }
    if (res.error) {
      if (res.error.status === 0 || /fetch|network/i.test(res.error.message)) throw new BackendError('offline', 'لا يوجد اتصال بالإنترنت');
      if (res.error.status === 429) throw new BackendError('forbidden', 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.');
      throw new BackendError('bad_credentials', 'رقم الهاتف أو الرمز غير صحيح');
    }
    this.cached = null;
    const s = await this.session();
    if (!s) {
      await this.sb.auth.signOut();
      throw new BackendError('bad_credentials', 'رقم الهاتف أو الرمز غير صحيح');
    }
    if (s.profile.status === 'blocked') {
      await this.sb.auth.signOut();
      this.cached = null;
      throw new BackendError('blocked', 'هذا الحساب موقوف. تواصل مع المسؤول.');
    }
    void this.rpc('touch_profile', { p_app_version: this.appVersion }).catch(() => undefined);
    this.emit('profiles');
    return s;
  }
  async signOut() {
    await this.sb.auth.signOut();
    this.cached = { at: Date.now(), session: null };
    this.lastReadToken = null;
    this.emit('profiles');
  }
  /** قراءة الهوية في الخادم (دالة id-read). القراءة نفسها تُحفظ هناك ويُرسل «رمزها» مع التسجيل */
  async readIdCard(image: string, _opts?: { demoName?: string }): Promise<IdReadResult> {
    const out = await this.invoke<{ isIdCard: boolean; card: IdCardFields | null; faceBox: IdReadResult['faceBox']; readToken: string | null }>('id-read', { image });
    this.lastReadToken = out.readToken ?? null;
    return { isIdCard: !!out.isIdCard, card: out.card ?? null, faceBox: out.faceBox ?? null };
  }
  async register(input: RegistrationInput): Promise<RegistrationResult> {
    const phone = normalizePhone(input.phone);
    if (!phone) throw new BackendError('invalid', 'رقم الهاتف غير صحيح');
    const pp = pinProblem(input.pin);
    if (pp) throw new BackendError('invalid', pp);
    if (nameTokens(input.typedName).length < 3) throw new BackendError('invalid', 'اكتب اسمك الثلاثي كاملاً');
    let res;
    try {
      res = await this.sb.auth.signUp({ email: phoneToEmail(phone), password: pinToPassword(input.pin), options: { data: { typed_name: input.typedName.trim() } } });
    } catch (e) {
      throw toBackendError(e);
    }
    if (res.error) {
      if (/already|exists|registered/i.test(res.error.message) || res.error.code === 'user_already_exists') {
        throw new BackendError('conflict', 'هذا الرقم مسجّل مسبقاً. استعمل «لدي حساب».');
      }
      if (/fetch|network/i.test(res.error.message)) throw new BackendError('offline', 'لا يوجد اتصال بالإنترنت');
      throw new BackendError('invalid', res.error.message);
    }
    const uid = res.data.user?.id;
    if (!uid || !res.data.session) throw new BackendError('invalid', 'تأكيد البريد مفعّل في Supabase Auth — يجب إطفاؤه (انظر supabase/README.md)');
    this.cached = null;
    // الصور: الهوية في حاوية خاصة (للمسؤولين فقط)، والوجه صورة شخصية
    let cardKey: string | null = null;
    if (input.cardImage?.startsWith('data:')) cardKey = await this.upload('id-cards', `${uid}/card-${rand()}.jpg`, input.cardImage).catch(() => null);
    const faceUrl = await this.avatarUrl(uid, input.faceImage, 'face', input.faceSmall).catch(() => null);
    const r = await this.rpc<Row>('register_profile', {
      p_typed_name: input.typedName, p_face_url: faceUrl, p_card_key: cardKey, p_read_token: this.lastReadToken,
    });
    this.lastReadToken = null;
    this.cached = null;
    void this.rpc('touch_profile', { p_app_version: this.appVersion }).catch(() => undefined);
    this.emit('profiles', 'verifications', 'notifications');
    return { profile: toProfile(r.profile), verification: toVerification(r.verification) };
  }
  async registerPushToken(token: string, platform: 'android' | 'ios' | 'web') {
    const kind = token.startsWith('ExponentPushToken') ? 'expo' : platform === 'web' || token.trim().startsWith('{') ? 'webpush' : 'fcm';
    await this.rpc('register_push_token', { p_kind: kind, p_token: token, p_platform: platform, p_device: null });
  }
  async myVerification() {
    await this.me();
    const rows = await this.rpc<Row[]>('my_verification');
    return rows?.[0] ? toVerification(rows[0]) : null;
  }
  async changePin(oldPin: string, newPin: string) {
    const p = await this.me();
    const check = await this.sb.auth.signInWithPassword({ email: phoneToEmail(p.phone), password: pinToPassword(oldPin) });
    if (check.error) throw new BackendError('bad_credentials', 'الرمز الحالي غير صحيح');
    const pp = pinProblem(newPin);
    if (pp) throw new BackendError('invalid', pp);
    const { error } = await this.sb.auth.updateUser({ password: pinToPassword(newPin) });
    if (error) throw toBackendError(error);
    this.emit('profiles');
  }
  async updateMyAvatar(url: string) {
    const s = await this.approved();
    const final = await this.avatarUrl(s.profile.id, url, 'avatar');
    await this.rpc('update_my_avatar', { p_url: final });
    this.cached = null;
    this.emit('profiles');
  }

  // ── الأفراد
  async listMembers() {
    return (await this.rpc<Row[]>('list_members')).map(toMember);
  }
  async addMember(input: MemberInput) {
    const rows = await this.rpc<Row[]>('add_member', {
      p_full_name: input.fullName, p_father_id: input.fatherId, p_branch: input.branch, p_default_weight: input.defaultWeight ?? 1, p_notes: input.notes ?? null,
    });
    this.emit('members');
    return { ...toMember(rows[0]!), notes: input.notes?.trim() || null };
  }
  async updateMember(id: number, patch: Partial<MemberInput> & { status?: MemberStatus }) {
    const rows = await this.rpc<Row[]>('update_member', { p_id: id, p_patch: patch });
    const notes = await this.rows(this.sb.from('member_notes').select('notes').eq('member_id', id));
    this.emit('members');
    return { ...toMember(rows[0]!), notes: notes[0]?.notes ?? null };
  }
  async avatars() {
    const out: Record<number, string> = {};
    for (const r of await this.rpc<Row[]>('member_avatars')) out[r.member_id] = r.avatar_url;
    return out;
  }

  // ── المناسبات
  async listEvents() {
    return (await this.rpc<Row[]>('list_events')).map(toEvent);
  }
  async createEvent(draft: EventDraft) {
    const e = toEvent(await this.rpc<Row>('create_event', { p_draft: draft }));
    this.emit('events');
    return e;
  }
  async updateEvent(id: string, patch: Partial<EventDraft>) {
    const e = toEvent(await this.rpc<Row>('update_event', { p_id: id, p_patch: patch }));
    this.emit('events');
    return e;
  }
  async publishEvent(id: string, participants: PublishParticipant[]) {
    const e = toEvent(await this.rpc<Row>('publish_event', { p_id: id, p_participants: participants }));
    this.emit('events', 'notifications');
    return e;
  }
  async setEventStatus(id: string, status: 'closed' | 'cancelled' | 'published') {
    const e = toEvent(await this.rpc<Row>('set_event_status', { p_id: id, p_status: status }));
    this.emit('events');
    return e;
  }
  async eventProgress(): Promise<EventProgress[]> {
    return (await this.rpc<Row[]>('event_progress')).map((r) => ({
      eventId: r.event_id, members: num(r.members), paidCount: num(r.paid_count), totalDue: num(r.total_due), collected: num(r.collected), percent: num(r.percent),
    }));
  }

  // ── حسابي
  async myDues() {
    const r = await this.rpc<Row>('my_dues');
    const lines: MyDueLine[] = (r.lines as Row[]).map((l) => ({
      event: toEvent(l.event), due: num(l.due), paid: num(l.paid), remaining: num(l.remaining), status: l.status, weight: num(l.weight),
      exemptReason: l.exempt_reason ?? null,
    }));
    return { lines, outstanding: num(r.outstanding), credit: num(r.credit), totalPaid: num(r.total_paid) };
  }
  async myPayments() {
    const s = await this.approved();
    if (!s.profile.memberId) return [];
    const mid = s.profile.memberId;
    return (await this.all((a, b) => this.sb.from('payments').select('*').eq('member_id', mid).order('created_at', { ascending: false }).range(a, b))).map(toPayment);
  }

  // ── المال
  async listDues(eventId?: string) {
    await this.approved();
    return (await this.all((a, b) => {
      let q = this.sb.from('event_dues').select('*');
      if (eventId) q = q.eq('event_id', eventId);
      return q.order('event_id').order('position').range(a, b);
    })).map(toDue);
  }
  async listPayments(filter: { memberId?: number; eventId?: string } = {}) {
    await this.approved();
    return (await this.all((a, b) => {
      let q = this.sb.from('payments').select('*');
      if (filter.memberId !== undefined) q = q.eq('member_id', filter.memberId);
      if (filter.eventId !== undefined) q = q.eq('event_id', filter.eventId);
      return q.order('created_at', { ascending: false }).order('receipt_no', { ascending: false }).range(a, b);
    })).map(toPayment);
  }
  async recordPayment(input: RecordPaymentInput) {
    const p = toPayment(await this.rpc<Row>('record_payment', {
      p_member_id: input.memberId, p_event_id: input.eventId, p_amount: input.amount, p_method: input.method, p_note: input.note ?? null,
      p_client_id: input.clientId ?? null,
    }));
    this.emit('payments', 'notifications');
    return p;
  }
  async reversePayment(id: string, reason: string) {
    const p = toPayment(await this.rpc<Row>('reverse_payment', { p_id: id, p_reason: reason }));
    this.emit('payments');
    return p;
  }
  async getPayment(id: string) {
    await this.approved();
    const rows = await this.rows(this.sb.from('payments').select('*').eq('id', id).limit(1));
    return rows[0] ? toPayment(rows[0]) : null;
  }
  async listClaims(status?: PaymentClaim['status']) {
    await this.approved();
    return (await this.all((a, b) => {
      let q = this.sb.from('payment_claims').select('*');
      if (status) q = q.eq('status', status);
      return q.order('created_at', { ascending: false }).range(a, b);
    })).map(toClaim);
  }
  async createClaim(input: { eventId: string | null; amount: number; toProfileId: string | null; note?: string | null }) {
    const c = toClaim(await this.rpc<Row>('create_claim', {
      p_event_id: input.eventId, p_amount: input.amount, p_to_profile_id: input.toProfileId, p_note: input.note ?? null,
    }));
    this.emit('claims', 'notifications');
    return c;
  }
  async resolveClaim(id: string, confirm: boolean) {
    const c = toClaim(await this.rpc<Row>('resolve_claim', { p_id: id, p_confirm: confirm }));
    this.emit('claims', 'payments', 'notifications');
    return c;
  }
  async listExpenses() {
    return (await this.rpc<Row[]>('list_expenses')).map(toExpense);
  }
  async addExpense(input: { amount: number; eventId: string | null; description: string }) {
    const x = toExpense(await this.rpc<Row>('add_expense', { p_amount: input.amount, p_event_id: input.eventId, p_description: input.description }));
    this.emit('expenses');
    return x;
  }
  async fund() {
    const r = (await this.rpc<Row[]>('fund_summary'))[0] ?? {};
    return { income: num(r.income), expenses: num(r.expenses), balance: num(r.balance) };
  }

  // ── الأخبار
  async listPosts() {
    await this.approved();
    return (await this.rows(this.sb.from('posts').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(500))).map(toPost);
  }
  async createPost(input: PostInput) {
    const p = toPost(await this.rpc<Row>('create_post', { p_input: input }));
    this.emit('posts', 'notifications');
    return p;
  }
  async deletePost(id: string) {
    await this.rpc('delete_post', { p_id: id });
    this.emit('posts');
  }

  // ── الدردشة
  async listConversations(): Promise<ConversationSummary[]> {
    const rows = await this.rpc<Row[]>('list_conversations');
    const lasts = await this.signChatMedia(rows.filter((r) => r.last).map((r) => toMessage(r.last)));
    const byConv = new Map(lasts.map((m) => [m.conversationId, m]));
    return rows.map((r) => ({
      id: r.id, kind: r.kind, title: r.title, branch: r.branch ?? null, memberIds: r.member_ids ?? null, readOnly: !!r.read_only,
      createdAt: iso(r.created_at), last: byConv.get(r.id) ?? null, unread: num(r.unread), size: num(r.size),
    }));
  }
  async listMessages(conversationId: string, before?: string, more?: { after?: string; ids?: string[] }) {
    const rows = await this.rpc<Row[]>('list_messages', {
      p_conv: conversationId, p_before: before ?? null, p_after: more?.after ?? null, p_ids: more?.ids ?? null,
    });
    return this.signChatMedia(rows.map(toMessage));
  }
  async sendMessage(conversationId: string, input: SendMessageInput) {
    let media = input.mediaUrl ?? null;
    if (media?.startsWith('data:')) {
      const uid = await this.uid();
      const f = dataUrlBytes(media);
      const path = uid && f ? await this.upload('chat', `${conversationId}/${uid}/${rand()}.${extOf(f.type)}`, media) : null;
      // المعاينة الصغيرة بجانب الصورة باسم ….t.jpg (تُشتق من المسار، فلا عمود جديد في القاعدة)
      if (path && input.kind === 'image' && input.thumbUrl?.startsWith('data:')) await this.upload('chat', thumbPath(path), input.thumbUrl).catch(() => null);
      media = path ? CHAT_PREFIX + path : null;
    }
    const m = toMessage(await this.rpc<Row>('send_message', {
      p_conv: conversationId, p_body: input.body, p_kind: input.kind ?? 'text', p_media_url: media, p_duration_ms: input.durationMs ?? null,
      p_reply_to: input.replyToId ?? null,
    }));
    this.emitChat({ conversationId, messageId: m.id, op: 'insert' });
    return (await this.signChatMedia([m]))[0]!;
  }
  async deleteMessage(id: string) {
    await this.rpc('delete_message', { p_id: id });
    this.emitChat({ messageId: id, op: 'update' });
  }
  async react(messageId: string, emoji: string) {
    await this.rpc('react', { p_message: messageId, p_emoji: emoji });
    this.emitChat({ messageId, op: 'reaction' });
  }
  async markRead(conversationId: string) {
    await this.rpc('mark_read', { p_conv: conversationId });
    this.emitChat({ conversationId, op: 'read' });
  }
  async openDirect(profileId: string) {
    const id = await this.rpc<string>('open_direct', { p_profile: profileId });
    this.emit('chat');
    return id;
  }

  // ── الإشعارات
  async listNotifications() {
    await this.me();
    return (await this.rows(this.sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(300))).map(toNotification);
  }
  async markNotificationsRead() {
    await this.rpc('mark_notifications_read');
    this.emit('notifications');
  }

  // ── الحسابات
  async listProfiles() {
    return (await this.rpc<Row[]>('list_profiles')).map(toProfile);
  }
  async directory() {
    return (await this.rpc<Row[]>('directory')).map((r) => ({
      id: r.id as string, memberId: (r.member_id ?? null) as number | null, displayName: r.display_name as string,
      avatarUrl: (r.avatar_url ?? null) as string | null, role: r.role as Role,
    }));
  }
  async setRole(profileId: string, role: Role, scope?: BranchKey[]) {
    await this.rpc('set_role', { p_profile: profileId, p_role: role, p_branches: scope ?? null });
    this.emit('profiles');
  }
  async setAccountStatus(profileId: string, status: Profile['status']) {
    await this.rpc('set_account_status', { p_profile: profileId, p_status: status });
    this.emit('profiles');
  }
  async resetPin(profileId: string) {
    const out = await this.invoke<{ pin: string }>('admin-users', { action: 'reset_pin', profileId });
    return out.pin;
  }
  async listVerifications() {
    const rows = await this.rpc<Row[]>('list_verifications');
    const keys = rows.map((r) => r.card_key as string | null).filter((k): k is string => !!k);
    const urls = new Map<string, string>();
    if (keys.length) {
      const { data } = await this.sb.storage.from('id-cards').createSignedUrls(keys, 600);
      for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
    }
    return rows.map((r) => ({ ...toVerification(r), cardImageUrl: r.card_key ? urls.get(r.card_key) ?? null : null }));
  }
  async decideVerification(id: string, approve: boolean, opts: { memberId?: number; note?: string } = {}) {
    const v = toVerification(await this.rpc<Row>('decide_verification', {
      p_id: id, p_approve: approve, p_member_id: opts.memberId ?? null, p_note: opts.note ?? null,
    }));
    this.emit('verifications', 'profiles', 'notifications');
    return v;
  }

  // ── الإعدادات والسجل
  async settings() {
    await this.approved();
    const rows = await this.rows(this.sb.from('app_settings').select('*').eq('id', 1));
    if (!rows[0]) throw new BackendError('not_found', 'الإعدادات غير موجودة');
    return toSettings(rows[0]);
  }
  async updateSettings(patch: Partial<AppSettings>) {
    const s = toSettings(await this.rpc<Row>('update_settings', { p_patch: patch }));
    this.emit('settings');
    return s;
  }
  async listAudit() {
    return (await this.rpc<Row[]>('list_audit')).map(toAudit);
  }
  async storageUsage(): Promise<StorageUsage> {
    const r = await this.rpc<Row>('storage_usage');
    return {
      dbBytes: num(r.dbBytes), dbLimit: num(r.dbLimit), filesBytes: num(r.filesBytes), filesLimit: num(r.filesLimit),
      buckets: ((r.buckets ?? []) as Row[]).map((b) => ({ bucket: String(b.bucket), bytes: num(b.bytes), count: num(b.count) })),
      percent: Number(r.percent ?? 0),
    };
  }

  /**
   * Realtime: قناة واحدة مشتركة (تُفتح مع أول مستمع وتُغلق مع آخرهم): نبضات change_ticks (بلا بيانات مالية)
   * + الرسائل والتفاعلات والإشعارات (تحميها RLS لكل مشترك). أحداث الدردشة تحمل معرّف الرسالة لتجلب الشاشة الجديد وحده.
   */
  subscribe(listener: ChangeListener) {
    this.listeners.add(listener);
    if (!this.channel) {
      const fan = (topic: ChangeTopic, detail?: ChangeDetail) => { for (const l of this.listeners) l(topic, detail); };
      this.channel = this.sb
        .channel(`albuomar-${rand()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'change_ticks' }, (p) => {
          const topic = (p.new as Row | null)?.topic as ChangeTopic | undefined;
          if (!topic || !TOPICS.has(topic)) return;
          if (topic === 'profiles') this.cached = null;
          fan(topic);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, (p) => {
          const row = ((p.new && Object.keys(p.new).length ? p.new : p.old) ?? {}) as Row;
          fan('chat', { conversationId: row.conversation_id, messageId: row.id, op: p.eventType === 'INSERT' ? 'insert' : 'update' });
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, (p) => {
          const row = ((p.new && Object.keys(p.new).length ? p.new : p.old) ?? {}) as Row;
          fan('chat', { messageId: row.message_id, op: 'reaction' });
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, () => fan('notifications'))
        .subscribe();
    }
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size && this.channel) {
        void this.sb.removeChannel(this.channel);
        this.channel = null;
      }
    };
  }
}
