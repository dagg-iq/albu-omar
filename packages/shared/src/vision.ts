/**
 * معالجة صور الهوية بدوال نقية (بلا مكتبات أصلية): تعمل في التطبيق (أندرويد/آيفون عبر jpeg-js، والويب عبر canvas)
 * وفي الاختبارات. الصور RGBA (Uint8ClampedArray/Uint8Array) أو رمادية (Float32Array).
 *
 * - analyzeFrame: هل البطاقة داخل الإطار؟ أين زواياها الأربع (حتى ميل ±١٥°)؟ هل الصورة حادة؟ هل فيها انعكاس ضوء؟ ← توجيه للمستخدم
 * - CaptureGate: يقرر الالتقاط التلقائي حين تثبت البطاقة وتكون الصورة حادة في عدة إطارات متتالية
 * - warpQuad: قص البطاقة المائلة وتقويمها مستطيلاً (تحويل منظوري)
 * - enhance: توازن أبيض + تمديد الإضاءة + حدة خفيفة (لصورة الوجه)
 * - faceBoxOnCard: موضع صورة الوجه على البطاقة الوطنية العراقية (يُستبدل بمربع Gemini إن وُجد)
 */

export interface Img {
  width: number;
  height: number;
  /** RGBA */
  data: Uint8ClampedArray | Uint8Array;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** نسبة البطاقة القياسية ID-1 (٨٥٫٦ × ٥٣٫٩٨ مم) */
export const CARD_RATIO = 85.6 / 53.98;

export function toGray(img: Img): Float32Array {
  const { width: w, height: h, data } = img;
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * data[j]! + 0.587 * data[j + 1]! + 0.114 * data[j + 2]!;
  return g;
}

/** حدة الصورة: تباين لابلاسيان داخل منطقة (أعلى = أحدّ) */
export function sharpness(gray: Float32Array, w: number, h: number, r: Rect = { x: 0, y: 0, w, h }): number {
  const x0 = Math.max(1, Math.floor(r.x));
  const y0 = Math.max(1, Math.floor(r.y));
  const x1 = Math.min(w - 1, Math.floor(r.x + r.w));
  const y1 = Math.min(h - 1, Math.floor(r.y + r.h));
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      const lap = 4 * gray[i]! - gray[i - 1]! - gray[i + 1]! - gray[i - w]! - gray[i + w]!;
      sum += lap;
      sq += lap * lap;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sq / n - mean * mean;
}

/** نسبة البكسلات المحترقة (انعكاس ضوء) داخل منطقة */
export function glareRatio(gray: Float32Array, w: number, r: Rect): number {
  let hot = 0;
  let n = 0;
  for (let y = Math.floor(r.y); y < Math.floor(r.y + r.h); y++) {
    for (let x = Math.floor(r.x); x < Math.floor(r.x + r.w); x++) {
      if (gray[y * w + x]! >= 248) hot++;
      n++;
    }
  }
  return n ? hot / n : 0;
}

/** متوسط الإضاءة داخل منطقة (٠–٢٥٥) */
export function meanLuma(gray: Float32Array, w: number, r: Rect): number {
  let s = 0;
  let n = 0;
  for (let y = Math.floor(r.y); y < Math.floor(r.y + r.h); y++) {
    for (let x = Math.floor(r.x); x < Math.floor(r.x + r.w); x++) {
      s += gray[y * w + x]!;
      n++;
    }
  }
  return n ? s / n : 0;
}

export interface Pt {
  x: number;
  y: number;
}
/** زوايا البطاقة: أعلى-يسار، أعلى-يمين، أسفل-يمين، أسفل-يسار (بإحداثيات الصورة) */
export type Quad = [Pt, Pt, Pt, Pt];

/** أقصى ميل يُبحث عنه لكل حافة (البطاقة في اليد نادراً ما تميل أكثر) */
const MAX_TILT = (15 * Math.PI) / 180;
/** سقف شدة التدرّج لكل بكسل: حافة البطاقة على خلفية فاتحة ضعيفة (~٢٥) والنص الأسود داخلها قوي (~١٥٠)؛
 *  بالسقف تُقاس الحافة باستمراريتها لا بشدتها، فلا يغلب سطرُ نصٍّ داخلي حافةَ البطاقة */
const GRAD_CAP = 32;

interface EdgeLine {
  /** الخط: pos = b + a·(t − tc)، حيث t على امتداد الحافة (x للأفقية، y للعمودية) */
  a: number;
  b: number;
  tc: number;
  strength: number;
  contrast: number;
}

/**
 * يجد خط حافة واحدة بأي ميل حتى ±١٥°: يقسم الحافة إلى مقاطع، لكل مقطع «ملف» شدة التدرّج عبر شريط البحث،
 * ثم يجرّب كل (ميل، موضع) ويجمع الملفات على الخط المقترح (بحث Hough محصور). يُسقط أضعف مقطعين
 * فلا تفسد الأصابع الممسكة بطرف البطاقة النتيجة.
 */
function fitEdge(gray: Float32Array, w: number, h: number, horizontal: boolean, approx: number, band: number, t0: number, t1: number, segs: number, outward: 1 | -1): EdgeLine {
  const tc = (t0 + t1) / 2;
  const reach = Math.tan(MAX_TILT) * ((t1 - t0) / 2);
  const lim = horizontal ? h : w;
  const lo = Math.max(1, Math.floor(approx - band - reach));
  const hi = Math.min(lim - 2, Math.ceil(approx + band + reach));
  const n = hi - lo + 1;
  const tMax = (horizontal ? w : h) - 2;
  const mids: number[] = [];
  const prof: Float32Array[] = [];
  for (let k = 0; k < segs; k++) {
    const sa = Math.max(1, Math.round(t0 + ((t1 - t0) * k) / segs));
    const sb = Math.min(tMax, Math.round(t0 + ((t1 - t0) * (k + 1)) / segs));
    mids.push((sa + sb) / 2);
    const p = new Float32Array(Math.max(0, n));
    for (let i = 0; i < n; i++) {
      const q = lo + i;
      let sum = 0;
      let c = 0;
      for (let t = sa; t < sb; t++) {
        const g = horizontal ? Math.abs(gray[(q + 1) * w + t]! - gray[(q - 1) * w + t]!) : Math.abs(gray[t * w + q + 1]! - gray[t * w + q - 1]!);
        sum += g < GRAD_CAP ? g : GRAD_CAP;
        c++;
      }
      p[i] = c ? sum / c : 0;
    }
    prof.push(p);
  }
  if (n <= 0) return { a: 0, b: approx, tc, strength: 0, contrast: 0 };
  const keep = Math.max(1, segs - Math.floor(segs / 4));
  const vals = new Float32Array(segs);
  /** متوسط أقوى المقاطع على الخط (b قد يكون كسرياً: استيفاء خطي بين صفّين) */
  const scoreAt = (a: number, b: number) => {
    for (let k = 0; k < segs; k++) {
      const f = b + a * (mids[k]! - tc) - lo;
      const i = Math.floor(f);
      const t = f - i;
      const p = prof[k]!;
      vals[k] = i >= 0 && i + 1 < n ? p[i]! * (1 - t) + p[i + 1]! * t : i >= 0 && i < n ? p[i]! : 0;
    }
    vals.sort();
    let sc = 0;
    for (let k = segs - keep; k < segs; k++) sc += vals[k]!;
    return sc / keep;
  };
  let total = 0;
  let count = 0;
  const steps = 30;
  const bLo = Math.max(lo, Math.round(approx - band));
  const bHi = Math.min(hi, Math.round(approx + band));
  // أفضل ميل لكل موضع
  const perB = new Float32Array(Math.max(0, bHi - bLo + 1)).fill(-1);
  const perA = new Float32Array(perB.length);
  for (let st = -steps; st <= steps; st++) {
    const a = Math.tan((MAX_TILT * st) / steps);
    for (let b = bLo; b <= bHi; b++) {
      const sc = scoreAt(a, b);
      total += sc;
      count++;
      if (sc > perB[b - bLo]!) { perB[b - bLo] = sc; perA[b - bLo] = a; }
    }
  }
  let top = -1;
  for (let i = 0; i < perB.length; i++) if (perB[i]! > top) top = perB[i]!;
  // حافة البطاقة = أبعد خط قوي عن المركز (السطور والصورة داخل البطاقة أقرب للمركز)؛
  // نأخذ قمة محلية لا مجرد كتف منحدرٍ لقمة أقوى
  let pick = -1;
  for (let k = 0; k < perB.length; k++) {
    const i = outward < 0 ? k : perB.length - 1 - k;
    const v = perB[i]!;
    if (v >= top * 0.7 && v >= (perB[i - 1] ?? -1) && v >= (perB[i + 1] ?? -1)) { pick = i; break; }
  }
  if (pick < 0) return { a: 0, b: approx, tc, strength: 0, contrast: 0 };
  const mean = count ? total / count : 0;
  // تنعيم: ميل أدق (خُمس الخطوة) وموضع بربع بكسل حول الاختيار
  let fa = perA[pick]!;
  let fb = bLo + pick;
  let score = perB[pick]!;
  const da = Math.atan(fa);
  const step = MAX_TILT / steps;
  for (let i = -5; i <= 5; i++) {
    const a = Math.tan(da + (step * i) / 5);
    for (let j = -4; j <= 4; j++) {
      const b = bLo + pick + j / 4;
      const sc = scoreAt(a, b);
      if (sc > score) { score = sc; fa = a; fb = b; }
    }
  }
  return { a: fa, b: fb, tc, strength: score, contrast: score / (mean + 1e-3) };
}

/** تقاطع حافة أفقية (y = b + a(x − tc)) مع عمودية (x = b + a(y − tc)) */
function corner(hz: EdgeLine, vt: EdgeLine): Pt {
  // x = vt.b + vt.a·(hz.b + hz.a·(x − hz.tc) − vt.tc)
  const x = (vt.b + vt.a * (hz.b - hz.a * hz.tc - vt.tc)) / (1 - vt.a * hz.a);
  return { x, y: hz.b + hz.a * (x - hz.tc) };
}

const dist = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);

