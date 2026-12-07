import { describe, expect, it } from 'vitest';
import { analyzeFrame, CaptureGate, CARD_RATIO, crop, enhance, expandQuad, faceBoxOnCard, faceFromCard, findCard, guideRect, resize, sharpness, toGray, warpQuad, type Img, type Quad, type Rect } from './vision';

function rng(seed: number) {
  let a = seed;
  return () => ((a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}

/** صورة صناعية: خلفية خشبية داكنة مشوّشة، بطاقة فاتحة فيها سطور نص داكنة */
function scene(w: number, h: number, card: Rect | null, opts: { glare?: boolean; dark?: number; tint?: [number, number, number] } = {}): Img {
  const r = rng(7);
  const data = new Uint8ClampedArray(w * h * 4);
  const [tr, tg, tb] = opts.tint ?? [1, 1, 1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 60 + r() * 30;
      if (card && x >= card.x && x < card.x + card.w && y >= card.y && y < card.y + card.h) {
        v = 205 + r() * 10;
        const ly = (y - card.y) / card.h;
        const lx = (x - card.x) / card.w;
        if (lx > 0.4 && lx < 0.92 && Math.floor(ly * 12) % 2 === 1 && ly > 0.2 && ly < 0.85) v = 50; // سطور نص
        if (lx > 0.05 && lx < 0.33 && ly > 0.25 && ly < 0.8) v = 120 + 40 * Math.sin(lx * 60) ; // الصورة
        if (opts.glare && lx > 0.45 && lx < 0.75 && ly > 0.2 && ly < 0.6) v = 255;
      }
      v *= opts.dark ?? 1;
      const i = (y * w + x) * 4;
      data[i] = v * tr; data[i + 1] = v * tg; data[i + 2] = v * tb; data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function blur(img: Img, radius: number): Img {
  let cur = img;
  for (let k = 0; k < radius; k++) {
    const out = new Uint8ClampedArray(cur.data.length);
    const { width: w, height: h } = cur;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += cur.data[(yy * w + xx) * 4 + c]!; n++; }
      }
      out[(y * w + x) * 4 + c] = s / n;
    }
    cur = { width: w, height: h, data: out };
  }
  return cur;
}

const W = 320, H = 240;
const g = guideRect(W, H);
const cardAt = (scale = 1, dx = 0, dy = 0): Rect => {
  const w = g.w * scale, h = w / CARD_RATIO;
  return { x: Math.round(W / 2 - w / 2 + dx), y: Math.round(H / 2 - h / 2 + dy), w: Math.round(w), h: Math.round(h) };
};

describe('الرؤية', () => {
  it('الإطار الموجّه بنسبة البطاقة', () => {
    expect(g.w / g.h).toBeCloseTo(CARD_RATIO, 5);
    expect(g.x).toBeGreaterThan(0);
  });

  it('يجد حواف البطاقة بدقة ±٣ بكسل', () => {
    for (const [s, dx, dy] of [[1, 0, 0], [0.95, 6, -4], [0.9, -8, 5]] as const) {
      const c = cardAt(s, dx, dy);
      const { rect, confidence } = findCard(toGray(scene(W, H, c)), W, H, g);
      expect(confidence).toBeGreaterThan(0.6);
      for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(rect[k] - c[k])).toBeLessThanOrEqual(3);
    }
  });

  it('لا بطاقة ← ثقة منخفضة وتوجيه «ضع الهوية»', () => {
    const a = analyzeFrame(scene(W, H, null));
    expect(a.hint).toBe('no_card');
    expect(a.rect).toBeNull();
  });

  it('بطاقة واضحة ← ok، ومهزوزة ← blurry', () => {
    const sharpScene = scene(W, H, cardAt(0.97));
    const ok = analyzeFrame(sharpScene);
    expect(ok.hint).toBe('ok');
    const b = analyzeFrame(blur(sharpScene, 3));
    expect(b.sharpness).toBeLessThan(ok.sharpness / 3);
    expect(b.hint === 'blurry' || b.hint === 'align').toBe(true);
  });

  it('بطاقة بعيدة ← قرّب، انعكاس ← glare، ظلام ← dark', () => {
    expect(analyzeFrame(scene(W, H, cardAt(0.6))).hint).toMatch(/closer|no_card|align/);
    expect(analyzeFrame(scene(W, H, cardAt(0.97), { glare: true })).hint).toBe('glare');
    expect(analyzeFrame(scene(W, H, cardAt(0.97), { dark: 0.15 })).hint).toBe('dark');
  });

  it('الحدة: الصورة الأصلية أحدّ من المموّهة', () => {
    const img = scene(W, H, cardAt());
    expect(sharpness(toGray(img), W, H)).toBeGreaterThan(sharpness(toGray(blur(img, 2)), W, H));
  });

  it('بوابة الالتقاط: ثلاثة إطارات ثابتة فقط', () => {
    const gate = new CaptureGate(3);
    const a = analyzeFrame(scene(W, H, cardAt(0.97)));
    const moved = analyzeFrame(scene(W, H, cardAt(0.97, 20, 0)));
    expect(gate.push(a)).toBe(false);
    expect(gate.push(moved)).toBe(false);
    expect(gate.push(a)).toBe(false); // تحرّكت بين الإطارات
    expect(gate.push(a)).toBe(false);
    expect(gate.push(a)).toBe(true);
    expect(gate.progress()).toBe(1);
  });

  it('القص وتغيير الحجم', () => {
    const img = scene(W, H, cardAt());
    const c = crop(img, { x: 10, y: 20, w: 50, h: 30 });
    expect([c.width, c.height]).toEqual([50, 30]);
    expect(c.data[0]).toBe(img.data[(20 * W + 10) * 4]);
    const r = resize(c, 25, 15);
    expect([r.width, r.height, r.data.length]).toEqual([25, 15, 25 * 15 * 4]);
  });

  it('التحسين: يصحح الميل اللوني ويمدّ الإضاءة', () => {
    const tinted = scene(120, 80, { x: 20, y: 15, w: 80, h: 50 }, { tint: [1.15, 1.1, 0.75], dark: 0.7 });
    const out = enhance(tinted, { sharpen: 0 });
    const mean = (im: Img, c: number) => { let s = 0; for (let i = c; i < im.data.length; i += 4) s += im.data[i]!; return s / (im.data.length / 4); };
    const before = mean(tinted, 0) / mean(tinted, 2);
    const after = mean(out, 0) / mean(out, 2);
    expect(before).toBeGreaterThan(1.4);
    expect(Math.abs(after - 1)).toBeLessThan(0.12);
    let lo = 255, hi = 0;
    for (let i = 0; i < out.data.length; i += 4) { lo = Math.min(lo, out.data[i + 1]!); hi = Math.max(hi, out.data[i + 1]!); }
    expect(hi - lo).toBeGreaterThan(200);
  });

  it('صورة الوجه: مربع ٥١٢ من الجهة اليسرى، أو من مربع Gemini', () => {
    const card = crop(scene(W, H, cardAt()), cardAt());
    const box = faceBoxOnCard(card);
    expect(box.x).toBeLessThan(card.width * 0.2);
    expect(box.w).toBeCloseTo(box.h, 0);
    const g2 = faceBoxOnCard(card, { x: 20, y: 30, w: 40, h: 50 });
    expect(g2.w).toBeCloseTo(75, 0);
    const face = faceFromCard(card);
    expect([face.width, face.height]).toEqual([512, 512]);
  });

  it('البطاقة المائلة حتى ١٠° على خلفية داكنة أو فاتحة (مثل طاولة بيضاء): زوايا ±٤ بكسل وميل ±١°', () => {
    for (const bg of [70, 232]) {
      for (const deg of [-8, 5, 10]) {
        const cw = g.w * 0.9;
        const img = tilted(W / 2 + 4, H / 2 - 3, cw, deg, bg);
        const { quad, angle, confidence } = findCard(toGray(img), W, H, g);
        expect(confidence).toBeGreaterThan(0.6);
        expect(Math.abs(angle - deg)).toBeLessThan(1);
        const truth = corners(W / 2 + 4, H / 2 - 3, cw, deg);
        quad.forEach((p, i) => {
          expect(Math.abs(p.x - truth[i]!.x)).toBeLessThanOrEqual(4);
          expect(Math.abs(p.y - truth[i]!.y)).toBeLessThanOrEqual(4);
        });
        expect(analyzeFrame(img, { minSharpness: 0 }).hint).toBe('ok');
      }
    }
  });

  it('ميل كبير (١٥°) ← «اجعلها مستقيمة» لا التقاط', () => {
    const a = analyzeFrame(tilted(W / 2, H / 2, g.w * 0.9, 15, 70), { minSharpness: 0 });
    expect(a.hint).toBe('align');
  });

  it('القص بتصحيح الميل يعيد البطاقة مستقيمة', () => {
    const cw = g.w * 0.9;
    const ch = cw / CARD_RATIO;
    const straight = warpQuad(tilted(W / 2, H / 2, cw, 0, 70), corners(W / 2, H / 2, cw, 0), 240, 151);
    const img = tilted(W / 2, H / 2, cw, 8, 70);
    const { quad } = findCard(toGray(img), W, H, g);
    const fixed = warpQuad(img, quad, 240, 151);
    // بلا تصحيح: قص المستطيل المحيط ثم تصغيره
    const xs = quad.map((p) => p.x), ys = quad.map((p) => p.y);
    const naive = resize(crop(img, { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }), 240, 151);
    const diff = (a: Img, b: Img) => {
      let s2 = 0;
      for (let i = 0; i < a.data.length; i += 4) s2 += Math.abs(a.data[i]! - b.data[i]!);
      return s2 / (a.data.length / 4);
    };
    expect(diff(fixed, straight)).toBeLessThan(12);
    expect(diff(naive, straight)).toBeGreaterThan(diff(fixed, straight) * 2.5);
    expect(ch).toBeGreaterThan(0);
    // الهامش يوسّع من المركز
    const e = expandQuad(quad, 0.1);
    expect(e[0].x).toBeLessThan(quad[0].x);
    expect(e[2].y).toBeGreaterThan(quad[2].y);
  });
});

