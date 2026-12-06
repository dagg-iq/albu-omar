import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRANCHES, descendantsOf, inferParents, lineage, validateRoster } from './tree';
import { ROSTER } from './roster-data';
// @ts-expect-error سكربت JS بلا أنواع
import { renderRoster } from '../../../scripts/gen-roster.mjs';

describe('قائمة البالغين', () => {
  it('roster-data.ts مولَّد من data/roster.tsv بلا تعديل يدوي', () => {
    const tsv = readFileSync(new URL('../../../data/roster.tsv', import.meta.url), 'utf8');
    expect(readFileSync(new URL('./roster-data.ts', import.meta.url), 'utf8')).toBe(renderRoster(tsv));
  });
  it('١٧٤ اسماً (الأرقام ١–١٧٦ بلا ١٦٦ و١٧١)', () => {
    expect(ROSTER).toHaveLength(174);
    const nos = ROSTER.map((r) => r.no);
    expect(nos).not.toContain(166);
    expect(nos).not.toContain(171);
    expect(Math.max(...nos)).toBe(176);
  });
  it('سليمة: أرقام فريدة، آباء موجودون، بلا حلقات، كل اسم ثلاثي', () => {
    expect(validateRoster(ROSTER)).toEqual([]);
  });
  it('الأب في الملف = الأب المستنتج من الأسماء', () => {
    const inferred = inferParents(ROSTER);
    for (const r of ROSTER) expect(inferred.get(r.no) ?? null, `${r.no} ${r.name}`).toBe(r.fatherNo);
  });
  it('الابن في نفس فرع أبيه دائماً', () => {
    const byNo = new Map(ROSTER.map((r) => [r.no, r]));
    for (const r of ROSTER) if (r.fatherNo) expect(r.branch).toBe(byNo.get(r.fatherNo)!.branch);
  });
  it('الفروع الأربعة', () => {
    const count = (b: string) => ROSTER.filter((r) => r.branch === b).length;
    expect(Object.keys(BRANCHES).sort()).toEqual(['khalaf', 'khalil', 'qasim', 'sultan']);
    expect([count('khalil'), count('qasim'), count('sultan'), count('khalaf')]).toEqual([85, 28, 46, 15]);
  });
  it('التصحيحات الإملائية موثقة', () => {
    expect(ROSTER.filter((r) => r.correctedFrom).map((r) => [r.no, r.correctedFrom])).toEqual([[141, 'عبدالله احمد حلف'], [158, 'علي حميد فاسم']]);
  });
});

describe('الشجرة', () => {
  it('الأبناء والأحفاد', () => {
    expect(descendantsOf(ROSTER, 1).map((r) => r.no).sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(descendantsOf(ROSTER, 144)).toHaveLength(14); // ١٤٥–١٥٨ (ومنهم ١٥٨ بعد تصحيح «فاسم»)
    expect(descendantsOf(ROSTER, 3)).toEqual([]);
  });
  it('سلسلة النسب', () => {
    expect(lineage(ROSTER, 3)).toBe('سعدي مهدي صالح خليل عبدو');
    expect(lineage(ROSTER, 146)).toBe('عيد كمال حميد قاسم عبدو');
    expect(lineage(ROSTER, 1)).toBe('صالح خليل عبدو');
    expect(() => lineage(ROSTER, 166)).toThrow();
  });
  it('الأسماء المتشابهة: الأقرب السابق في القائمة', () => {
    const p = inferParents([{ no: 1, name: 'شهاب احمد خليل' }, { no: 2, name: 'عدي شهاب احمد' }, { no: 3, name: 'شهاب احمد خلف' }, { no: 4, name: 'عمار شهاب احمد' }]);
    expect([p.get(2), p.get(4)]).toEqual([1, 3]);
  });
  it('حماية من الحلقات', () => {
    const bad = [{ no: 1, name: 'ا ب ج', fatherNo: 2, branch: 'khalil' as const }, { no: 2, name: 'ب ج د', fatherNo: 1, branch: 'khalil' as const }];
    expect(validateRoster(bad).some((e) => e.includes('حلقة'))).toBe(true);
    expect(descendantsOf(bad, 1).map((r) => r.no)).toEqual([2]);
  });
});