/**
 * يبحث عن حواف البطاقة حول الإطار الموجّه ويعيد زواياها الأربع (تعمل مع ميل حتى ±١٥°)،
 * والمستطيل المحيط بها، وزاوية الميل، وثقة ٠–١ (هل الحواف الأربع واضحة ومتسقة وبنسبة البطاقة؟).
 */
export function findCard(gray: Float32Array, w: number, h: number, guide: Rect): { rect: Rect; quad: Quad; angle: number; confidence: number } {
  const band = 0.22; // مدى البحث حول كل حافة من أبعاد الإطار
  const dy = guide.h * band;
  const dx = guide.w * band;
  const xa = guide.x + guide.w * 0.1;
  const xb = guide.x + guide.w * 0.9;
  const ya = guide.y + guide.h * 0.12;
  const yb = guide.y + guide.h * 0.88;
  const top = fitEdge(gray, w, h, true, guide.y, dy, xa, xb, 16, -1);
  const bottom = fitEdge(gray, w, h, true, guide.y + guide.h, dy, xa, xb, 16, 1);
  const left = fitEdge(gray, w, h, false, guide.x, dx, ya, yb, 10, -1);
  const right = fitEdge(gray, w, h, false, guide.x + guide.w, dx, ya, yb, 10, 1);

  const quad: Quad = [corner(top, left), corner(top, right), corner(bottom, right), corner(bottom, left)];
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const rect = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  // الميل: الحافة العليا تميل بـ atan(a) واليسرى بـ −atan(a) لنفس دوران البطاقة
  const tilts = [Math.atan(top.a), Math.atan(bottom.a), -Math.atan(left.a), -Math.atan(right.a)];
  const angle = (tilts.reduce((s, t) => s + t, 0) / 4) * (180 / Math.PI);
  const skew = (Math.max(...tilts) - Math.min(...tilts)) * (180 / Math.PI);

  const edges = [top, bottom, left, right];
  // كل حافة: قوة مطلقة كافية + قمة بارزة عن بقية الاحتمالات
  const edgeScore = edges.map((e) => Math.min(1, Math.max(0, (e.strength - 8) / 22)) * Math.min(1, Math.max(0, (e.contrast - 1.3) / 1.2)));
  const cw = (dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2;
  const ch = (dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2;
  const ratio = ch > 0 ? cw / ch : 0;
  const ratioScore = ratio > 0 ? Math.max(0, 1 - Math.abs(Math.log(ratio / CARD_RATIO)) / 0.25) : 0;
  const sizeScore = Math.min(1, (cw * ch) / (guide.w * guide.h * 0.55));
  // حواف غير متوازية (منظور شديد أو حافة خاطئة) تُضعف الثقة
  const skewScore = Math.max(0, 1 - Math.max(0, skew - 4) / 8);
  const confidence = (Math.min(...edgeScore) * 0.6 + ratioScore * 0.25 + sizeScore * 0.15) * skewScore;
  return { rect, quad, angle, confidence: cw > 0 && ch > 0 ? confidence : 0 };
}

export type FrameHint = 'ok' | 'no_card' | 'closer' | 'blurry' | 'glare' | 'dark' | 'align';
export const FRAME_HINT_TEXT: Record<FrameHint, string> = {
  ok: 'ثبّت يدك… جارٍ الالتقاط',
  no_card: 'ضع وجه الهوية داخل الإطار',
  closer: 'قرّب الهوية أكثر',
  blurry: 'ثبّت يدك — الصورة مهزوزة',
  glare: 'يوجد انعكاس ضوء — غيّر زاوية الهوية قليلاً',
  dark: 'المكان مظلم — اقترب من الضوء',
  align: 'اجعل الهوية مستقيمة داخل الإطار',
};

export interface FrameAnalysis {
  hint: FrameHint;
  rect: Rect | null;
  /** زوايا البطاقة (حين تُكتشف) — للقص المستقيم بتصحيح الميل */
  quad: Quad | null;
  /** ميل البطاقة بالدرجات (موجب = مع عقارب الساعة) */
  angle: number;
  confidence: number;
  sharpness: number;
  glare: number;
  luma: number;
}

/** الإطار الموجّه: مستطيل بنسبة البطاقة يملأ ٨٦٪ من عرض الصورة في وسطها */
export function guideRect(w: number, h: number, fill = 0.86): Rect {
  let gw = w * fill;
  let gh = gw / CARD_RATIO;
  if (gh > h * fill) {
    gh = h * fill;
    gw = gh * CARD_RATIO;
  }
  return { x: (w - gw) / 2, y: (h - gh) / 2, w: gw, h: gh };
}

/**
 * تحليل إطار واحد من الكاميرا (صورة مصغّرة ~٣٢٠ بكسل عرضاً تكفي).
 * عتبة الحدة نسبية لحجم الصورة المصغّرة؛ تُضبط بالتجربة على الهاتف (minSharpness).
 */
export function analyzeFrame(img: Img, opts: { minSharpness?: number; guide?: Rect } = {}): FrameAnalysis {
  const { width: w, height: h } = img;
  const gray = toGray(img);
  const guide = opts.guide ?? guideRect(w, h);
  const { rect, quad, angle, confidence } = findCard(gray, w, h, guide);
  const inner = confidence > 0.35 ? shrink(rect, 0.1 + Math.min(0.15, Math.abs(angle) / 100)) : shrink(guide, 0.08);
  const luma = meanLuma(gray, w, inner);
  const sharp = sharpness(gray, w, h, inner);
  const glare = glareRatio(gray, w, inner);
  let hint: FrameHint = 'ok';
  if (luma < 45) hint = 'dark';
  else if (confidence < 0.35) hint = 'no_card';
  else if (rect.w < guide.w * 0.7) hint = 'closer';
  else if (confidence < 0.55 || Math.abs(angle) > 12) hint = 'align';
  else if (glare > 0.04) hint = 'glare';
  else if (sharp < (opts.minSharpness ?? 60)) hint = 'blurry';
  const found = confidence > 0.35;
  return { hint, rect: found ? rect : null, quad: found ? quad : null, angle: found ? angle : 0, confidence, sharpness: sharp, glare, luma };
}

export function shrink(r: Rect, by: number): Rect {
  return { x: r.x + r.w * by, y: r.y + r.h * by, w: r.w * (1 - 2 * by), h: r.h * (1 - 2 * by) };
}

/**
 * بوابة الالتقاط التلقائي: يلتقط حين تكون آخر `need` إطارات «ok» والبطاقة لم تتحرك أكثر من ٤٪ بينها.
 * يحتفظ بالأحدّ بينها (لاختيار أوضح لقطة).
 */
export class CaptureGate {
  private history: FrameAnalysis[] = [];
  constructor(private need = 3) {}
  push(a: FrameAnalysis): boolean {
    this.history.push(a);
    if (this.history.length > this.need) this.history.shift();
    if (this.history.length < this.need || !this.history.every((x) => x.hint === 'ok' && x.rect)) return false;
    const r0 = this.history[0]!.rect!;
    return this.history.every((x) => {
      const r = x.rect!;
      const tol = Math.max(r0.w, r0.h) * 0.04;
      return Math.abs(r.x - r0.x) < tol && Math.abs(r.y - r0.y) < tol && Math.abs(r.w - r0.w) < tol && Math.abs(r.h - r0.h) < tol;
    });
  }
  /** الثبات ٠–١ (لشريط التقدم حول الإطار) */
  progress(): number {
    let n = 0;
    for (let i = this.history.length - 1; i >= 0 && this.history[i]!.hint === 'ok'; i--) n++;
    return n / this.need;
  }
  reset() {
    this.history = [];
  }
}

/** يقص منطقة من صورة RGBA */
export function crop(img: Img, r: Rect): Img {
  const x0 = Math.max(0, Math.round(r.x));
  const y0 = Math.max(0, Math.round(r.y));
  const w = Math.max(1, Math.min(img.width - x0, Math.round(r.w)));
  const h = Math.max(1, Math.min(img.height - y0, Math.round(r.h)));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const src = ((y0 + y) * img.width + x0) * 4;
    out.set(img.data.subarray(src, src + w * 4), y * w * 4);
  }
  return { width: w, height: h, data: out };
}

/** حل نظام خطي صغير (حذف غاوس مع محور جزئي) */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (Math.abs(M[p]![c]!) < 1e-12) return null;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

/** التحويل المنظوري الذي يأخذ مستطيل الناتج (w×h) إلى الرباعي quad في الصورة الأصل */
export function homography(w: number, h: number, quad: Quad): number[] | null {
  const src: Pt[] = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]!;
    const { x: u, y: v } = quad[i]!;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const s = solve(A, b);
  return s ? [...s, 1] : null;
}

