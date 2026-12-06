import { describe, expect, it } from 'vitest';
import { editDistance, nameTokens, normalizeArabic, wordSimilarity } from './arabic';

describe('توحيد الأسماء', () => {
  it('الهمزات والتاء المربوطة والألف المقصورة والحركات والتطويل', () => {
    expect(normalizeArabic('إبراهيم')).toBe('ابراهيم');
    expect(normalizeArabic('أسامة')).toBe(normalizeArabic('اسامه'));
    expect(normalizeArabic('مُصْطَفَى')).toBe('مصطفي');
    expect(normalizeArabic('مثنى')).toBe(normalizeArabic('مثني'));
    expect(normalizeArabic('محـــمد')).toBe('محمد');
    expect(normalizeArabic('  علي   حسن ')).toBe('علي حسن');
    expect(normalizeArabic('علي123 (حسن)')).toBe('علي حسن');
  });
  it('الحروف الفارسية من قراءة الهوية', () => {
    expect(normalizeArabic('علی')).toBe('علي');
    expect(normalizeArabic('کمال')).toBe('كمال');
  });
  it('الأسماء المركبة', () => {
    expect(nameTokens('عبد الله محمد صالح')).toEqual(['عبدالله', 'محمد', 'صالح']);
    expect(nameTokens('عبدالرحمن نعمان عبد')).toEqual(['عبدالرحمن', 'نعمان', 'عبد']);
    expect(nameTokens('نعمان عبد قاسم')).toEqual(['نعمان', 'عبد', 'قاسم']);
    expect(nameTokens('نور الدين علي حسن')).toEqual(['نورالدين', 'علي', 'حسن']);
    expect(nameTokens('خير الله احمد خلف')).toEqual(['خيرالله', 'احمد', 'خلف']);
  });
  it('المسافة والتشابه', () => {
    expect(editDistance('خلف', 'حلف')).toBe(1);
    expect(editDistance('قاسم', 'فاسم')).toBe(1);
    expect(editDistance('ab', 'ba')).toBe(1);
    expect(editDistance('', 'abc')).toBe(3);
    expect(wordSimilarity('محمد', 'محمد')).toBe(1);
    expect(wordSimilarity('قاسم', 'فاسم')).toBe(0.75);
  });
});
