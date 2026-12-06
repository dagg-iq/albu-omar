/**
 * توحيد الأسماء العربية للمقارنة (لا للعرض). يعالج اختلافات الكتابة الشائعة وأخطاء قراءة الهوية:
 * الهمزات (إ أ آ ٱ ← ا)، ى ← ي، ة ← ه، ؤ ← و، ئ ← ي، الحركات والتطويل، الحروف الفارسية (ی ک)،
 * والأسماء المركبة («عبد الله» = «عبدالله»، «نور الدين» = «نورالدين»).
 */
const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;

export function normalizeArabic(input: string): string {
  return input
    .normalize('NFC')
    .replace(DIACRITICS, '')
    .replace(/ـ/g, '') // التطويل
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/[ىیۍ]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/[^ء-ي\s]/g, ' ') // أرقام، رموز، حروف لاتينية
    .replace(/\s+/g, ' ')
    .trim();
}

/** كلمات الاسم بعد التوحيد ودمج المركب: «عبد الرحمن نعمان» ← [عبدالرحمن، نعمان] */
export function nameTokens(input: string): string[] {
  const raw = normalizeArabic(input).split(' ').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i]!;
    const next = raw[i + 1];
    // «عبد» + اسم يبدأ بـ«ال» = اسم واحد. («عبد» وحدها اسم مستقل: «نعمان عبد قاسم»)
    if ((w === 'عبد' || w === 'ابو') && next && next.startsWith('ال')) {
      out.push(w + next);
      i++;
      continue;
    }
    // «… الدين» و«… الله» تُلحق بما قبلها: «نور الدين»، «خير الله»
    if ((w === 'الدين' || w === 'الله') && out.length) {
      out[out.length - 1] += w;
      continue;
    }
    out.push(w);
  }
  return out;
}

/** مسافة Damerau-Levenshtein (التبديل المتجاور يُحسب خطأً واحداً) */
export function editDistance(a: string, b: string): number {
  const A = [...a];
  const B = [...b];
  const d: number[][] = Array.from({ length: A.length + 1 }, (_, i) => {
    const row = new Array<number>(B.length + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 0; j <= B.length; j++) d[0]![j] = j;
  for (let i = 1; i <= A.length; i++) {
    for (let j = 1; j <= B.length; j++) {
      const cost = A[i - 1] === B[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && A[i - 1] === B[j - 2] && A[i - 2] === B[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  }
  return d[A.length]![B.length]!;
}

/** تشابه كلمتين من ٠ إلى ١ (١ = متطابقتان بعد التوحيد) */
export function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const len = Math.max([...a].length, [...b].length);
  if (!len) return 0;
  return 1 - editDistance(a, b) / len;
}