/** توسيع الرباعي من مركزه بنسبة (هامش حتى لا تُقص حواف الحروف) */
export function expandQuad(q: Quad, by: number): Quad {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  return q.map((p) => ({ x: cx + (p.x - cx) * (1 + by), y: cy + (p.y - cy) * (1 + by) })) as Quad;
}

/**
 * يقص البطاقة المائلة ويجعلها مستقيمة: يأخذ الرباعي من الصورة ويرسمه مستطيلاً w×h (استيفاء ثنائي الخطية).
 * ما يقع خارج الصورة يُملأ بأقرب بكسل على الحافة.
 */
export function warpQuad(img: Img, quad: Quad, w: number, h: number): Img {
  const H = homography(w, h, quad);
  const out = new Uint8ClampedArray(w * h * 4);
  if (!H) return { width: w, height: h, data: out };
  const W = img.width;
  const maxX = img.width - 1;
  const maxY = img.height - 1;
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const py = y + 0.5;
    for (let x = 0; x < w; x++) {
      const px = x + 0.5;
      const z = H[6]! * px + H[7]! * py + H[8]!;
      let sx = (H[0]! * px + H[1]! * py + H[2]!) / z - 0.5;
      let sy = (H[3]! * px + H[4]! * py + H[5]!) / z - 0.5;
      sx = sx < 0 ? 0 : sx > maxX ? maxX : sx;
      sy = sy < 0 ? 0 : sy > maxY ? maxY : sy;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const y1 = y0 < maxY ? y0 + 1 : y0;
      const tx = sx - x0;
      const ty = sy - y0;
      const o = (y * w + x) * 4;
      const i00 = (y0 * W + x0) * 4;
      const i01 = (y0 * W + x1) * 4;
      const i10 = (y1 * W + x0) * 4;
      const i11 = (y1 * W + x1) * 4;
      for (let c = 0; c < 4; c++) {
        out[o + c] = (d[i00 + c]! * (1 - tx) + d[i01 + c]! * tx) * (1 - ty) + (d[i10 + c]! * (1 - tx) + d[i11 + c]! * tx) * ty;
      }
    }
  }
  return { width: w, height: h, data: out };
}

