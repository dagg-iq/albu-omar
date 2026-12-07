import {
  effectivePayments, eventOrder, eventSummary, findMatches, memberStatement, nameTokens, normalizeArabic, toLatinDigits,
  type AppEvent, type EventDue, type EventSummary, type Member, type PaymentRow, type RosterEntry, type Statement,
} from '@albuomar/shared';
import { backend } from './backend';
import { useQuery } from './hooks';

/**
 * كل حسابات المال في اللوحة تُبنى هنا من نفس دوال packages/shared التي يستعملها الخادم والتطبيق
 * (memberStatement / eventSummary / effectivePayments) — لا حساب يدوي في الصفحات.
 */
export interface Ledger {
  members: Member[];
  memberById: Map<number, Member>;
  events: AppEvent[];
  eventById: Map<string, AppEvent>;
  dues: EventDue[];
  /** (eventId|memberId) ← المستحق بوزنه وسبب إعفائه */
  dueByKey: Map<string, EventDue>;
  payments: PaymentRow[];
  /** معرّفات الدفعات الملغاة بقيد عكسي */
  reversedIds: Set<string>;
  statements: Map<number, Statement>;
  summaries: Map<string, EventSummary>;
  /** القائمة بشكل RosterEntry (للنسب والمطابقة) */
  roster: RosterEntry[];
}

export const dueKey = (eventId: string, memberId: number) => `${eventId}|${memberId}`;

export function buildLedger(members: Member[], events: AppEvent[], dues: EventDue[], payments: PaymentRow[]): Ledger {
  const order = eventOrder(events);
  const live = new Set(order);
  const liveDues = dues.filter((d) => live.has(d.eventId));
  const eff = effectivePayments(payments);
  const statements = new Map<number, Statement>();
  for (const m of members) statements.set(m.id, memberStatement(m.id, order, liveDues, eff));
  const all = [...statements.values()];
  const summaries = new Map<string, EventSummary>();
  for (const id of order) summaries.set(id, eventSummary(id, all));
  return {
    members,
    memberById: new Map(members.map((m) => [m.id, m])),
    events,
    eventById: new Map(events.map((e) => [e.id, e])),
    dues,
    dueByKey: new Map(dues.map((d) => [dueKey(d.eventId, d.memberId), d])),
    payments,
    reversedIds: new Set(payments.filter((p) => p.reversesId).map((p) => p.reversesId!)),
    statements,
    summaries,
    roster: members.map((m) => ({ no: m.id, name: m.fullName, fatherNo: m.fatherId, branch: m.branch })),
  };
}

/** الأفراد + المناسبات + المستحقات + الدفعات، محسوبة ومحدّثة لحظياً */
export function useLedger() {
  return useQuery(async () => {
    const [members, events, dues, payments] = await Promise.all([
      backend.listMembers(), backend.listEvents(), backend.listDues(), backend.listPayments(),
    ]);
    return buildLedger(members, events, dues, payments);
  }, [], ['members', 'events', 'payments']);
}

/** أقدم مناسبة عليه فيها متبقٍ (أولوية السداد) */
export function oldestOpenEvent(l: Ledger, memberId: number): string | null {
  const st = l.statements.get(memberId);
  const line = st?.lines.find((x) => x.remaining > 0 && l.eventById.get(x.eventId)?.status === 'published');
  return line?.eventId ?? st?.lines.find((x) => x.remaining > 0)?.eventId ?? null;
}

/**
 * بحث الأسماء بالتوحيد العربي (أ/إ/آ، ة/ه، ى/ي، عبد الله = عبدالله): كل كلمة من البحث بداية لكلمة في الاسم.
 * رقم ← رقم القائمة. إن لم يطابق شيء: أقرب الأسماء (أخطاء إملائية) من findMatches.
 */
export function searchMembers<T extends { id: number; fullName: string }>(
  query: string, list: readonly T[],
): { results: T[]; fuzzy: boolean } {
  const q = query.trim();
  if (!q) return { results: [...list], fuzzy: false };
  const digits = toLatinDigits(q).replace(/\s/g, '');
  if (/^\d+$/.test(digits)) {
    const n = Number(digits);
    const exact = list.filter((m) => m.id === n);
    const rest = list.filter((m) => m.id !== n && String(m.id).startsWith(digits));
    return { results: [...exact, ...rest], fuzzy: false };
  }
  const qn = normalizeArabic(q);
  const qt = nameTokens(q);
  if (!qt.length) return { results: [], fuzzy: false };
  const results = list.filter((m) => {
    const n = normalizeArabic(m.fullName);
    if (n.includes(qn)) return true;
    const toks = nameTokens(m.fullName);
    return qt.every((w) => toks.some((t) => t.startsWith(w)));
  });
  if (results.length || qt.length < 2) return { results, fuzzy: false };
  const roster = list.map((m) => ({ no: m.id, name: m.fullName, fatherNo: null, branch: 'khalil' as const }));
  const near = findMatches(q, roster, 8).map((c) => list.find((m) => m.id === c.no)!).filter(Boolean);
  return { results: near, fuzzy: near.length > 0 };
}
