import { describe, expect, it } from 'vitest';
import { eventSummary, fundBalance, memberStatement, statusOf } from './ledger';
import type { Due, Payment } from './types';

const order = ['e1', 'e2', 'e3'];
const dues: Due[] = [
  { eventId: 'e1', memberId: 1, amount: 10000 },
  { eventId: 'e2', memberId: 1, amount: 5000 },
  { eventId: 'e3', memberId: 1, amount: 0 }, // معفى
  { eventId: 'e1', memberId: 2, amount: 10000 },
];
let pid = 0;
const pay = (memberId: number, amount: number, eventId: string | null = null): Payment => ({ id: `p${++pid}`, memberId, amount, eventId, at: '2026-12-06T10:00:00Z' });

describe('الحالة', () => {
  it('حالات المستحق', () => {
    expect(statusOf(0, 0)).toBe('exempt');
    expect(statusOf(1000, 0)).toBe('unpaid');
    expect(statusOf(1000, 250)).toBe('partial');
    expect(statusOf(1000, 1000)).toBe('paid');
  });
});

describe('كشف الحساب', () => {
  it('بلا دفعات', () => {
    const s = memberStatement(1, order, dues, []);
    expect(s.outstanding).toBe(15000);
    expect(s.lines.map((l) => l.status)).toEqual(['unpaid', 'unpaid', 'exempt']);
  });
  it('دفعة عامة تسدد الأقدم أولاً', () => {
    const s = memberStatement(1, order, dues, [pay(1, 12000)]);
    expect(s.lines.map((l) => [l.paid, l.status])).toEqual([[10000, 'paid'], [2000, 'partial'], [0, 'exempt']]);
    expect(s.outstanding).toBe(3000);
    expect(s.credit).toBe(0);
  });
  it('دفعة لمناسبة محددة تذهب لها أولاً، والزائد للأقدم', () => {
    const s = memberStatement(1, order, dues, [pay(1, 7000, 'e2')]);
    expect(s.lines.map((l) => l.paid)).toEqual([2000, 5000, 0]);
  });
  it('الدفع الزائد يصير رصيداً له', () => {
    const s = memberStatement(1, order, dues, [pay(1, 20000)]);
    expect(s.outstanding).toBe(0);
    expect(s.credit).toBe(5000);
    expect(s.totalPaid).toBe(20000);
  });
  it('لا يختلط حساب فرد بآخر', () => {
    const s = memberStatement(2, order, dues, [pay(1, 20000), pay(2, 4000, 'e1')]);
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toMatchObject({ paid: 4000, remaining: 6000, status: 'partial' });
  });
  it('مجموع ما دُفع = المسدد + الرصيد دائماً (اختبار عشوائي)', () => {
    let seed = 3;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 500; k++) {
      const ps: Payment[] = Array.from({ length: Math.floor(r() * 6) }, () => pay(1, 250 * Math.floor(r() * 80), [null, 'e1', 'e2', 'e3', 'eX'][Math.floor(r() * 5)]!));
      const s = memberStatement(1, order, dues, ps);
      const applied = s.lines.reduce((a, l) => a + l.paid, 0);
      expect(applied + s.credit).toBe(s.totalPaid);
      s.lines.forEach((l) => {
        expect(l.paid).toBeLessThanOrEqual(l.due);
        expect(l.remaining).toBe(l.due - l.paid);
      });
      if (s.credit > 0) expect(s.outstanding).toBe(0);
    }
  });
  it('مبالغ خاطئة تُرفض', () => {
    expect(() => memberStatement(1, order, dues, [pay(1, -1)])).toThrow();
    expect(() => memberStatement(1, order, dues, [pay(1, 1.5)])).toThrow();
    expect(() => memberStatement(1, ['e1'], dues, [])).toThrow(); // مناسبة خارج الترتيب
  });
});

describe('ملخص المناسبة والصندوق', () => {
  it('ملخص', () => {
    const s1 = memberStatement(1, order, dues, [pay(1, 10000, 'e1')]);
    const s2 = memberStatement(2, order, dues, [pay(2, 2500)]);
    const e1 = eventSummary('e1', [s1, s2]);
    expect(e1).toMatchObject({ members: 2, paid: 1, partial: 1, unpaid: 0, totalDue: 20000, collected: 12500, remaining: 7500, percent: 62 });
    expect(eventSummary('e3', [s1, s2])).toMatchObject({ members: 1, exempt: 1, percent: 0 });
  });
  it('النسبة لا تصل ١٠٠ قبل الاكتمال', () => {
    const big: Due[] = [{ eventId: 'e1', memberId: 1, amount: 1_000_000 }];
    const s = memberStatement(1, ['e1'], big, [pay(1, 999_750)]);
    expect(eventSummary('e1', [s]).percent).toBe(99);
  });
  it('رصيد الصندوق', () => {
    expect(fundBalance([{ amount: 50000 }, { amount: 25000 }], [{ amount: 30000 }])).toBe(45000);
    expect(() => fundBalance([{ amount: -1 }], [])).toThrow();
  });
});
