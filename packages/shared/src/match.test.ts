import { describe, expect, it } from 'vitest';
import { compareTriples, findMatches, verifyRegistration } from './match';
import { ROSTER } from './roster-data';

const card = (s: string) => {
  const [first, father, grandfather] = s.split(' ') as [string, string, string];
  return { first, father, grandfather };
};

describe('مقارنة الاسم الثلاثي', () => {
  it('مطابق رغم اختلاف الكتابة', () => {
    expect(compareTriples('إبراهيم وعد أحمد', 'ابراهيم وعد احمد').level).toBe('exact');
    expect(compareTriples('عبد الملك عثمان قاسم', 'عبدالملك عثمان قاسم').level).toBe('exact');
    expect(compareTriples('أسامة كمال حميد', 'اسامه كمال حميد').level).toBe('exact');
  });
  it('خطأ حرف واحد = قوي، والأب أو الجد مختلف = لا', () => {
    expect(compareTriples('علي حميد فاسم', 'علي حميد قاسم').level).toBe('strong');
    expect(compareTriples('محمد احمد خليل', 'محمد احمد خلف').level).not.toBe('exact');
    expect(compareTriples('محمد احمد خليل', 'محمد جاسم احمد').level).toBe('none');
  });
  it('اسم ناقص لا يكون مطابقاً أبداً', () => {
    expect(compareTriples('محمد احمد', 'محمد احمد خليل').level).not.toBe('exact');
    expect(compareTriples('محمد احمد', 'محمد احمد خليل').level).not.toBe('strong');
  });
});

describe('البحث في قائمة البالغين', () => {
  it('كل اسم في القائمة يجد نفسه أولاً ومطابقاً', () => {
    for (const r of ROSTER) {
      const m = findMatches(r.name, ROSTER);
      expect(m[0]?.no, r.name).toBe(r.no);
      expect(m[0]?.level).toBe('exact');
      // لا يوجد اسمان متطابقان في القائمة
      expect(m.filter((x) => x.level === 'exact')).toHaveLength(1);
    }
  });
  it('يميّز بين الأسماء المتشابهة في فرعين', () => {
    expect(findMatches('شهاب احمد خليل', ROSTER)[0]?.no).toBe(54);
    expect(findMatches('شهاب احمد خلف', ROSTER)[0]?.no).toBe(133);
  });
});

describe('قرار التسجيل', () => {
  it('مطابق تماماً ← قبول', () => {
    const r = verifyRegistration({ typedName: 'قاسم حازم احمد', card: card('قاسم حازم أحمد'), roster: ROSTER });
    expect(r).toMatchObject({ decision: 'approve', memberNo: 84, reasons: [] });
  });
  it('اسم ناقص ← رفض', () => {
    expect(verifyRegistration({ typedName: 'قاسم حازم', card: card('قاسم حازم احمد'), roster: ROSTER }).reasons).toEqual(['typed_incomplete']);
  });
  it('الاسم المكتوب ليس اسم الهوية ← رفض (لا يمكن التسجيل بهوية شخص آخر)', () => {
    const r = verifyRegistration({ typedName: 'قاسم حازم احمد', card: card('عمر خالد احمد'), roster: ROSTER });
    expect(r).toMatchObject({ decision: 'reject', memberNo: null, reasons: ['typed_card_mismatch'] });
  });
  it('الهوية غير مقروءة ← مراجعة مع اقتراح', () => {
    const r = verifyRegistration({ typedName: 'قاسم حازم احمد', card: null, roster: ROSTER });
    expect(r).toMatchObject({ decision: 'review', memberNo: 84, reasons: ['card_unreadable'] });
  });
  it('ليس من البالغين ← رفض', () => {
    const r = verifyRegistration({ typedName: 'زيد عمرو بكر', card: card('زيد عمرو بكر'), roster: ROSTER });
    expect(r.decision).toBe('reject');
    expect(r.reasons).toContain('not_in_roster');
  });
  it('مسجَّل مسبقاً ← مراجعة', () => {
    const r = verifyRegistration({ typedName: 'قاسم حازم احمد', card: card('قاسم حازم احمد'), roster: ROSTER, claimed: new Set([84]) });
    expect(r).toMatchObject({ decision: 'review', memberNo: 84, reasons: ['already_claimed'] });
  });
  it('خطأ حرف في قراءة الهوية ← مراجعة لا قبول آلي', () => {
    const r = verifyRegistration({ typedName: 'قاسم حازم احمد', card: card('قاسم حازم احمر'), roster: ROSTER });
    expect(r.decision).toBe('review');
    expect(r.memberNo).toBe(84);
    expect(r.reasons).toEqual(expect.arrayContaining(['typed_card_minor_diff', 'roster_fuzzy']));
  });
  it('لقب في الهوية لا يؤثر', () => {
    const r = verifyRegistration({ typedName: 'مثنى لقمان الياس', card: { ...card('مثنى لقمان الياس'), surname: 'العمري' }, roster: ROSTER });
    expect(r).toMatchObject({ decision: 'approve', memberNo: 176 });
  });
});
