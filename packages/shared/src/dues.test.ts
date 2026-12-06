import { describe, expect, it } from 'vitest';
import { allocate, DuesError } from './dues';
import type { Participant } from './types';

const people = (n: number, w?: (i: number) => number): Participant[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, weight: w ? w(i) : 1 }));
const sum = (a: { amount: number }[]) => a.reduce((s, x) => s + x.amount, 0);

/** مولّد أرقام عشوائية بذرة ثابتة: الاختبار نفسه في كل تشغيل */
function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}

describe('على كل فرد مبلغ ثابت', () => {
  it('١٧٤ فرداً × ١٠٬٠٠٠', () => {
    const a = allocate({ mode: 'perPerson', amount: 10000, participants: people(174) });
    expect(a.total).toBe(1_740_000);
    expect(a.shares.every((s) => s.amount === 10000)).toBe(true);
    expect(a.surplus).toBe(0);
    expect(a.payers).toBe(174);
  });
  it('نصف حصة ومعفى، والتقريب للأعلى لأقرب ٢٥٠', () => {
    const a = allocate({ mode: 'perPerson', amount: 10000, participants: [{ id: 1 }, { id: 2, weight: 0.5 }, { id: 3, weight: 0 }, { id: 4, weight: 0.33 }] });
    expect(a.shares.map((s) => s.amount)).toEqual([10000, 5000, 0, 3500]); // 3300 ← 3500
    expect(a.payers).toBe(3);
  });
});

describe('مجموع يُقسم بالضبط', () => {
  it('٥ ملايين على ١٧٤ فرداً: المجموع مضبوط والفرق بين الحصص فئة واحدة فقط', () => {
    const a = allocate({ mode: 'total', method: 'exact', amount: 5_000_000, participants: people(174) });
    expect(a.total).toBe(5_000_000);
    expect(a.surplus).toBe(0);
    const amounts = a.shares.map((s) => s.amount);
    expect(Math.max(...amounts) - Math.min(...amounts)).toBe(250);
    expect(amounts.every((x) => x % 250 === 0)).toBe(true);
    // الزيادة لمن ترتيبه أسبق
    expect(amounts[0]).toBeGreaterThanOrEqual(amounts[173]!);
  });
  it('مبلغ ليس من مضاعفات الفئة يُرفض بوضوح', () => {
    expect(() => allocate({ mode: 'total', method: 'exact', amount: 1001, participants: people(3) })).toThrowError(DuesError);
  });
  it('الأوزان تُحترم بالضبط', () => {
    const a = allocate({ mode: 'total', method: 'exact', amount: 30000, step: 1000, participants: [{ id: 1, weight: 2 }, { id: 2 }, { id: 3, weight: 0 }] });
    expect(a.shares.map((s) => s.amount)).toEqual([20000, 10000, 0]);
  });
  it('اختبار عشوائي: ٢٠٠٠ حالة، المجموع دائماً مضبوط ولا حصة سالبة ولا معفى يدفع', () => {
    const r = rng(42);
    for (let k = 0; k < 2000; k++) {
      const n = 1 + Math.floor(r() * 200);
      const step = [250, 500, 1000, 5000][Math.floor(r() * 4)]!;
      const amount = step * (1 + Math.floor(r() * 20000));
      const ps = people(n, () => [0, 0.5, 1, 1, 1, 2, 1.25][Math.floor(r() * 7)]!);
      if (!ps.some((p) => p.weight)) ps[0]!.weight = 1;
      const a = allocate({ mode: 'total', method: 'exact', amount, step, participants: ps });
      expect(sum(a.shares)).toBe(amount);
      a.shares.forEach((s, i) => {
        expect(s.amount).toBeGreaterThanOrEqual(0);
        expect(s.amount % step).toBe(0);
        if (ps[i]!.weight === 0) expect(s.amount).toBe(0);
      });
      // العدالة: حصة كل فرد لا تبعد عن نصيبه الدقيق بأكثر من فئة واحدة
      const W = ps.reduce((s, p) => s + p.weight!, 0);
      a.shares.forEach((s, i) => expect(Math.abs(s.amount - (amount * ps[i]!.weight!) / W)).toBeLessThan(step + 1e-6));
    }
  });
});

describe('مجموع مع تقريب للأعلى', () => {
  it('الفائض يُذكر ولا يضيع', () => {
    const a = allocate({ mode: 'total', method: 'roundUp', amount: 1_000_000, step: 1000, participants: people(174) });
    expect(a.shares.every((s) => s.amount === 6000)).toBe(true); // 5747.1 ← 6000
    expect(a.total).toBe(1_044_000);
    expect(a.surplus).toBe(44_000);
  });
  it('اختبار عشوائي: المجموع ≥ المطلوب، والفائض < فئة × عدد الدافعين', () => {
    const r = rng(7);
    for (let k = 0; k < 1000; k++) {
      const n = 1 + Math.floor(r() * 200);
      const amount = 1 + Math.floor(r() * 50_000_000);
      const a = allocate({ mode: 'total', method: 'roundUp', amount, step: 250, participants: people(n) });
      expect(a.total).toBe(sum(a.shares));
      expect(a.surplus).toBe(a.total - amount);
      expect(a.surplus).toBeGreaterThanOrEqual(0);
      expect(a.surplus).toBeLessThan(250 * a.payers);
    }
  });
});

describe('مدخلات خاطئة تُرفض دائماً', () => {
  const bad: [string, () => unknown][] = [
    ['مبلغ صفر', () => allocate({ mode: 'perPerson', amount: 0, participants: people(2) })],
    ['مبلغ سالب', () => allocate({ mode: 'perPerson', amount: -5, participants: people(2) })],
    ['مبلغ بكسر', () => allocate({ mode: 'perPerson', amount: 10.5, participants: people(2) })],
    ['فئة صفر', () => allocate({ mode: 'perPerson', amount: 1000, step: 0, participants: people(2) })],
    ['وزن سالب', () => allocate({ mode: 'perPerson', amount: 1000, participants: [{ id: 1, weight: -1 }] })],
    ['وزن NaN', () => allocate({ mode: 'perPerson', amount: 1000, participants: [{ id: 1, weight: NaN }] })],
    ['وزن بثلاث منازل', () => allocate({ mode: 'perPerson', amount: 1000, participants: [{ id: 1, weight: 0.333 }] })],
    ['الكل معفى', () => allocate({ mode: 'total', method: 'exact', amount: 1000, participants: [{ id: 1, weight: 0 }] })],
    ['لا مشاركين', () => allocate({ mode: 'total', method: 'exact', amount: 1000, participants: [] })],
    ['مشارك مكرر', () => allocate({ mode: 'perPerson', amount: 1000, participants: [{ id: 1 }, { id: 1 }] })],
  ];
  for (const [name, fn] of bad) it(name, () => expect(fn).toThrowError(DuesError));
});
