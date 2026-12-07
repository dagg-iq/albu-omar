/**
 * معالجة صور الهوية بدوال نقية (بلا مكتبات أصلية): تعمل في التطبيق (أندرويد/آيفون عبر jpeg-js، والويب عبر canvas)
 * وفي الاختبارات. الصور RGBA (Uint8ClampedArray/Uint8Array) أو رمادية (Float32Array).
 *
 * - analyzeFrame: هل البطاقة داخل الإطار؟ أين حوافها؟ هل الصورة حادة؟ هل فيها انعكاس ضوء؟ ← توجيه للمستخدم
 * - CaptureGate: يقرر الالتقاط التلقائي حين تثبت البطاقة وتكون الصورة حادة في عدة إطارات متتالية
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

/**
 * يبحث عن حواف البطاقة حول الإطار الموجّه: لكل حافة (أعلى/أسفل/يمين/يسار) يجمع شدة التدرّج على امتداد
 * الحافة داخل شريط بحث، ويأخذ أقوى موضع. يعيد المستطيل وثقة ٠–١ (هل الحواف الأربع واضحة ومتسقة؟).
 * البطاقة تُمسك عادة موازية للإطار، فالمستطيل المحاذي للمحاور يكفي للتوجيه والقص؛ الدوران الكبير يُرفض بثقة منخفضة.
 */
export function findCard(gray: Float32Array, w: number, h: number, guide: Rect): { rect: Rect; confidence: number } {
  const band = 0.22; // نسبة البحث حول كل حافة من أبعاد الإطار
  const gx = (x: number, y: number) => Math.abs(gray[y * w + x + 1]! - gray[y * w + x - 1]!);
  const gy = (x: number, y: number) => Math.abs(gray[(y + 1) * w + x]! - gray[(y - 1) * w + x]!);
  const clampX = (x: number) => Math.max(1, Math.min(w - 2, Math.round(x)));
  const clampY = (y: number) => Math.max(1, Math.min(h - 2, Math.round(y)));

  // قوة حافة أفقية عند صف y (على امتداد الجزء الأوسط من عرض الإطار)
  const rowEdge = (y: number) => {
    let s = 0;
    const xa = clampX(guide.x + guide.w * 0.15);
    const xb = clampX(guide.x + guide.w * 0.85);
    for (let x = xa; x < xb; x += 2) s += gy(x, y);
    return s / Math.max(1, (xb - xa) / 2);
  };
  const colEdge = (x: number) => {
    let s = 0;
    const ya = clampY(guide.y + guide.h * 0.15);
    const yb = clampY(guide.y + guide.h * 0.85);
    for (let y = ya; y < yb; y += 2) s += gx(x, y);
    return s / Math.max(1, (yb - ya) / 2);
  };
  const best = (from: number, to: number, f: (v: number) => number, clamp: (v: number) => number) => {
    let bv = -1;
    let bp = from;
    let total = 0;
    let n = 0;
    for (let p = clamp(from); p <= clamp(to); p++) {
      const v = f(p);
      total += v;
      n++;
      if (v > bv) { bv = v; bp = p; }
    }
    // التباين بين أقوى موضع والمتوسط: حافة حقيقية = قمة واضحة
    return { pos: bp, strength: bv, contrast: n ? bv / (total / n + 1e-3) : 0 };
  };
  const dy = guide.h * band;
  const dx = guide.w * band;
  const top = best(guide.y - dy, guide.y + dy, rowEdge, clampY);
  const bottom = best(guide.y + guide.h - dy, guide.y + guide.h + dy, rowEdge, clampY);
  const left = best(guide.x - dx, guide.x + dx, colEdge, clampX);
  const right = best(guide.x + guide.w - dx, guide.x + guide.w + dx, colEdge, clampX);

  const rect = { x: left.pos, y: top.pos, w: right.pos - left.pos, h: bottom.pos - top.pos };
  const edges = [top, bottom, left, right];
  // كل حافة: قوة مطلقة كافية (تدرّج > ١٢ مستوى) + قمة بارزة عن محيطها
  const edgeScore = edges.map((e) => Math.min(1, Math.max(0, (e.strength - 8) / 22)) * Math.min(1, Math.max(0, (e.contrast - 1.3) / 1.2)));
  const ratio = rect.h > 0 ? rect.w / rect.h : 0;
  const ratioScore = ratio > 0 ? Math.max(0, 1 - Math.abs(Math.log(ratio / CARD_RATIO)) / 0.25) : 0;
  const sizeScore = Math.min(1, (rect.w * rect.h) / (guide.w * guide.h * 0.55));
  const confidence = Math.min(...edgeScore) * 0.6 + ratioScore * 0.25 + sizeScore * 0.15;
  return { rect, confidence: rect.w > 0 && rect.h > 0 ? confidence : 0 };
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
  const { rect, confidence } = findCard(gray, w, h, guide);
  const inner = confidence > 0.35 ? shrink(rect, 0.08) : shrink(guide, 0.08);
  const luma = meanLuma(gray, w, inner);
  const sharp = sharpness(gray, w, h, inner);
  const glare = glareRatio(gray, w, inner);
  let hint: FrameHint = 'ok';
  if (luma < 45) hint = 'dark';
  else if (confidence < 0.35) hint = 'no_card';
  else if (rect.w < guide.w * 0.7) hint = 'closer';
  else if (confidence < 0.55) hint = 'align';
  else if (glare > 0.04) hint = 'glare';
  else if (sharp < (opts.minSharpness ?? 60)) hint = 'blurry';
  return { hint, rect: confidence > 0.35 ? rect : null, confidence, sharpness: sharp, glare, luma };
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
