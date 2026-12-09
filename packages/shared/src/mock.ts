import { allocate, DuesError } from './dues';
import { eventSummary, memberStatement } from './ledger';
import { verifyRegistration } from './match';
import { ROSTER } from './roster-data';
import { nameTokens } from './arabic';
import { formatIQD } from './format';
import type { BranchKey, Due } from './types';
import {
  DEFAULT_SETTINGS, effectivePayments, eventOrder, isStaff, normalizePhone, pinProblem,
  type AppEvent, type AppNotification, type AppSettings, type AuditEntry, type ChatMessage, type Conversation,
  type ConversationSummary, type EventDue, type EventProgress, type Expense, type IdVerification, type Member, type MyDueLine,
  type NotificationKind, type PaymentClaim, type PaymentRow, type Post, type Profile, type Role, type StorageUsage,
} from './model';
import { FREE_LIMITS } from './media';
import {
  BackendError, type Backend, type ChangeDetail, type ChangeListener, type ChangeTopic, type EventDraft, type MemberInput, type PostInput, type PublishParticipant,
  type RecordPaymentInput, type RegistrationInput, type RegistrationResult, type IdReadResult, type SendMessageInput, type Session,
} from './backend';

/**
 * خادم تجريبي كامل في الذاكرة: بيانات واقعية مبنية من قائمة البالغين الحقيقية (١٧٤) ومناسبات ودفعات مولّدة
 * بمولّد عشوائي ثابت البذرة (نفس النتيجة في كل تشغيل). يطبّق نفس الصلاحيات التي ستطبقها RLS:
 * الفرد لا يستلم دفعات غيره ولا أسماء الدافعين أبداً.
 */

export interface MockState {
  pushTokens?: { profileId: string; token: string; platform: 'android' | 'ios' | 'web'; at: string }[];
  members: Member[];
  profiles: Profile[];
  pins: Record<string, string>;
  scopes: Record<string, BranchKey[]>;
  events: AppEvent[];
  dues: EventDue[];
  payments: PaymentRow[];
  claims: PaymentClaim[];
  expenses: Expense[];
  posts: Post[];
  conversations: Conversation[];
  messages: ChatMessage[];
  reads: Record<string, string>;
  notifications: AppNotification[];
  verifications: IdVerification[];
  audit: AuditEntry[];
  settings: AppSettings;
  seq: number;
  receiptSeq: number;
  sessionId: string | null;
  clientIds: Record<string, string>;
}

/** حسابات تجريبية جاهزة (الرمز لكلها 135790) */
export const DEMO_PIN = '135790';
export const DEMO_ACCOUNTS = [
  { phone: '07700000001', label: 'صانع التطبيق (مدير)', role: 'admin' as Role },
  { phone: '07700000002', label: 'الشيخ', role: 'owner' as Role },
  { phone: '07700000003', label: 'أمين الصندوق', role: 'treasurer' as Role },
  { phone: '07700000004', label: 'مسؤول أسرة (الحاج قاسم)', role: 'collector' as Role },
  { phone: '07700000005', label: 'فرد', role: 'member' as Role },
];
export const DEVELOPER_PROFILE_ID = 'p_dev';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;