/** زوايا بطاقة عرضها cw مدوّرة deg درجة حول (cx, cy) */
function corners(cx: number, cy: number, cw: number, deg: number): Quad {
  const ch = cw / CARD_RATIO;
  const a = (deg * Math.PI) / 180;
  const pt = (u: number, v: number) => ({ x: cx + u * Math.cos(a) - v * Math.sin(a), y: cy + u * Math.sin(a) + v * Math.cos(a) });
  return [pt(-cw / 2, -ch / 2), pt(cw / 2, -ch / 2), pt(cw / 2, ch / 2), pt(-cw / 2, ch / 2)];
}

/** بطاقة مدوّرة على خلفية مستوية bg (مع تشويش)، بنفس رسم البطاقة في scene */
function tilted(cx: number, cy: number, cw: number, deg: number, bg: number): Img {
  const ch = cw / CARD_RATIO;
  const r = rng(11);
  const data = new Uint8ClampedArray(W * H * 4);
  const a = (deg * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
    let val = bg + r() * 14;
    if (Math.abs(u) < cw / 2 && Math.abs(v) < ch / 2) {
      const lx = u / cw + 0.5, ly = v / ch + 0.5;
      val = 205 + r() * 10;
      if (lx > 0.4 && lx < 0.92 && Math.floor(ly * 12) % 2 === 1 && ly > 0.2 && ly < 0.85) val = 50;
      if (lx > 0.05 && lx < 0.33 && ly > 0.25 && ly < 0.8) val = 120 + 40 * Math.sin(lx * 60);
    }
    const i = (y * W + x) * 4;
    data[i] = val; data[i + 1] = val; data[i + 2] = val; data[i + 3] = 255;
  }
  return { width: W, height: H, data };
}