/** تغيير الحجم (ثنائي الخطية) */
export function resize(img: Img, w: number, h: number): Img {
  const out = new Uint8ClampedArray(w * h * 4);
  const sx = img.width / w;
  const sy = img.height / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(img.height - 1, (y + 0.5) * sy - 0.5);
    const y0 = Math.max(0, Math.floor(fy));
    const y1 = Math.min(img.height - 1, y0 + 1);
    const ty = Math.max(0, fy - y0);
    for (let x = 0; x < w; x++) {
      const fx = Math.min(img.width - 1, (x + 0.5) * sx - 0.5);
      const x0 = Math.max(0, Math.floor(fx));
      const x1 = Math.min(img.width - 1, x0 + 1);
      const tx = Math.max(0, fx - x0);
      for (let c = 0; c < 4; c++) {
        const a = img.data[(y0 * img.width + x0) * 4 + c]!;
        const b = img.data[(y0 * img.width + x1) * 4 + c]!;
        const d = img.data[(y1 * img.width + x0) * 4 + c]!;
        const e = img.data[(y1 * img.width + x1) * 4 + c]!;
        out[(y * w + x) * 4 + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
      }
    }
  }
  return { width: w, height: h, data: out };
}

function percentile(hist: Uint32Array, total: number, p: number): number {
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i]!;
    if (acc >= total * p) return i;
  }
  return 255;
}

