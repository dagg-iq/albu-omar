import type { Due, DueStatus, Payment } from './types';

/**
 * سجل المستحقات والدفعات. القاعدة:
 * ١. الدفعة المحددة لمناسبة تُسدد تلك المناسبة أولاً، والزائد منها يصير رصيداً عاماً.
 * ٢. الدفعات العامة والرصيد تُسدد أقدم المستحقات أولاً (بترتيب المناسبات المعطى).
 * ٣. ما يبقى بعد سداد الكل = رصيد دائن للفرد (credit).
 * كل الحساب بأعداد صحيحة.
 */
export interface DueLine {
  eventId: string;
  due: number;
  paid: number;
  remaining: number;
  status: DueStatus;
}

export interface Statement {
  memberId: number;
  lines: DueLine[];
  totalDue: number;
  totalPaid: number;
  /** المتبقي على الفرد من كل المناسبات */
  outstanding: number;
  /** رصيد زائد له (دفع أكثر من المطلوب) */
  credit: number;
}

function assertAmount(n: number, what: string) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${what} غير صالح: ${n}`);
}

export function statusOf(due: number, paid: number): DueStatus {
  if (due === 0) return 'exempt';
  if (paid <= 0) return 'unpaid';
  return paid < due ? 'partial' : 'paid';
}

/**
 * كشف حساب فرد. eventOrder: معرفات المناسبات من الأقدم للأحدث (يحدد أولوية السداد).
 * المستحقات والدفعات لأفراد آخرين تُتجاهل.
 */
export function memberStatement(memberId: number, eventOrder: readonly string[], dues: readonly Due[], payments: readonly Payment[]): Statement {
  const rank = new Map(eventOrder.map((e, i) => [e, i]));
  const mine = dues.filter((d) => d.memberId === memberId);
  const byEvent = new Map<string, number>();
  for (const d of mine) {
    assertAmount(d.amount, 'المستحق');
    if (!rank.has(d.eventId)) throw new RangeError(`مناسبة غير معروفة في الترتيب: ${d.eventId}`);
    byEvent.set(d.eventId, (byEvent.get(d.eventId) ?? 0) + d.amount);
  }
  const events = [...byEvent.keys()].sort((a, b) => rank.get(a)! - rank.get(b)!);
  const paid = new Map(events.map((e) => [e, 0]));
  let pool = 0;

  const myPayments = payments.filter((p) => p.memberId === memberId);
  for (const p of myPayments) {
    assertAmount(p.amount, 'الدفعة');
    if (p.eventId !== null && byEvent.has(p.eventId)) {
      const room = byEvent.get(p.eventId)! - paid.get(p.eventId)!;
      const use = Math.min(room, p.amount);
      paid.set(p.eventId, paid.get(p.eventId)! + use);
      pool += p.amount - use;
    } else {
      pool += p.amount; // عامة، أو لمناسبة ليس عليه فيها شيء
    }
  }
  for (const e of events) {
    if (!pool) break;
    const room = byEvent.get(e)! - paid.get(e)!;
    const use = Math.min(room, pool);
    paid.set(e, paid.get(e)! + use);
    pool -= use;
  }

  const lines = events.map((e) => {
    const due = byEvent.get(e)!;
    const p = paid.get(e)!;
    return { eventId: e, due, paid: p, remaining: due - p, status: statusOf(due, p) };
  });
  const totalDue = lines.reduce((a, l) => a + l.due, 0);
  const totalPaid = myPayments.reduce((a, p) => a + p.amount, 0);
  const outstanding = lines.reduce((a, l) => a + l.remaining, 0);
  return { memberId, lines, totalDue, totalPaid, outstanding, credit: pool };
}

export interface EventSummary {
  eventId: string;
  members: number;
  exempt: number;
  paid: number;
  partial: number;
  unpaid: number;
  totalDue: number;
  collected: number;
  remaining: number;
  /** نسبة التحصيل ٠–١٠٠ (مقرّبة للأسفل: لا تظهر ١٠٠٪ قبل الاكتمال) */
  percent: number;
}

/** ملخص مناسبة من كشوف الأفراد */
export function eventSummary(eventId: string, statements: readonly Statement[]): EventSummary {
  const s: EventSummary = { eventId, members: 0, exempt: 0, paid: 0, partial: 0, unpaid: 0, totalDue: 0, collected: 0, remaining: 0, percent: 0 };
  for (const st of statements) {
    const l = st.lines.find((x) => x.eventId === eventId);
    if (!l) continue;
    s.members++;
    s[l.status]++;
    s.totalDue += l.due;
    s.collected += l.paid;
    s.remaining += l.remaining;
  }
  s.percent = s.totalDue ? Math.floor((s.collected * 100) / s.totalDue) : 0;
  return s;
}

/** رصيد الصندوق = كل ما دُفع − كل ما صُرف */
export function fundBalance(payments: readonly { amount: number }[], expenses: readonly { amount: number }[]): number {
  let b = 0;
  for (const p of payments) { assertAmount(p.amount, 'الدفعة'); b += p.amount; }
  for (const e of expenses) { assertAmount(e.amount, 'المصروف'); b -= e.amount; }
  return b;
}

export const STATUS_TEXT: Record<DueStatus, string> = {
  exempt: 'معفى',
  unpaid: 'لم يدفع',
  partial: 'دفع جزءاً',
  paid: 'واصل',
};
