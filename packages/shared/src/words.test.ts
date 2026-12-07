import { describe, expect, it } from 'vitest';
import { amountInWords, numberToArabicWords } from './words';

describe('numberToArabicWords', () => {
  it.each([
    [1, 'واحد'], [10, 'عشرة'], [11, 'أحد عشر'], [12, 'اثنا عشر'], [21, 'واحد وعشرون'], [100, 'مئة'], [200, 'مئتان'],
    [250, 'مئتان وخمسون'], [1000, 'ألف'], [2000, 'ألفان'], [3000, 'ثلاثة آلاف'], [10000, 'عشرة آلاف'], [11000, 'أحد عشر ألف'],
    [25000, 'خمسة وعشرون ألف'], [100000, 'مئة ألف'], [250750, 'مئتان وخمسون ألف وسبعمئة وخمسون'], [1000000, 'مليون'],
    [2500000, 'مليونان وخمسمئة ألف'], [25000000, 'خمسة وعشرون مليون'], [3000000000, 'ثلاثة مليارات'],
  ])('%i', (n, w) => expect(numberToArabicWords(n)).toBe(w));
  it('رفض غير الصالح', () => {
    expect(() => numberToArabicWords(-1)).toThrow();
    expect(() => numberToArabicWords(1.5)).toThrow();
  });
  it('صيغة الوصل', () => expect(amountInWords(10000)).toBe('فقط عشرة آلاف دينار عراقي لا غير'));
});