/**
 * تحسين صورة الوجه: توازن أبيض (عالم رمادي، مقيّد) ← تمديد الإضاءة (١٪–٩٩٪) ← حدة خفيفة (unsharp).
 * صور الهويات غالباً باهتة ومائلة للأصفر/الأخضر؛ هذا يعيدها طبيعية دون مبالغة.
 */
export function enhance(img: Img, opts: { sharpen?: number } = {}): Img {
  const { width: w, height: h, data } = img;
  const n = w * h;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < n * 4; i += 4) { r += data[i]!; g += data[i + 1]!; b += data[i + 2]!; }
  const avg = (r + g + b) / 3 / n;
  // معامل كل قناة مقيّد بين ٠٫٧٥ و١٫٣٥ (ضوء المصابيح الصفراء) حتى لا تتلون البشرة
  const k = [r, g, b].map((s) => Math.min(1.35, Math.max(0.75, avg / Math.max(1, s / n))));
  const out = new Uint8ClampedArray(n * 4);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n * 4; i += 4) {
    out[i] = data[i]! * k[0]!;
    out[i + 1] = data[i + 1]! * k[1]!;
    out[i + 2] = data[i + 2]! * k[2]!;
    out[i + 3] = 255;
    hist[Math.round(0.299 * out[i]! + 0.587 * out[i + 1]! + 0.114 * out[i + 2]!)]!++;
  }
  const lo = percentile(hist, n, 0.01);
  const hi = Math.max(lo + 40, percentile(hist, n, 0.99));
  const scale = 255 / (hi - lo);
  for (let i = 0; i < n * 4; i += 4) for (let c = 0; c < 3; c++) out[i + c] = (out[i + c]! - lo) * scale;
  const amt = opts.sharpen ?? 0.35;
  if (amt > 0 && w > 2 && h > 2) {
    const src = out.slice();
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const blur = (src[i + c - 4]! + src[i + c + 4]! + src[i + c - w * 4]! + src[i + c + w * 4]! + src[i + c]! * 4) / 8;
          out[i + c] = src[i + c]! + (src[i + c]! - blur) * amt * 2;
        }
      }
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * موضع صورة الوجه على وجه البطاقة الوطنية العراقية الموحدة (الصورة في الجهة اليسرى).
 * نسب تقريبية من البطاقة، بهامش؛ مربع Gemini (faceBox) أدق ويُفضَّل إن وُجد.
 */
