/**
 * المبلغ كتابةً للوصولات: ٢٥٠٠٠ ← «خمسة وعشرون ألف دينار عراقي».
 * أعداد صحيحة موجبة حتى ٩٩٩ مليار. الصيغة المألوفة في الوصولات العراقية (المعدود مذكّر: دينار).
 */
const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة'];
const TEENS = ['عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مئة', 'مئتان', 'ثلاثمئة', 'أربعمئة', 'خمسمئة', 'ستمئة', 'سبعمئة', 'ثمانمئة', 'تسعمئة'];

/** ٠–٩٩٩ */
function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h]!);
  if (rest) {
    if (rest <= 10) parts.push(ONES[rest]!);
    else if (rest < 20) parts.push(TEENS[rest - 10]!);
    else {
      const o = rest % 10;
      const t = Math.floor(rest / 10);
      parts.push(o ? `${ONES[o]} و${TENS[t]}` : TENS[t]!);
    }
  }
  return parts.join(' و');
}

/** وحدة كبيرة (ألف/مليون/مليار) مع العدد قبلها بقواعد التمييز */
function scale(count: number, one: string, two: string, plural: string): string {
  if (count === 1) return one;
  if (count === 2) return two;
  if (count >= 3 && count <= 10) return `${below1000(count)} ${plural}`;
  // ١١ فما فوق: المعدود مفرد. وإن انتهى العدد بـ ١ أو ٢ بعد المئات (١٠١، ٢٠٢) يبقى المفرد كذلك
  return `${below1000(count)} ${one}`;
}

export function numberToArabicWords(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0 || n >= 1e12) throw new RangeError(`عدد غير مدعوم: ${n}`);
  if (n === 0) return 'صفر';
  const billions = Math.floor(n / 1e9);
  const millions = Math.floor((n % 1e9) / 1e6);
  const thousands = Math.floor((n % 1e6) / 1e3);
  const rest = n % 1000;
  const parts: string[] = [];
  if (billions) parts.push(scale(billions, 'مليار', 'ملياران', 'مليارات'));
  if (millions) parts.push(scale(millions, 'مليون', 'مليونان', 'ملايين'));
  if (thousands) parts.push(scale(thousands, 'ألف', 'ألفان', 'آلاف'));
  if (rest) parts.push(below1000(rest));
  return parts.join(' و');
}

/** «فقط خمسة وعشرون ألف دينار عراقي لا غير» */
export function amountInWords(n: number): string {
  return `فقط ${numberToArabicWords(n)} دينار عراقي لا غير`;
}
