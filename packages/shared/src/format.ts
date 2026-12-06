const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

/** يحوّل الأرقام إلى أرقام عربية مشرقية، والفاصلة العشرية إلى «٫». */
export function arDigits(input: string | number): string {
  return String(input)
    .replace(/[0-9]/g, (d) => AR[Number(d)]!)
    .replace(/\./g, '٫');
}

/** أرقام عربية أو فارسية أو إنكليزية ← إنكليزية */
export function toLatinDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** ٢٥٠٠٠ ← «٢٥٬٠٠٠» (فاصل الآلاف العربي) */
export function groupThousands(n: number): string {
  if (!Number.isSafeInteger(n)) throw new RangeError(`مبلغ غير صحيح: ${n}`);
  const neg = n < 0;
  const s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  return (neg ? '−' : '') + arDigits(s);
}

/** «٢٥٬٠٠٠ د.ع» */
export function formatIQD(n: number): string {
  return `${groupThousands(n)} د.ع`;
}

/** مختصر للبطاقات: ٢٥٠٠ ← «٢٫٥ ألف»، ١٥٠٠٠٠٠ ← «١٫٥ مليون» */
export function formatIQDShort(n: number): string {
  if (!Number.isSafeInteger(n)) throw new RangeError(`مبلغ غير صحيح: ${n}`);
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  const trim = (x: number) => arDigits(String(Math.round(x * 10) / 10));
  if (abs >= 1_000_000) return `${sign}${trim(abs / 1_000_000)} مليون`;
  if (abs >= 1_000) return `${sign}${trim(abs / 1_000)} ألف`;
  return `${sign}${arDigits(abs)}`;
}

/**
 * يقرأ مبلغاً كما يكتبه الناس: «25000»، «٢٥٬٠٠٠»، «25,000»، «25 الف»، «٢٥ ألف»، «1.5 مليون».
 * يعيد عدداً صحيحاً موجباً أو صفراً، أو null إن لم يكن مبلغاً صالحاً.
 */
export function parseAmount(input: string): number | null {
  let s = toLatinDigits(input.trim()).replace(/دينار|د\.ع|IQD/gi, '').trim();
  let mult = 1;
  const unit = s.match(/(مليون|ملايين|الف|ألف|آلاف|الاف)$/);
  if (unit) {
    mult = unit[1]!.startsWith('مل') ? 1_000_000 : 1_000;
    s = s.slice(0, -unit[1]!.length).trim();
  }
  s = s.replace(/[٬,\s]/g, '').replace('٫', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  // حساب بلا كسور عائمة: «1.5» × ١٠٠٠ = ١٥٠٠ بالضبط
  const [intPart, frac = ''] = s.split('.') as [string, string?];
  const scale = 10 ** frac.length;
  const scaled = BigInt(intPart + frac) * BigInt(mult);
  if (scaled % BigInt(scale) !== 0n) return null; // كسر من الدينار
  const value = scaled / BigInt(scale);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(value);
}

const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function formatDate(d: Date): string {
  return `${arDigits(d.getDate())} ${MONTHS[d.getMonth()]} ${arDigits(d.getFullYear())}`;
}

export function formatDayDate(d: Date): string {
  return `${DAYS[d.getDay()]}، ${arDigits(d.getDate())} ${MONTHS[d.getMonth()]}`;
}

/** العدد مع المعدود بالعربية: countOf(٣, 'شخص', 'شخصان', 'أشخاص') ← «٣ أشخاص» */
export function countOf(n: number, one: string, two: string, few: string, many = one): string {
  if (n === 0) return `لا ${one}`;
  if (n === 1) return `${one} واحد`;
  if (n === 2) return two;
  if (n % 100 >= 3 && n % 100 <= 10) return `${arDigits(n)} ${few}`;
  return `${arDigits(n)} ${many}`;
}