export function faceBoxOnCard(card: { width: number; height: number }, faceBox?: Rect | null): Rect {
  if (faceBox && faceBox.w > 4 && faceBox.h > 4) {
    // مربع بهامش ٢٥٪ حول الوجه
    const side = Math.max(faceBox.w, faceBox.h) * 1.5;
    const cx = faceBox.x + faceBox.w / 2;
    const cy = faceBox.y + faceBox.h / 2;
    return clampRect({ x: cx - side / 2, y: cy - side / 2, w: side, h: side }, card);
  }
  const w = card.width;
  const h = card.height;
  const side = Math.min(w * 0.3, h * 0.62);
  return clampRect({ x: w * 0.05, y: h * 0.24, w: side, h: side }, card);
}

function clampRect(r: Rect, img: { width: number; height: number }): Rect {
  const x = Math.max(0, Math.min(img.width - 1, r.x));
  const y = Math.max(0, Math.min(img.height - 1, r.y));
  return { x, y, w: Math.min(img.width - x, r.w), h: Math.min(img.height - y, r.h) };
}

/** صورة الوجه النهائية: قص ← مربع ٥١٢ ← تحسين */
export function faceFromCard(card: Img, faceBox?: Rect | null, size = 512): Img {
  const box = faceBoxOnCard(card, faceBox);
  return enhance(resize(crop(card, box), size, size));
}
