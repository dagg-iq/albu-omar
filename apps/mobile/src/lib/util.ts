import { arDigits, nameTokens, normalizeArabic } from '@albuomar/shared';

/** الحرفان الأولان للاسم (للصورة الافتراضية): «علي حميد قاسم» ← «ع ح» */
export function initials(name: string): string {
  const t = nameTokens(name).length ? name.trim().split(/\s+/) : [];
  if (!t.length) return '؟';
  const a = t[0]!.replace(/^ال/, '')[0] ?? '';
  const b = t[1]?.replace(/^ال/, '')[0] ?? '';
  return b ? `${a} ${b}` : a;
}

/** الاسم الأول فقط (للتحية) */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** تحية حسب الوقت */
export function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h < 12) return 'صباح الخير';
  return 'مساء الخير';
}

const MIN = 60_000;
/** «الآن»، «قبل ٥ دقائق»، «أمس ١٠:٣٠»، «٣ كانون الأول» */
export function ago(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  const d = Math.max(0, now - t);
  if (d < MIN) return 'الآن';
  if (d < 60 * MIN) {
    const m = Math.floor(d / MIN);
    return `قبل ${m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : `${arDigits(m)} ${m <= 10 ? 'دقائق' : 'دقيقة'}`}`;
  }
  if (d < 24 * 60 * MIN && new Date(t).getDate() === new Date(now).getDate()) return clock(iso);
  if (d < 48 * 60 * MIN) return `أمس ${clock(iso)}`;
  return dayMonth(iso);
}

export const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
export const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function clock(iso: string): string {
  const d = new Date(iso);
  const h = d.getHours();
  const m = d.getMinutes();
  const h12 = h % 12 || 12;
  return `${arDigits(h12)}:${arDigits(String(m).padStart(2, '0'))} ${h < 12 ? 'ص' : 'م'}`;
}
export function dayMonth(iso: string): string {
  const d = new Date(iso);
  return `${arDigits(d.getDate())} ${MONTHS[d.getMonth()]}`;
}
export function fullDate(iso: string): string {
  const d = new Date(iso);
  return `${DAYS[d.getDay()]} ${arDigits(d.getDate())} ${MONTHS[d.getMonth()]} ${arDigits(d.getFullYear())}`;
}
/** كم يوماً بقي: «باقي ٣ أيام»، «اليوم آخر يوم»، «انتهى قبل يومين» */
export function deadlineText(iso: string, now = Date.now()): { text: string; late: boolean; soon: boolean } {
  const days = Math.ceil((Date.parse(iso) - now) / 86_400_000);
  const n = (x: number) => (x === 1 ? 'يوم' : x === 2 ? 'يومين' : `${arDigits(x)} ${x <= 10 ? 'أيام' : 'يوماً'}`);
  if (days > 0) return { text: `باقي ${n(days)}`, late: false, soon: days <= 3 };
  if (days === 0) return { text: 'اليوم آخر موعد', late: false, soon: true };
  return { text: `انتهى الموعد قبل ${n(-days)}`, late: true, soon: false };
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'حدث خطأ غير متوقع');

/**
 * بحث سريع بالاسم أثناء الكتابة: كل كلمة مكتوبة يجب أن تكون بداية كلمة في الاسم (بعد توحيد الهمزات والتاء المربوطة).
 * «سمير» تجد «سمير احمد…»، و«علي حميد» تجد «علي حميد قاسم». الأقرب أولاً (تطابق من أول الاسم).
 */
export function searchByName<T>(q: string, list: readonly T[], name: (x: T) => string, limit = 8): T[] {
  const qs = normalizeArabic(q).split(' ').filter(Boolean);
  if (!qs.length) return [];
  const scored: { x: T; s: number }[] = [];
  for (const x of list) {
    const ws = normalizeArabic(name(x)).split(' ');
    let pos = -1;
    let score = 0;
    let ok = true;
    for (const t of qs) {
      const i = ws.findIndex((w, j) => j > pos && w.startsWith(t));
      if (i < 0) { ok = false; break; }
      score += i === pos + 1 ? 2 : 1;
      if (ws[i] === t) score += 1;
      pos = i;
    }
    if (ok) scored.push({ x, s: score - (qs.length === 1 && ws[0]?.startsWith(qs[0]!) ? 0 : 1) + (ws[0]?.startsWith(qs[0]!) ? 2 : 0) });
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, limit).map((r) => r.x);
}
