import { describe, expect, it } from 'vitest';
import { effectivePayments, normalizePhone, pinProblem, type PaymentRow } from './model';

const row = (id: string, amount: number, reversesId: string | null = null): PaymentRow => ({
  id, memberId: 1, eventId: null, amount, method: 'cash', receivedBy: 'x', receiptNo: 1, note: null, reversesId, createdAt: '2026-01-01T00:00:00Z',
});

describe('model', () => {
  it('الدفعة الملغاة وقيدها العكسي يسقطان معاً', () => {
    const e = effectivePayments([row('a', 100), row('b', 50), row('c', 50, 'b')]);
    expect(e.map((x) => x.id)).toEqual(['a']);
  });
  it('رقم الهاتف', () => {
    expect(normalizePhone('07701234567')).toBe('07701234567');
    expect(normalizePhone('+964 770 123 4567')).toBe('07701234567');
    expect(normalizePhone('٠٧٧٠١٢٣٤٥٦٧')).toBe('07701234567');
    expect(normalizePhone('7701234567')).toBe('07701234567');
    expect(normalizePhone('0770123456')).toBeNull();
    expect(normalizePhone('06701234567')).toBeNull();
  });
  it('الرمز السري', () => {
    expect(pinProblem('135790')).toBeNull();
    expect(pinProblem('12345')).not.toBeNull();
    expect(pinProblem('111111')).not.toBeNull();
    expect(pinProblem('123456')).not.toBeNull();
    expect(pinProblem('654321')).not.toBeNull();
  });
});
