import { describe, expect, it } from 'vitest';
import { arDigits, countOf, formatIQD, formatIQDShort, groupThousands, parseAmount, toLatinDigits } from './format';

describe('الأرقام والمبالغ', () => {
  it('أرقام مشرقية', () => {
    expect(arDigits(2026)).toBe('٢٠٢٦');
    expect(arDigits('1.5')).toBe('١٫٥');
    expect(toLatinDigits('٢٥۰')).toBe('250');
  });
  it('فاصل الآلاف والدينار', () => {
    expect(groupThousands(0)).toBe('٠');
    expect(groupThousands(250)).toBe('٢٥٠');
    expect(groupThousands(1000)).toBe('١٬٠٠٠');
    expect(groupThousands(1250000)).toBe('١٬٢٥٠٬٠٠٠');
    expect(groupThousands(-5000)).toBe('−٥٬٠٠٠');
    expect(formatIQD(25000)).toBe('٢٥٬٠٠٠ د.ع');
    expect(() => groupThousands(1.5)).toThrow();
  });
  it('مختصر', () => {
    expect(formatIQDShort(750)).toBe('٧٥٠');
    expect(formatIQDShort(2500)).toBe('٢٫٥ ألف');
    expect(formatIQDShort(25000)).toBe('٢٥ ألف');
    expect(formatIQDShort(1500000)).toBe('١٫٥ مليون');
  });
  it('قراءة ما يكتبه الناس', () => {
    expect(parseAmount('25000')).toBe(25000);
    expect(parseAmount('٢٥٬٠٠٠')).toBe(25000);
    expect(parseAmount('25,000 دينار')).toBe(25000);
    expect(parseAmount('25 الف')).toBe(25000);
    expect(parseAmount('٢٥ ألف')).toBe(25000);
    expect(parseAmount('1.5 مليون')).toBe(1500000);
    expect(parseAmount('٢٫٥ ألف')).toBe(2500);
    expect(parseAmount('0')).toBe(0);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('-500')).toBeNull();
    expect(parseAmount('12.5')).toBeNull(); // كسر دينار
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('1e6')).toBeNull();
    expect(parseAmount('99999999999999999999')).toBeNull();
  });
  it('العدد والمعدود', () => {
    expect(countOf(0, 'شخص', 'شخصان', 'أشخاص')).toBe('لا شخص');
    expect(countOf(1, 'شخص', 'شخصان', 'أشخاص')).toBe('شخص واحد');
    expect(countOf(2, 'شخص', 'شخصان', 'أشخاص')).toBe('شخصان');
    expect(countOf(5, 'شخص', 'شخصان', 'أشخاص')).toBe('٥ أشخاص');
    expect(countOf(174, 'شخص', 'شخصان', 'أشخاص', 'شخصاً')).toBe('١٧٤ شخصاً');
  });
});