/** يبني الحالة التجريبية. now: لحظة «الآن» (للاختبارات) */
export function buildMockState(now = Date.now(), seed = 1446): MockState {
  const r = rng(seed);
  const iso = (offsetDays: number, hour = 10) => {
    const d = new Date(now + offsetDays * DAY);
    d.setHours(hour, Math.floor(r() * 60), 0, 0);
    return d.toISOString();
  };
  const st: MockState = {
    members: [], profiles: [], pins: {}, scopes: {}, events: [], dues: [], payments: [], claims: [], expenses: [], posts: [],
    conversations: [], messages: [], reads: {}, notifications: [], verifications: [], audit: [], settings: { ...DEFAULT_SETTINGS, contactPhone: '07700000002' },
    seq: 1000, receiptSeq: 1, sessionId: null, clientIds: {},
  };

  // ── الأفراد: القائمة الحقيقية. ثلاثة معفون دائماً (للعرض فقط)
  const exemptForever = new Set([5, 61, 120]);
  st.members = ROSTER.map((e, i) => ({
    id: e.no, fullName: e.name, fatherId: e.fatherNo, branch: e.branch, status: 'active',
    defaultWeight: exemptForever.has(e.no) ? 0 : 1, sortOrder: i + 1,
    notes: exemptForever.has(e.no) ? 'معفى دائماً — ظرف خاص (بيانات تجريبية)' : null, createdAt: iso(-120),
  }));

  // ── الحسابات
  const mkProfile = (id: string, memberId: number | null, role: Role, phone: string, name?: string): Profile => {
    const m = memberId ? st.members.find((x) => x.id === memberId)! : null;
    const p: Profile = {
      id, memberId, role, displayName: name ?? m!.fullName, phone, avatarUrl: null, status: 'approved',
      createdAt: iso(-100 + Math.floor(r() * 60)), lastSeenAt: iso(-Math.floor(r() * 5), 20), appVersion: '1.0.0',
    };
    st.profiles.push(p);
    st.pins[id] = DEMO_PIN;
    return p;
  };
  mkProfile(DEVELOPER_PROFILE_ID, null, 'admin', '07700000001', 'محمد حازم احمد');
  mkProfile('p_owner', 12, 'owner', '07700000002');
  mkProfile('p_treasurer', 30, 'treasurer', '07700000003');
  mkProfile('p_collector', ROSTER.find((x) => x.branch === 'qasim')!.no, 'collector', '07700000004');
  st.scopes['p_collector'] = ['qasim'];
  const demoMemberNo = 23;
  mkProfile('p_demo', demoMemberNo, 'member', '07700000005');
  const used = new Set([12, 30, ROSTER.find((x) => x.branch === 'qasim')!.no, demoMemberNo]);
  // نحو ثلثي البالغين مسجّلون
  for (const m of st.members) {
    if (used.has(m.id) || r() > 0.66) continue;
    mkProfile(`p_${m.id}`, m.id, 'member', `0770${String(1000000 + m.id * 37).slice(-7)}`);
  }

  // ── طلبات تسجيل بانتظار المراجعة
  const pendingSamples: { typed: string; card: [string, string, string] }[] = [];
  for (const m of st.members) {
    if (pendingSamples.length >= 3) break;
    if (st.profiles.some((p) => p.memberId === m.id) || m.id < 40) continue;
    const t = nameTokens(m.fullName);
    if (t.length < 3) continue;
    pendingSamples.push({ typed: m.fullName, card: [t[0]!, t[1]!, t[2]!] });
  }
  // حالة فرق حرف + حالة اسم غير موجود
  if (pendingSamples[1]) pendingSamples[1].typed = pendingSamples[1].typed.replace(/ه(\s|$)/, 'ة$1');
  pendingSamples.push({ typed: 'سعد كريم ناصر', card: ['سعد', 'كريم', 'ناصر'] });
  pendingSamples.forEach((s, i) => {
    const id = `p_new${i + 1}`;
    st.profiles.push({
      id, memberId: null, role: 'member', displayName: s.typed, phone: `0780000000${i + 1}`, avatarUrl: null, status: 'pending',
      createdAt: iso(-i, 9 + i), lastSeenAt: null, appVersion: '1.0.0',
    });
    st.pins[id] = DEMO_PIN;
    const claimed = new Set(st.profiles.filter((p) => p.memberId).map((p) => p.memberId!));
    const v = verifyRegistration({
      typedName: s.typed, card: { first: s.card[0], father: s.card[1], grandfather: s.card[2], surname: 'البو عمر' }, roster: ROSTER, claimed,
    });
    st.verifications.push({
      id: `v_${i + 1}`, profileId: id, typedName: s.typed, card: { first: s.card[0], father: s.card[1], grandfather: s.card[2], surname: 'البو عمر' },
      decision: v.decision === 'approve' ? 'review' : v.decision, reasons: v.decision === 'approve' ? [] : v.reasons,
      candidateIds: v.candidates.map((c) => c.no), memberId: v.memberNo, cardImageUrl: null, faceUrl: null, reviewedBy: null,
      reviewedAt: null, outcome: 'pending', rejectNote: null, createdAt: iso(-i, 9 + i),
    });
  });

  // ── المناسبات
  const ev = (id: string, e: Partial<AppEvent> & Pick<AppEvent, 'title' | 'body' | 'mode' | 'amount' | 'status'>, publishedDaysAgo: number | null): AppEvent => {
    const a: AppEvent = {
      id, method: 'exact', step: 250, deadline: null, beneficiary: null, confidential: false, createdBy: 'p_owner',
      createdAt: iso(-(publishedDaysAgo ?? 1) - 1), publishedAt: publishedDaysAgo === null ? null : iso(-publishedDaysAgo, 11), surplus: 0, ...e,
    };
    st.events.push(a);
    return a;
  };
  const active = st.members.filter((m) => m.status === 'active');
  const publish = (e: AppEvent, parts: PublishParticipant[]) => {
    const alloc = e.mode === 'per_person'
      ? allocate({ mode: 'perPerson', amount: e.amount, step: e.step, participants: parts.map((p) => ({ id: p.memberId, weight: p.weight })) })
      : allocate({ mode: 'total', method: e.method === 'exact' ? 'exact' : 'roundUp', amount: e.amount, step: e.step, participants: parts.map((p) => ({ id: p.memberId, weight: p.weight })) });
    e.surplus = alloc.surplus;
    alloc.shares.forEach((s, i) => st.dues.push({ eventId: e.id, memberId: s.id, weight: parts[i]!.weight, amount: s.amount, exemptReason: parts[i]!.exemptReason ?? null }));
  };
  const everyone = (): PublishParticipant[] => active.map((m) => ({ memberId: m.id, weight: m.defaultWeight, exemptReason: m.defaultWeight === 0 ? 'معفى دائماً' : null }));

  const e1 = ev('ev_1', { title: 'مساعدة زواج', body: 'مساهمة البو عمر في زواج أحد الأبناء. جزاكم الله خيراً.', mode: 'per_person', amount: 5000, status: 'closed', beneficiary: 'أهل العريس' }, 75);
  publish(e1, everyone());
  const e2 = ev('ev_2', {
    title: 'فاتحة المرحوم الحاج فلان', body: 'إنا لله وإنا إليه راجعون. مساهمة العشيرة في مصاريف الفاتحة.\n(بيانات تجريبية)', mode: 'per_person', amount: 10000,
    status: 'published', deadline: iso(-10), beneficiary: 'أهل المرحوم',
  }, 40);
  publish(e2, everyone());
  const e3 = ev('ev_3', {
    title: 'دية — قضية صلح', body: 'المبلغ المتفق عليه في الصلح، يُجمع من جميع البالغين بالتساوي مع تقريب الحصة لأقرب ألف. الفائض يذهب للصندوق.\n(بيانات تجريبية)',
    mode: 'total', method: 'round_up', amount: 25_000_000, step: 1000, status: 'published', deadline: iso(21), beneficiary: 'لجنة الصلح',
  }, 9);
  publish(e3, everyone());
  const e4 = ev('ev_4', {
    title: 'فصل عشائري', body: 'تفاصيل القضية عند الشيخ.', mode: 'total', method: 'exact', amount: 6_000_000, step: 250, status: 'published', deadline: iso(12),
    confidential: true,
  }, 2);
  // الطلاب والعاطلون بنصف حصة في هذا الفصل (مثال على الأوزان)
  publish(e4, everyone().map((p, i) => (i % 9 === 4 && p.weight ? { ...p, weight: 0.5, exemptReason: 'نصف حصة (طالب)' } : p)));
  ev('ev_5', { title: 'مساعدة علاج', body: 'مساعدة لأحد أبناء العشيرة في مصاريف العلاج.', mode: 'per_person', amount: 15000, status: 'draft' }, null);

  // ── الدفعات
  const staffIds = ['p_owner', 'p_treasurer', 'p_collector'];
  const pay = (memberId: number, eventId: string | null, amount: number, daysAgo: number, by?: string) => {
    const m = st.members.find((x) => x.id === memberId)!;
    const receivedBy = by ?? (m.branch === 'qasim' && r() < 0.7 ? 'p_collector' : staffIds[Math.floor(r() * 2)]!);
    st.payments.push({
      id: `pay_${st.receiptSeq}`, memberId, eventId, amount, method: r() < 0.85 ? 'cash' : 'transfer', receivedBy,
      receiptNo: st.receiptSeq++, note: null, reversesId: null, createdAt: iso(-daysAgo, 9 + Math.floor(r() * 10)),
    });
  };
  const dueOf = (eid: string, mid: number) => st.dues.find((d) => d.eventId === eid && d.memberId === mid)?.amount ?? 0;
  for (const m of active) {
    const isDemo = m.id === demoMemberNo;
    for (const [e, pFull, pPart, ago] of [[e1, 1, 0, 70], [e2, 0.9, 0.04, 35], [e3, 0.38, 0.12, 6], [e4, 0.15, 0.05, 1]] as const) {
      const due = dueOf(e.id, m.id);
      if (!due) continue;
      const x = r();
      if (isDemo) {
        if (e.id === 'ev_1' || e.id === 'ev_2') pay(m.id, e.id, due, ago - 1, 'p_treasurer');
        if (e.id === 'ev_3') pay(m.id, e.id, Math.floor(due / 2000) * 1000, 5, 'p_treasurer');
        continue;
      }
      if (x < pFull) pay(m.id, e.id, due, ago - Math.floor(r() * 4));
      else if (x < pFull + pPart) pay(m.id, e.id, Math.max(1000, Math.floor((due * (0.3 + r() * 0.4)) / 1000) * 1000), ago - Math.floor(r() * 4));
    }
  }
  // دفعة عامة ثم إلغاؤها بقيد عكسي (مثال على التصحيح)
  pay(40, null, 20000, 3, 'p_treasurer');
  const wrong = st.payments[st.payments.length - 1]!;
  st.payments.push({ ...wrong, id: `pay_${st.receiptSeq}`, receiptNo: st.receiptSeq++, reversesId: wrong.id, note: 'سُجّلت بالخطأ لغير صاحبها', createdAt: iso(-3, 18) });

  // ── «دفعتُ» بانتظار التأكيد
  const claimers = active.filter((m) => dueOf('ev_3', m.id) && !st.payments.some((p) => p.memberId === m.id && p.eventId === 'ev_3') && st.profiles.some((p) => p.memberId === m.id)).slice(0, 4);
  claimers.forEach((m, i) => st.claims.push({
    id: `cl_${i + 1}`, memberId: m.id, eventId: 'ev_3', amount: dueOf('ev_3', m.id), toProfileId: i % 2 ? 'p_treasurer' : 'p_collector',
    note: i === 0 ? 'سلّمته باليد بعد صلاة الجمعة' : null, status: 'pending', createdAt: iso(-i, 15), resolvedBy: null, resolvedAt: null, paymentId: null,
  }));

  // ── مصروفات
  st.expenses.push(
    { id: 'ex_1', amount: 870_000, eventId: 'ev_1', description: 'تسليم المساهمة لأهل العريس', spentBy: 'p_treasurer', createdAt: iso(-60) },
    { id: 'ex_2', amount: 1_450_000, eventId: 'ev_2', description: 'مصاريف الفاتحة (طعام وقهوة وإيجار)', spentBy: 'p_treasurer', createdAt: iso(-33) },
  );

  // ── الأخبار
  st.posts.push(
    { id: 'po_1', kind: 'announcement', title: 'أهلاً بكم في تطبيق البو عمر', body: 'من الآن تصلكم المبالغ والإعلانات هنا مباشرة. كل فرد يرى ما عليه فقط، ويصله إشعار فوري عند أي مناسبة.', place: null, startsAt: null, endsAt: null, eventId: null, pinned: true, createdBy: 'p_owner', createdAt: iso(-30) },
    { id: 'po_2', kind: 'obituary', title: 'وفاة الحاج فلان (تجريبي)', body: 'انتقل إلى رحمة الله تعالى. تُقام الفاتحة في المضيف لمدة ثلاثة أيام.', place: 'مضيف البو عمر', startsAt: iso(-41, 15), endsAt: iso(-38, 21), eventId: 'ev_2', pinned: false, createdBy: 'p_owner', createdAt: iso(-41) },
    { id: 'po_3', kind: 'announcement', title: 'اجتماع العشيرة', body: 'اجتماع عام لكل البالغين بعد صلاة الجمعة القادمة لمناقشة قضية الصلح.', place: 'مضيف البو عمر', startsAt: iso(4, 13), endsAt: null, eventId: 'ev_3', pinned: false, createdBy: 'p_owner', createdAt: iso(-8) },
    { id: 'po_4', kind: 'happy', title: 'مبارك التخرج', body: 'نبارك لأحد أبنائنا تخرّجه من كلية الهندسة. ألف مبروك.', place: null, startsAt: null, endsAt: null, eventId: null, pinned: false, createdBy: 'p_treasurer', createdAt: iso(-1) },
  );

  // ── الدردشة: الإعلانات، العشيرة، والفرعان الكبيران فقط (قرار محمد)
  st.conversations.push(
    { id: 'c_ann', kind: 'announcements', title: 'إعلانات الشيخ', branch: null, memberIds: null, readOnly: true, createdAt: iso(-100) },
    { id: 'c_tribe', kind: 'tribe', title: 'البو عمر', branch: null, memberIds: null, readOnly: false, createdAt: iso(-100) },
    { id: 'c_khalil', kind: 'branch', title: 'ذرية الحاج خليل', branch: 'khalil', memberIds: null, readOnly: false, createdAt: iso(-100) },
    { id: 'c_qasim', kind: 'branch', title: 'ذرية الحاج قاسم', branch: 'qasim', memberIds: null, readOnly: false, createdAt: iso(-100) },
  );
  const people = st.profiles.filter((p) => p.status === 'approved' && p.memberId);
  const say = (c: string, sender: string, body: string, daysAgo: number, hour: number) =>
    st.messages.push({ id: `m_${st.seq++}`, conversationId: c, senderId: sender, kind: 'text', body, mediaUrl: null, durationMs: null, replyToId: null, createdAt: iso(-daysAgo, hour), editedAt: null, deletedAt: null, reactions: {} });
  say('c_ann', 'p_owner', 'السلام عليكم. نُشرت مناسبة «دية — قضية صلح». تجدون حصة كل واحد في التطبيق.', 9, 11);
  say('c_ann', 'p_owner', 'اجتماع العشيرة بعد صلاة الجمعة القادمة في المضيف.', 8, 12);
  const lines = ['السلام عليكم ورحمة الله', 'وعليكم السلام ورحمة الله وبركاته', 'الله يرحم الحاج ويجعل مثواه الجنة', 'جزاكم الله خير على التطبيق، صار كلشي واضح', 'متى الاجتماع بالضبط؟', 'بعد صلاة الجمعة إن شاء الله', 'تم الدفع، الله يتقبل', 'الله يجزيكم خير'];
  lines.forEach((t, i) => say('c_tribe', i === 5 ? 'p_owner' : people[(i * 7) % people.length]!.id, t, 8 - i, 12 + (i % 8)));
  say('c_khalil', people.find((p) => st.members.find((m) => m.id === p.memberId)?.branch === 'khalil')!.id, 'يا جماعة منو يجمع من بيت خليل هالمرة؟', 4, 19);
  say('c_khalil', 'p_treasurer', 'آني أجمع، تواصلوا وياي بأي وقت', 4, 20);
  say('c_qasim', 'p_collector', 'إخوان بيت الحاج قاسم، اللي يريد يسلّم الدية يجيني للمضيف أو أجيه للبيت', 5, 18);
  st.messages.at(-1)!.reactions = { '👍': people.slice(0, 5).map((p) => p.id) };
  // قرأ الفرد التجريبي القديم فقط
  st.reads[`p_demo|c_tribe`] = iso(-4, 23);
  st.reads[`p_demo|c_ann`] = iso(-8, 23);

  // ── إشعارات الفرد التجريبي
  const note = (profileId: string, kind: NotificationKind, title: string, body: string, link: string | null, daysAgo: number, read: boolean) =>
    st.notifications.push({ id: `n_${st.seq++}`, profileId, kind, title, body, link, createdAt: iso(-daysAgo, 11), readAt: read ? iso(-daysAgo, 12) : null });
  note('p_demo', 'due', 'مناسبة جديدة: دية — قضية صلح', `عليك ${formatIQD(dueOf('ev_3', demoMemberNo))}`, '/event/ev_3', 9, true);
  note('p_demo', 'payment', 'وصلت دفعتك', 'سُجّلت دفعة لمناسبة «دية — قضية صلح». الوصل في التطبيق.', '/dues', 5, true);
  note('p_demo', 'due', 'مناسبة جديدة: فصل عشائري', `عليك ${formatIQD(dueOf('ev_4', demoMemberNo))}`, '/event/ev_4', 2, false);
  note('p_demo', 'post', 'مبارك التخرج', 'نبارك لأحد أبنائنا تخرّجه…', '/news', 1, false);

  // ── السجل
  const log = (actorId: string, action: string, summary: string, daysAgo: number) => st.audit.push({ id: `a_${st.seq++}`, actorId, action, summary, target: null, at: iso(-daysAgo, 12) });
  log('p_owner', 'event.publish', 'نشر مناسبة «مساعدة زواج»', 75);
  log('p_owner', 'event.publish', 'نشر مناسبة «فاتحة المرحوم الحاج فلان»', 40);
  log('p_owner', 'event.close', 'أغلق مناسبة «مساعدة زواج»', 60);
  log('p_owner', 'event.publish', 'نشر مناسبة «دية — قضية صلح»', 9);
  log('p_treasurer', 'payment.reverse', 'ألغى دفعة بقيد عكسي: سُجّلت بالخطأ لغير صاحبها', 3);
  log('p_owner', 'event.publish', 'نشر مناسبة «فصل عشائري»', 2);
  st.audit.reverse();
  return st;
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export interface MockOptions {
  state?: MockState;
  now?: () => number;
  /** تأخير مصطنع بالمللي ثانية ليشبه الشبكة */
  latencyMs?: number;
  /** يُستدعى بعد كل تغيير (للحفظ المحلي) */
  onChange?: (state: MockState) => void;
}

export class MockBackend implements Backend {
  readonly kind = 'mock' as const;
  private st: MockState;
  private now: () => number;
  private latency: number;
  private listeners = new Set<ChangeListener>();
  private onChange?: (s: MockState) => void;

  constructor(opts: MockOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.st = opts.state ? clone(opts.state) : buildMockState(this.now());
    // حالة محفوظة من نسخة أقدم: إعدادات جديدة بقيمها الافتراضية
    this.st.settings = { ...DEFAULT_SETTINGS, ...this.st.settings };
    this.latency = opts.latencyMs ?? 0;
    this.onChange = opts.onChange;
  }

  /** نسخة من الحالة (للحفظ) */
  snapshot(): MockState {
    return clone(this.st);
  }

  // ── أدوات داخلية
  private async wait(ms?: number) {
    const d = this.latency ? (ms ?? this.latency) : 0;
    if (d) await new Promise((res) => setTimeout(res, d));
  }
  private ts() {
    return new Date(this.now()).toISOString();
  }
  private id(prefix: string) {
    return `${prefix}_${this.st.seq++}`;
  }
  private emit(...topics: ChangeTopic[]) {
    this.onChange?.(this.st);
    for (const t of topics) for (const l of this.listeners) l(t);
  }
  private emitChat(detail: ChangeDetail) {
    this.onChange?.(this.st);
    for (const l of this.listeners) l('chat', detail);
  }
  private me(): Profile {
    const p = this.st.profiles.find((x) => x.id === this.st.sessionId);
    if (!p) throw new BackendError('unauthenticated', 'سجّل الدخول أولاً');
    if (p.status === 'blocked') throw new BackendError('blocked', 'الحساب موقوف');
    return p;
  }
  private approved(): Profile {
    const p = this.me();
    if (p.status !== 'approved') throw new BackendError('pending', 'الحساب بانتظار الموافقة');
    return p;
  }
  private staff(): Profile {
    const p = this.approved();
    if (!isStaff(p.role)) throw new BackendError('forbidden', 'هذه العملية للمسؤولين فقط');
    return p;
  }
  private scopeOf(p: Profile): Session['scope'] {
    if (isStaff(p.role)) return 'all';
    if (p.role === 'collector') return this.st.scopes[p.id] ?? [];
    return null;
  }
  private inScope(p: Profile, memberId: number) {
    const s = this.scopeOf(p);
    if (s === 'all') return true;
    if (!s) return false;
    const m = this.st.members.find((x) => x.id === memberId);
    return !!m && s.includes(m.branch);
  }
  private log(action: string, summary: string, target: string | null = null) {
    this.st.audit.unshift({ id: this.id('a'), actorId: this.st.sessionId ?? 'system', action, summary, target, at: this.ts() });
  }
  private notify(profileId: string, kind: NotificationKind, title: string, body: string, link: string | null) {
    this.st.notifications.push({ id: this.id('n'), profileId, kind, title, body, link, createdAt: this.ts(), readAt: null });
  }
  private profileOfMember(memberId: number) {
    return this.st.profiles.find((p) => p.memberId === memberId && p.status === 'approved');
  }
  private liveDues(): Due[] {
    const ok = new Set(this.st.events.filter((e) => e.status === 'published' || e.status === 'closed').map((e) => e.id));
    return this.st.dues.filter((d) => ok.has(d.eventId));
  }
  private statementOf(memberId: number) {
    return memberStatement(memberId, eventOrder(this.st.events), this.liveDues(), effectivePayments(this.st.payments));
  }
  private session_(p: Profile): Session {
    return { profile: clone(p), member: p.memberId ? clone(this.st.members.find((m) => m.id === p.memberId)!) : null, scope: this.scopeOf(p) };
  }

  // ── الجلسة
  async session() {
    await this.wait();
    const p = this.st.profiles.find((x) => x.id === this.st.sessionId);
    return p ? this.session_(p) : null;
  }
  async signIn(phone: string, pin: string) {
    await this.wait();
    const n = normalizePhone(phone);
    const p = n ? this.st.profiles.find((x) => x.phone === n) : undefined;
    if (!p || this.st.pins[p.id] !== pin) throw new BackendError('bad_credentials', 'رقم الهاتف أو الرمز غير صحيح');
    if (p.status === 'blocked') throw new BackendError('blocked', 'هذا الحساب موقوف. تواصل مع المسؤول.');
    this.st.sessionId = p.id;
    p.lastSeenAt = this.ts();
    this.emit('profiles');
    return this.session_(p);
  }
  async signOut() {
    this.st.sessionId = null;
    this.emit('profiles');
  }
  /** محاكاة: لا قراءة حقيقية بلا خادم. تعيد الاسم المكتوب كأنه مقروء، وتعلّم النتيجة «تجريبية». */
  async readIdCard(image: string, opts?: { demoName?: string }): Promise<IdReadResult> {
    await this.wait(900);
    if (!image) return { isIdCard: false, card: null, faceBox: null, simulated: true };
    const t = (opts?.demoName ?? '').trim().split(/\s+/).filter(Boolean);
    const card = t.length >= 3 ? { first: t[0]!, father: t[1]!, grandfather: t[2]!, surname: t.slice(3).join(' ') || undefined } : null;
    return { isIdCard: true, card, faceBox: null, simulated: true };
  }
  async registerPushToken(token: string, platform: 'android' | 'ios' | 'web') {
    await this.wait();
    const p = this.me();
    this.st.pushTokens = [...(this.st.pushTokens ?? []).filter((x) => x.token !== token), { profileId: p.id, token, platform, at: this.ts() }];
  }
  async register(input: RegistrationInput): Promise<RegistrationResult> {
    await this.wait();
    const phone = normalizePhone(input.phone);
    if (!phone) throw new BackendError('invalid', 'رقم الهاتف غير صحيح');
    const pp = pinProblem(input.pin);
    if (pp) throw new BackendError('invalid', pp);
    if (this.st.profiles.some((p) => p.phone === phone)) throw new BackendError('conflict', 'هذا الرقم مسجّل مسبقاً. استعمل «لدي حساب».');
    const claimed = new Set(this.st.profiles.filter((p) => p.memberId && p.status !== 'rejected').map((p) => p.memberId!));
    const v = verifyRegistration({ typedName: input.typedName, card: input.card, roster: this.rosterView(), claimed });
    if (v.reasons.includes('typed_incomplete')) throw new BackendError('invalid', 'اكتب اسمك الثلاثي كاملاً');
    const auto = v.decision === 'approve' && this.st.settings.autoApproveExact;
    const profile: Profile = {
      id: this.id('p'), memberId: auto ? v.memberNo : null, role: 'member', displayName: input.typedName.trim(), phone,
      avatarUrl: auto ? input.faceImage : null, status: auto ? 'approved' : 'pending', createdAt: this.ts(), lastSeenAt: this.ts(), appVersion: '1.0.0',
    };
    if (auto) profile.displayName = this.st.members.find((m) => m.id === v.memberNo)!.fullName;
    this.st.profiles.push(profile);
    this.st.pins[profile.id] = input.pin;
    const verification: IdVerification = {
      id: this.id('v'), profileId: profile.id, typedName: input.typedName.trim(), card: input.card, decision: v.decision, reasons: v.reasons,
      candidateIds: v.candidates.map((c) => c.no), memberId: v.memberNo, cardImageUrl: input.cardImage, faceUrl: input.faceImage,
      reviewedBy: auto ? 'system' : null, reviewedAt: auto ? this.ts() : null, outcome: auto ? 'approved' : 'pending', rejectNote: null, createdAt: this.ts(),
    };
    this.st.verifications.push(verification);
    this.st.sessionId = profile.id;
    if (auto) this.notify(profile.id, 'account', 'أهلاً بك في البو عمر', 'تم التحقق من هويتك وتفعيل حسابك.', '/');
    for (const s of this.st.profiles.filter((p) => isStaff(p.role) && p.status === 'approved' && !auto)) {
      this.notify(s.id, 'account', 'طلب تسجيل جديد', `${profile.displayName} ينتظر المراجعة`, '/requests');
    }
    this.log('account.register', `${auto ? 'سجّل وقُبل تلقائياً' : 'طلب تسجيل'}: ${profile.displayName}`, profile.id);
    this.emit('profiles', 'verifications', 'notifications');
    return { profile: clone(profile), verification: clone(verification) };
  }
  private rosterView() {
    return this.st.members.filter((m) => m.status === 'active').map((m) => ({ no: m.id, name: m.fullName, fatherNo: m.fatherId, branch: m.branch }));
  }
  async myVerification() {
    await this.wait();
    const p = this.me();
    const v = this.st.verifications.filter((x) => x.profileId === p.id).at(-1);
    return v ? { ...clone(v), cardImageUrl: null } : null;
  }
  async changePin(oldPin: string, newPin: string) {
    const p = this.me();
    if (this.st.pins[p.id] !== oldPin) throw new BackendError('bad_credentials', 'الرمز الحالي غير صحيح');
    const pp = pinProblem(newPin);
    if (pp) throw new BackendError('invalid', pp);
    this.st.pins[p.id] = newPin;
    this.emit('profiles');
  }
  async updateMyAvatar(url: string) {
    const p = this.approved();
    p.avatarUrl = url;
    this.emit('profiles');
  }

  // ── الأفراد
  async listMembers() {
    await this.wait();
    const p = this.approved();
    const staff = isStaff(p.role);
    return this.st.members
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((m) => ({ ...m, notes: staff || (p.role === 'collector' && this.inScope(p, m.id)) ? m.notes : null }));
  }
  async addMember(input: MemberInput) {
    this.staff();
    const name = input.fullName.trim().replace(/\s+/g, ' ');
    if (nameTokens(name).length < 3) throw new BackendError('invalid', 'اكتب الاسم الثلاثي كاملاً');
    if (this.st.members.some((m) => m.fullName === name && m.status !== 'inactive')) throw new BackendError('conflict', 'هذا الاسم موجود مسبقاً');
    if (input.fatherId && !this.st.members.some((m) => m.id === input.fatherId)) throw new BackendError('invalid', 'الأب غير موجود في القائمة');
    const id = Math.max(...this.st.members.map((m) => m.id)) + 1;
    // يوضع بعد آخر فرد من أسرته (أو آخر فرعه) ليبقى ترتيب الأسر
    const fam = this.st.members.filter((m) => (input.fatherId ? m.fatherId === input.fatherId || m.id === input.fatherId : m.branch === input.branch));
    const after = fam.length ? Math.max(...fam.map((m) => m.sortOrder)) : Math.max(...this.st.members.map((m) => m.sortOrder));
    for (const m of this.st.members) if (m.sortOrder > after) m.sortOrder++;
    const m: Member = {
      id, fullName: name, fatherId: input.fatherId, branch: input.branch, status: 'active', defaultWeight: input.defaultWeight ?? 1,
      sortOrder: after + 1, notes: input.notes ?? null, createdAt: this.ts(),
    };
    this.st.members.push(m);
    this.log('member.add', `أضاف بالغاً جديداً: ${name}`, String(id));
    this.emit('members');
    return clone(m);
  }
  async updateMember(id: number, patch: Partial<MemberInput> & { status?: Member['status'] }) {
    this.staff();
    const m = this.st.members.find((x) => x.id === id);
    if (!m) throw new BackendError('not_found', 'الفرد غير موجود');
    if (patch.fatherId === id) throw new BackendError('invalid', 'لا يكون الفرد أباً لنفسه');
    if (patch.fullName !== undefined) {
      const name = patch.fullName.trim().replace(/\s+/g, ' ');
      if (nameTokens(name).length < 3) throw new BackendError('invalid', 'اكتب الاسم الثلاثي كاملاً');
      m.fullName = name;
    }
    if (patch.fatherId !== undefined) m.fatherId = patch.fatherId;
    if (patch.branch) m.branch = patch.branch;
    if (patch.defaultWeight !== undefined) m.defaultWeight = patch.defaultWeight;
    if (patch.notes !== undefined) m.notes = patch.notes;
    if (patch.status) m.status = patch.status;
    this.log('member.update', `عدّل بيانات ${m.fullName}`, String(id));
    this.emit('members');
    return clone(m);
  }
  async avatars() {
    await this.wait();
    this.approved();
    const out: Record<number, string> = {};
    for (const p of this.st.profiles) if (p.memberId && p.avatarUrl && p.status === 'approved') out[p.memberId] = p.avatarUrl;
    return out;
  }

  // ── المناسبات
  async listEvents() {
    await this.wait();
    const p = this.approved();
    const staff = isStaff(p.role);
    return this.st.events
      .filter((e) => staff || e.status !== 'draft')
      .map((e) => (e.confidential && !staff ? { ...e, body: 'تفاصيل هذه المناسبة عند الشيخ.', beneficiary: null } : { ...e }))
      .sort((a, b) => (b.publishedAt ?? b.createdAt).localeCompare(a.publishedAt ?? a.createdAt));
  }
  private validateDraft(d: Partial<EventDraft>) {
    if (d.title !== undefined && !d.title.trim()) throw new BackendError('invalid', 'اكتب عنوان المناسبة');
    if (d.amount !== undefined && (!Number.isSafeInteger(d.amount) || d.amount <= 0)) throw new BackendError('invalid', 'المبلغ غير صحيح');
    if (d.step !== undefined && (!Number.isSafeInteger(d.step) || d.step <= 0)) throw new BackendError('invalid', 'فئة التقريب غير صحيحة');
  }
  async createEvent(draft: EventDraft) {
    const p = this.staff();
    this.validateDraft(draft);
    const e: AppEvent = { ...draft, title: draft.title.trim(), id: this.id('ev'), status: 'draft', createdBy: p.id, createdAt: this.ts(), publishedAt: null, surplus: 0 };
    this.st.events.push(e);
    this.log('event.create', `أنشأ مسودة «${e.title}»`, e.id);
    this.emit('events');
    return clone(e);
  }
  async updateEvent(id: string, patch: Partial<EventDraft>) {
    this.staff();
    const e = this.st.events.find((x) => x.id === id);
    if (!e) throw new BackendError('not_found', 'المناسبة غير موجودة');
    // بعد النشر: النص والموعد فقط (المبالغ ثابتة — تُلغى وتُنشأ من جديد إن لزم)
    const money: (keyof EventDraft)[] = ['amount', 'mode', 'method', 'step'];
    if (e.status !== 'draft' && money.some((k) => patch[k] !== undefined && patch[k] !== e[k])) {
      throw new BackendError('conflict', 'لا يمكن تغيير المبلغ بعد النشر. ألغِ المناسبة وأنشئ غيرها.');
    }
    this.validateDraft(patch);
    Object.assign(e, patch);
    this.log('event.update', `عدّل «${e.title}»`, id);
    this.emit('events');
    return clone(e);
  }
  async publishEvent(id: string, participants: PublishParticipant[]) {
    this.staff();
    const e = this.st.events.find((x) => x.id === id);
    if (!e) throw new BackendError('not_found', 'المناسبة غير موجودة');
    if (e.status !== 'draft') throw new BackendError('conflict', 'المناسبة منشورة مسبقاً');
    for (const p of participants) if (!this.st.members.some((m) => m.id === p.memberId && m.status === 'active')) throw new BackendError('invalid', `فرد غير فعّال: ${p.memberId}`);
    let alloc;
    try {
      const parts = participants.map((p) => ({ id: p.memberId, weight: p.weight }));
      alloc = e.mode === 'per_person'
        ? allocate({ mode: 'perPerson', amount: e.amount, step: e.step, participants: parts })
        : allocate({ mode: 'total', method: e.method === 'exact' ? 'exact' : 'roundUp', amount: e.amount, step: e.step, participants: parts });
    } catch (err) {
      if (err instanceof DuesError) throw new BackendError('invalid', err.message);
      throw err;
    }
    alloc.shares.forEach((s, i) => this.st.dues.push({ eventId: id, memberId: s.id, weight: participants[i]!.weight, amount: s.amount, exemptReason: participants[i]!.exemptReason ?? null }));
    e.status = 'published';
    e.publishedAt = this.ts();
    e.surplus = alloc.surplus;
    for (const s of alloc.shares) {
      const prof = this.profileOfMember(s.id);
      if (!prof) continue;
      this.notify(prof.id, 'due', `مناسبة جديدة: ${e.title}`, s.amount ? `عليك ${formatIQD(s.amount)}` : 'أنت معفى من هذه المناسبة', `/event/${id}`);
    }
    this.log('event.publish', `نشر «${e.title}» على ${alloc.payers} فرداً بمجموع ${formatIQD(alloc.total)}`, id);
    this.emit('events', 'notifications');
    return clone(e);
  }
  async setEventStatus(id: string, status: 'closed' | 'cancelled' | 'published') {
    this.staff();
    const e = this.st.events.find((x) => x.id === id);
    if (!e) throw new BackendError('not_found', 'المناسبة غير موجودة');
    if (e.status === 'draft' && status !== 'cancelled') throw new BackendError('conflict', 'انشر المسودة أولاً');
    if (e.status === 'cancelled') throw new BackendError('conflict', 'المناسبة ملغاة');
    e.status = status;
    this.log(`event.${status}`, `${status === 'closed' ? 'أغلق' : status === 'cancelled' ? 'ألغى' : 'أعاد فتح'} «${e.title}»`, id);
    this.emit('events');
    return clone(e);
  }
  async eventProgress(): Promise<EventProgress[]> {
    await this.wait();
    const p = this.approved();
    if (!isStaff(p.role) && !this.st.settings.showCollectedPercent) return [];
    const statements = this.st.members.map((m) => this.statementOf(m.id));
    return eventOrder(this.st.events).map((id) => {
      const s = eventSummary(id, statements);
      return { eventId: id, members: s.members - s.exempt, paidCount: s.paid, totalDue: s.totalDue, collected: s.collected, percent: s.percent };
    });
  }

  // ── حسابي
  async myDues() {
    await this.wait();
    const p = this.approved();
    if (!p.memberId) return { lines: [], outstanding: 0, credit: 0, totalPaid: 0 };
    const s = this.statementOf(p.memberId);
    const events = await this.listEvents();
    const lines: MyDueLine[] = s.lines.map((l) => {
      const d = this.st.dues.find((x) => x.eventId === l.eventId && x.memberId === p.memberId)!;
      return { event: events.find((e) => e.id === l.eventId)!, due: l.due, paid: l.paid, remaining: l.remaining, status: l.status, weight: d.weight, exemptReason: d.exemptReason };
    }).reverse();
    return { lines, outstanding: s.outstanding, credit: s.credit, totalPaid: s.totalPaid };
  }
  async myPayments() {
    await this.wait();
    const p = this.approved();
    return this.st.payments.filter((x) => x.memberId === p.memberId).map(clone).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ── المال
  async listDues(eventId?: string) {
    await this.wait();
    const p = this.approved();
    return this.st.dues
      .filter((d) => (!eventId || d.eventId === eventId) && (d.memberId === p.memberId || this.inScope(p, d.memberId)))
      .map(clone);
  }
  async listPayments(filter: { memberId?: number; eventId?: string } = {}) {
    await this.wait();
    const p = this.approved();
    return this.st.payments
      .filter((x) => (x.memberId === p.memberId || this.inScope(p, x.memberId)) && (filter.memberId === undefined || x.memberId === filter.memberId) && (filter.eventId === undefined || x.eventId === filter.eventId))
      .map(clone)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async getPayment(id: string) {
    await this.wait();
    const p = this.approved();
    const x = this.st.payments.find((y) => y.id === id);
    if (!x || (x.memberId !== p.memberId && !this.inScope(p, x.memberId))) return null;
    return clone(x);
  }
  async recordPayment(input: RecordPaymentInput) {
    await this.wait();
    const p = this.approved();
    if (input.clientId && this.st.clientIds[input.clientId]) return clone(this.st.payments.find((x) => x.id === this.st.clientIds[input.clientId!])!);
    if (!this.inScope(p, input.memberId)) throw new BackendError('forbidden', 'لا تملك صلاحية التسجيل لهذا الفرد');
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new BackendError('invalid', 'المبلغ غير صحيح');
    const m = this.st.members.find((x) => x.id === input.memberId);
    if (!m) throw new BackendError('not_found', 'الفرد غير موجود');
    if (input.eventId) {
      const e = this.st.events.find((x) => x.id === input.eventId);
      if (!e || e.status === 'draft' || e.status === 'cancelled') throw new BackendError('invalid', 'المناسبة غير متاحة للدفع');
    }
    const row: PaymentRow = {
      id: this.id('pay'), memberId: input.memberId, eventId: input.eventId, amount: input.amount, method: input.method, receivedBy: p.id,
      receiptNo: this.st.receiptSeq++, note: input.note?.trim() || null, reversesId: null, createdAt: this.ts(),
    };
    this.st.payments.push(row);
    if (input.clientId) this.st.clientIds[input.clientId] = row.id;
    const prof = this.profileOfMember(m.id);
    const ev = input.eventId ? this.st.events.find((x) => x.id === input.eventId) : null;
    if (prof) this.notify(prof.id, 'payment', 'وصلت دفعتك', `${formatIQD(input.amount)}${ev ? ` لمناسبة «${ev.title}»` : ''} — وصل رقم ${row.receiptNo}`, `/receipt/${row.id}`);
    this.log('payment.record', `سجّل ${formatIQD(input.amount)} من ${m.fullName}${ev ? ` لـ«${ev.title}»` : ' (دفعة عامة)'}`, row.id);
    this.emit('payments', 'notifications');
    return clone(row);
  }
  async reversePayment(id: string, reason: string) {
    const p = this.staff();
    const orig = this.st.payments.find((x) => x.id === id);
    if (!orig) throw new BackendError('not_found', 'الدفعة غير موجودة');
    if (orig.reversesId) throw new BackendError('conflict', 'هذا قيد عكسي أصلاً');
    if (this.st.payments.some((x) => x.reversesId === id)) throw new BackendError('conflict', 'أُلغيت هذه الدفعة مسبقاً');
    if (!reason.trim()) throw new BackendError('invalid', 'اكتب سبب الإلغاء');
    const row: PaymentRow = { ...orig, id: this.id('pay'), receiptNo: this.st.receiptSeq++, receivedBy: p.id, reversesId: id, note: reason.trim(), createdAt: this.ts() };
    this.st.payments.push(row);
    const m = this.st.members.find((x) => x.id === orig.memberId)!;
    this.log('payment.reverse', `ألغى الوصل ${orig.receiptNo} (${m.fullName}): ${reason.trim()}`, id);
    this.emit('payments');
    return clone(row);
  }
  async listClaims(status?: PaymentClaim['status']) {
    await this.wait();
    const p = this.approved();
    return this.st.claims
      .filter((c) => (!status || c.status === status) && (c.memberId === p.memberId || this.inScope(p, c.memberId)))
      .map(clone)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async createClaim(input: { eventId: string | null; amount: number; toProfileId: string | null; note?: string | null }) {
    const p = this.approved();
    if (!p.memberId) throw new BackendError('forbidden', 'حسابك غير مرتبط بفرد');
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new BackendError('invalid', 'المبلغ غير صحيح');
    if (this.st.claims.some((c) => c.memberId === p.memberId && c.eventId === input.eventId && c.status === 'pending')) {
      throw new BackendError('conflict', 'لديك تبليغ سابق بانتظار التأكيد لهذه المناسبة');
    }
    const c: PaymentClaim = {
      id: this.id('cl'), memberId: p.memberId, eventId: input.eventId, amount: input.amount, toProfileId: input.toProfileId, note: input.note?.trim() || null,
      status: 'pending', createdAt: this.ts(), resolvedBy: null, resolvedAt: null, paymentId: null,
    };
    this.st.claims.push(c);
    const targets = input.toProfileId ? [input.toProfileId] : this.st.profiles.filter((x) => x.role === 'treasurer').map((x) => x.id);
    for (const t of targets) this.notify(t, 'claim', 'تبليغ دفع', `${p.displayName} يقول إنه سلّم ${formatIQD(input.amount)}`, '/claims');
    this.emit('claims', 'notifications');
    return clone(c);
  }
  async resolveClaim(id: string, confirm: boolean) {
    const p = this.approved();
    const c = this.st.claims.find((x) => x.id === id);
    if (!c) throw new BackendError('not_found', 'التبليغ غير موجود');
    if (!this.inScope(p, c.memberId)) throw new BackendError('forbidden', 'لا تملك صلاحية تأكيد هذا التبليغ');
    if (c.status !== 'pending') throw new BackendError('conflict', 'عولج هذا التبليغ مسبقاً');
    if (confirm) {
      const pay = await this.recordPayment({ memberId: c.memberId, eventId: c.eventId, amount: c.amount, method: 'cash', note: c.note });
      c.paymentId = pay.id;
    } else {
      const prof = this.profileOfMember(c.memberId);
      if (prof) this.notify(prof.id, 'claim', 'لم يُؤكَّد تبليغك', 'لم يجد المستلم هذا المبلغ. تواصل معه.', '/dues');
    }
    c.status = confirm ? 'confirmed' : 'rejected';
    c.resolvedBy = p.id;
    c.resolvedAt = this.ts();
    this.emit('claims', 'notifications');
    return clone(c);
  }
  async listExpenses() {
    await this.wait();
    this.staff();
    return this.st.expenses.map(clone).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async addExpense(input: { amount: number; eventId: string | null; description: string }) {
    const p = this.staff();
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new BackendError('invalid', 'المبلغ غير صحيح');
    if (!input.description.trim()) throw new BackendError('invalid', 'اكتب وصف المصروف');
    const x: Expense = { id: this.id('ex'), amount: input.amount, eventId: input.eventId, description: input.description.trim(), spentBy: p.id, createdAt: this.ts() };
    this.st.expenses.push(x);
    this.log('expense.add', `صرف ${formatIQD(input.amount)}: ${x.description}`, x.id);
    this.emit('expenses');
    return clone(x);
  }
  async fund() {
    await this.wait();
    this.staff();
    const income = effectivePayments(this.st.payments).reduce((a, x) => a + x.amount, 0);
    const expenses = this.st.expenses.reduce((a, x) => a + x.amount, 0);
    return { income, expenses, balance: income - expenses };
  }

  // ── الأخبار
  async listPosts() {
    await this.wait();
    this.approved();
    return this.st.posts.map(clone).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
  }
  async createPost(input: PostInput) {
    const p = this.staff();
    if (!input.title.trim()) throw new BackendError('invalid', 'اكتب العنوان');
    const post: Post = {
      id: this.id('po'), kind: input.kind, title: input.title.trim(), body: input.body.trim(), place: input.place ?? null, startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null, eventId: input.eventId ?? null, pinned: !!input.pinned, createdBy: p.id, createdAt: this.ts(),
    };
    this.st.posts.push(post);
    for (const x of this.st.profiles) if (x.status === 'approved' && x.id !== p.id) this.notify(x.id, 'post', post.title, post.body.slice(0, 80), '/news');
    this.log('post.create', `نشر ${post.kind === 'obituary' ? 'نعي' : 'إعلاناً'}: «${post.title}»`, post.id);
    this.emit('posts', 'notifications');
    return clone(post);
  }
  async deletePost(id: string) {
    this.staff();
    const i = this.st.posts.findIndex((x) => x.id === id);
    if (i < 0) throw new BackendError('not_found', 'غير موجود');
    const [post] = this.st.posts.splice(i, 1);
    this.log('post.delete', `حذف «${post!.title}»`, id);
    this.emit('posts');
  }

  // ── الدردشة
  private canSee(p: Profile, c: Conversation) {
    if (c.kind === 'branch') {
      if (isStaff(p.role)) return true;
      const m = this.st.members.find((x) => x.id === p.memberId);
      return !!m && m.branch === c.branch;
    }
    if (c.kind === 'group' || c.kind === 'direct') return !!c.memberIds?.includes(p.id);
    return true;
  }
  private convOf(p: Profile, id: string) {
    const c = this.st.conversations.find((x) => x.id === id);
    if (!c || !this.canSee(p, c)) throw new BackendError('not_found', 'المحادثة غير موجودة');
    return c;
  }
  private sizeOf(c: Conversation) {
    const ok = this.st.profiles.filter((p) => p.status === 'approved');
    if (c.memberIds) return c.memberIds.length;
    return ok.filter((p) => this.canSee(p, c)).length;
  }
  async listConversations(): Promise<ConversationSummary[]> {
    await this.wait();
    const p = this.approved();
    return this.st.conversations
      .filter((c) => this.canSee(p, c))
      .map((c) => {
        const msgs = this.st.messages.filter((m) => m.conversationId === c.id);
        const read = this.st.reads[`${p.id}|${c.id}`] ?? '';
        const last = msgs.at(-1) ?? null;
        let title = c.title;
        if (c.kind === 'direct') title = this.st.profiles.find((x) => x.id !== p.id && c.memberIds?.includes(x.id))?.displayName ?? c.title;
        return { ...clone(c), title, last: last ? clone(last) : null, unread: msgs.filter((m) => m.createdAt > read && m.senderId !== p.id && !m.deletedAt).length, size: this.sizeOf(c) };
      })
      .sort((a, b) => {
        const pin = (k: string) => (k === 'announcements' ? 0 : k === 'tribe' ? 1 : 2);
        return pin(a.kind) - pin(b.kind) || (b.last?.createdAt ?? b.createdAt).localeCompare(a.last?.createdAt ?? a.createdAt);
      });
  }
  async listMessages(conversationId: string, before?: string, more?: { after?: string; ids?: string[] }) {
    await this.wait();
    const p = this.approved();
    this.convOf(p, conversationId);
    const view = (m: ChatMessage): ChatMessage => (m.deletedAt ? { ...clone(m), body: '', mediaUrl: null, thumbUrl: null, mediaKey: null, thumbKey: null } : clone(m));
    const mine = this.st.messages.filter((m) => m.conversationId === conversationId);
    if (more?.ids) return mine.filter((m) => more.ids!.includes(m.id)).map(view);
    if (more?.after) return mine.filter((m) => m.createdAt > more.after!).slice(0, 200).map(view);
    const all = mine.filter((m) => !before || m.createdAt < before);
    return all.slice(-60).map(view);
  }
  async sendMessage(conversationId: string, input: SendMessageInput) {
    const p = this.approved();
    const c = this.convOf(p, conversationId);
    if (c.readOnly && !isStaff(p.role)) throw new BackendError('forbidden', 'هذه القناة للإعلانات فقط');
    const kind = input.kind ?? 'text';
    if (kind === 'text' && !input.body.trim()) throw new BackendError('invalid', 'الرسالة فارغة');
    if (input.body.length > 4000) throw new BackendError('invalid', 'الرسالة طويلة جداً');
    if (kind === 'image' && !this.st.settings.chatImages) throw new BackendError('forbidden', 'إرسال الصور متوقف مؤقتاً');
    const id = this.id('m');
    const m: ChatMessage = {
      id, conversationId, senderId: p.id, kind, body: input.body.trim(), mediaUrl: input.mediaUrl ?? null, durationMs: input.durationMs ?? null,
      thumbUrl: input.thumbUrl ?? null, mediaKey: input.mediaUrl ? `${conversationId}/${id}` : null, thumbKey: input.thumbUrl ? `${conversationId}/${id}.t` : null,
      replyToId: input.replyToId ?? null, createdAt: this.ts(), editedAt: null, deletedAt: null, reactions: {},
    };
    this.st.messages.push(m);
    this.st.reads[`${p.id}|${conversationId}`] = m.createdAt;
    this.emitChat({ conversationId, messageId: m.id, op: 'insert' });
    return clone(m);
  }
  async deleteMessage(id: string) {
    const p = this.approved();
    const m = this.st.messages.find((x) => x.id === id);
    if (!m) throw new BackendError('not_found', 'الرسالة غير موجودة');
    if (m.senderId !== p.id && !isStaff(p.role)) throw new BackendError('forbidden', 'لا يمكنك حذف رسالة غيرك');
    m.deletedAt = this.ts();
    this.emitChat({ conversationId: m.conversationId, messageId: m.id, op: 'update' });
  }
  async react(messageId: string, emoji: string) {
    const p = this.approved();
    const m = this.st.messages.find((x) => x.id === messageId);
    if (!m) throw new BackendError('not_found', 'الرسالة غير موجودة');
    this.convOf(p, m.conversationId);
    const had = m.reactions[emoji]?.includes(p.id);
    for (const k of Object.keys(m.reactions)) {
      m.reactions[k] = m.reactions[k]!.filter((x) => x !== p.id);
      if (!m.reactions[k]!.length) delete m.reactions[k];
    }
    if (!had) (m.reactions[emoji] ??= []).push(p.id);
    this.emitChat({ conversationId: m.conversationId, messageId: m.id, op: 'reaction' });
  }
  async markRead(conversationId: string) {
    const p = this.approved();
    this.st.reads[`${p.id}|${conversationId}`] = this.ts();
    this.emitChat({ conversationId, op: 'read' });
  }
  async openDirect(profileId: string) {
    const p = this.approved();
    if (profileId === p.id) throw new BackendError('invalid', 'لا يمكن مراسلة نفسك');
    const other = this.st.profiles.find((x) => x.id === profileId && x.status === 'approved');
    if (!other) throw new BackendError('not_found', 'الحساب غير موجود');
    const found = this.st.conversations.find((c) => c.kind === 'direct' && c.memberIds?.includes(p.id) && c.memberIds.includes(profileId));
    if (found) return found.id;
    const c: Conversation = { id: this.id('c'), kind: 'direct', title: other.displayName, branch: null, memberIds: [p.id, profileId], readOnly: false, createdAt: this.ts() };
    this.st.conversations.push(c);
    this.emit('chat');
    return c.id;
  }

  // ── الإشعارات
  async listNotifications() {
    await this.wait();
    const p = this.me();
    return this.st.notifications.filter((n) => n.profileId === p.id).map(clone).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async markNotificationsRead() {
    const p = this.me();
    for (const n of this.st.notifications) if (n.profileId === p.id && !n.readAt) n.readAt = this.ts();
    this.emit('notifications');
  }

  // ── الحسابات
  async listProfiles() {
    await this.wait();
    this.staff();
    return this.st.profiles.map(clone);
  }
  async directory() {
    await this.wait();
    this.approved();
    return this.st.profiles.filter((p) => p.status === 'approved').map((p) => ({ id: p.id, memberId: p.memberId, displayName: p.displayName, avatarUrl: p.avatarUrl, role: p.role }));
  }
  async setRole(profileId: string, role: Role, scope?: BranchKey[]) {
    const me = this.staff();
    const p = this.st.profiles.find((x) => x.id === profileId);
    if (!p) throw new BackendError('not_found', 'الحساب غير موجود');
    if ((role === 'owner' || p.role === 'owner') && me.role !== 'owner') throw new BackendError('forbidden', 'دور الشيخ يغيّره الشيخ فقط');
    if (p.id === me.id && role !== me.role) throw new BackendError('forbidden', 'لا يمكنك تغيير دورك بنفسك');
    p.role = role;
    if (role === 'collector') this.st.scopes[p.id] = scope ?? this.st.scopes[p.id] ?? [];
    else delete this.st.scopes[p.id];
    this.log('profile.role', `جعل ${p.displayName}: ${role}`, p.id);
    this.emit('profiles');
  }
  async setAccountStatus(profileId: string, status: Profile['status']) {
    const me = this.staff();
    const p = this.st.profiles.find((x) => x.id === profileId);
    if (!p) throw new BackendError('not_found', 'الحساب غير موجود');
    if (p.id === me.id) throw new BackendError('forbidden', 'لا يمكنك تغيير حالة حسابك');
    if (p.role === 'owner' && me.role !== 'owner') throw new BackendError('forbidden', 'لا يمكن إيقاف حساب الشيخ');
    p.status = status;
    this.log('profile.status', `${status === 'blocked' ? 'أوقف' : 'غيّر حالة'} حساب ${p.displayName}`, p.id);
    this.emit('profiles');
  }
  async resetPin(profileId: string) {
    this.staff();
    const p = this.st.profiles.find((x) => x.id === profileId);
    if (!p) throw new BackendError('not_found', 'الحساب غير موجود');
    let pin = '';
    do pin = String(Math.floor(100000 + Math.random() * 900000)); while (pinProblem(pin));
    this.st.pins[p.id] = pin;
    this.log('profile.reset_pin', `أعاد تعيين رمز ${p.displayName}`, p.id);
    return pin;
  }
  async listVerifications() {
    await this.wait();
    this.staff();
    return this.st.verifications.map(clone).sort((a, b) => Number(a.outcome !== 'pending') - Number(b.outcome !== 'pending') || b.createdAt.localeCompare(a.createdAt));
  }
  async decideVerification(id: string, approve: boolean, opts: { memberId?: number; note?: string } = {}) {
    const me = this.staff();
    const v = this.st.verifications.find((x) => x.id === id);
    if (!v) throw new BackendError('not_found', 'الطلب غير موجود');
    if (v.outcome !== 'pending') throw new BackendError('conflict', 'عولج هذا الطلب مسبقاً');
    const p = this.st.profiles.find((x) => x.id === v.profileId)!;
    if (approve) {
      const memberId = opts.memberId ?? v.memberId;
      const m = this.st.members.find((x) => x.id === memberId);
      if (!m) throw new BackendError('invalid', 'اختر الفرد من القائمة');
      if (this.st.profiles.some((x) => x.memberId === m.id && x.status === 'approved' && x.id !== p.id)) throw new BackendError('conflict', `${m.fullName} مرتبط بحساب آخر`);
      p.memberId = m.id;
      p.displayName = m.fullName;
      p.status = 'approved';
      p.avatarUrl = v.faceUrl;
      v.memberId = m.id;
      this.notify(p.id, 'account', 'تم قبول حسابك', 'أهلاً بك في تطبيق البو عمر.', '/');
    } else {
      p.status = 'rejected';
      v.rejectNote = opts.note?.trim() || null;
      this.notify(p.id, 'account', 'لم يُقبل طلبك', v.rejectNote ?? 'تواصل مع المسؤول.', null);
    }
    v.outcome = approve ? 'approved' : 'rejected';
    v.reviewedBy = me.id;
    v.reviewedAt = this.ts();
    this.log('verification.decide', `${approve ? 'قبل' : 'رفض'} طلب ${v.typedName}`, v.id);
    this.emit('verifications', 'profiles', 'notifications');
    return clone(v);
  }

  // ── الإعدادات
  async settings() {
    await this.wait();
    this.approved();
    return clone(this.st.settings);
  }
  async updateSettings(patch: Partial<AppSettings>) {
    const p = this.staff();
    if (p.role !== 'owner' && p.role !== 'admin') throw new BackendError('forbidden', 'الإعدادات للشيخ والمدير');
    if (patch.defaultStep !== undefined && (!Number.isSafeInteger(patch.defaultStep) || patch.defaultStep <= 0)) throw new BackendError('invalid', 'فئة التقريب غير صحيحة');
    Object.assign(this.st.settings, patch);
    this.log('settings.update', 'عدّل الإعدادات');
    this.emit('settings');
    return clone(this.st.settings);
  }
  async listAudit() {
    await this.wait();
    this.staff();
    return this.st.audit.map(clone);
  }

  async storageUsage(): Promise<StorageUsage> {
    await this.wait();
    const p = this.staff();
    if (p.role !== 'owner' && p.role !== 'admin') throw new BackendError('forbidden', 'للشيخ والمدير فقط');
    // تقدير من حجم الصور المحفوظة في الذاكرة (data URL ≈ ٤/٣ من حجم الملف) + حجم ثابت للقاعدة
    const size = (u: string | null | undefined) => (u?.startsWith('data:') ? Math.round((u.length * 3) / 4) : 0);
    const chat = this.st.messages.filter((m) => m.mediaUrl);
    const avatars = this.st.profiles.filter((x) => x.avatarUrl);
    const buckets = [
      { bucket: 'id-cards', bytes: this.st.verifications.reduce((n, v) => n + size(v.cardImageUrl), 0), count: this.st.verifications.filter((v) => v.cardImageUrl).length },
      { bucket: 'avatars', bytes: avatars.reduce((n, x) => n + size(x.avatarUrl), 0), count: avatars.length },
      { bucket: 'chat', bytes: chat.reduce((n, m) => n + size(m.mediaUrl) + size(m.thumbUrl), 0), count: chat.length },
    ];
    const dbBytes = 24 * 1024 ** 2;
    const filesBytes = buckets.reduce((n, b) => n + b.bytes, 0);
    const percent = Math.round(Math.max(dbBytes / FREE_LIMITS.dbBytes, filesBytes / FREE_LIMITS.filesBytes) * 1000) / 10;
    return { dbBytes, dbLimit: FREE_LIMITS.dbBytes, filesBytes, filesLimit: FREE_LIMITS.filesBytes, buckets, percent };
  }

  subscribe(listener: ChangeListener) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}
