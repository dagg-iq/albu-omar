import {
  analyzeFrame, crop, enhance, expandQuad, faceFromCard, guideRect, MEDIA, resize, ROSTER, verifyRegistration, warpQuad,
  type IdReadResult, type Img, type Quad, type Rect, type VerifyResult,
} from '@albuomar/shared';
import { useSyncExternalStore } from 'react';
import { decodeImage, encodeJpeg } from './image-io';

/**
 * حالة التسجيل بين الشاشات (الاسم ← تصوير الهوية ← التحقق ← الرقم والرمز).
 * في الذاكرة فقط: صورة الهوية لا تُحفظ على الهاتف.
 */
export interface RegState {
  typedName: string;
  /** صورة الهوية بعد القص والتحسين (data URL) */
  cardImage: string | null;
  /** مصفوفة الهوية المحسّنة (لقص الوجه بعد معرفة مربعه) */
  cardPixels: Img | null;
  faceImage: string | null;
  /** نسخة صغيرة من الوجه للقوائم والدردشة */
  faceSmall: string | null;
  read: IdReadResult | null;
  /** هل وُجدت حواف البطاقة آلياً؟ */
  detected: boolean;
}

const EMPTY: RegState = { typedName: '', cardImage: null, cardPixels: null, faceImage: null, faceSmall: null, read: null, detected: false };
let state: RegState = EMPTY;
const listeners = new Set<() => void>();

export function setReg(patch: Partial<RegState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export function resetReg() {
  state = EMPTY;
  listeners.forEach((l) => l());
}
export function getReg() {
  return state;
}
export function useReg(): RegState {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => state,
    () => state,
  );
}

/** حجم صورة التحليل (أصغر = أسرع؛ ٣٢٠ تكفي لإيجاد الحواف وقياس الحدة) */
export const ANALYSIS_W = 320;
/**
 * أقصى عرض لصورة الهوية المحفوظة (١٥٠٠): واضحة للمسؤول، ومنها تُقص صورة الوجه بتفاصيل حقيقية
 * (الوجه ~ربع عرض البطاقة ≈ ٤٠٠ بكسل حقيقي بدل ~٢٧٥ سابقاً).
 */
const CARD_W = MEDIA.idCard.width;
/** دقة فك الصورة الملتقطة: تكفي لبطاقة ١٥٠٠ بكسل حتى لو شغلت ٧٠٪ من الإطار */
const DECODE_W = 2200;

/**
 * من صورة كاملة (كاميرا أو معرض) إلى صورة هوية مقصوصة ومحسّنة.
 * guideFrac: الإطار الموجّه بنِسَب الصورة (من الكاميرا)؛ بدونه يُفترض في الوسط.
 */
export async function processCapture(uri: string, guideFrac?: Rect | null): Promise<{ cardImage: string; cardPixels: Img; detected: boolean }> {
  const full = await decodeImage(uri, DECODE_W);
  const s = ANALYSIS_W / full.width;
  const small = resize(full, ANALYSIS_W, Math.max(1, Math.round(full.height * s)));
  const guide = guideFrac
    ? { x: guideFrac.x * small.width, y: guideFrac.y * small.height, w: guideFrac.w * small.width, h: guideFrac.h * small.height }
    : guideRect(small.width, small.height);
  const a = analyzeFrame(small, { guide, minSharpness: 0 });
  const detected = !!a.quad && a.confidence >= 0.5;
  let card: Img;
  if (detected) {
    // الزوايا الأربع بدقة الصورة الكاملة + هامش ٢٪ حتى لا تُقص الحروف، ثم تقويم الميل
    const q = expandQuad(a.quad!.map((p) => ({ x: p.x / s, y: p.y / s })) as Quad, 0.04);
    const side = (i: number, j: number) => Math.hypot(q[i]!.x - q[j]!.x, q[i]!.y - q[j]!.y);
    const cw = (side(0, 1) + side(3, 2)) / 2;
    const ch = (side(0, 3) + side(1, 2)) / 2;
    const outW = Math.round(Math.min(CARD_W, cw));
    card = warpQuad(full, q, outW, Math.max(1, Math.round((outW * ch) / cw)));
  } else {
    // لم تُكتشف الحواف: الإطار الموجّه بهامش أوسع
    const m = 0.04;
    const r: Rect = {
      x: Math.max(0, (guide.x - guide.w * m) / s),
      y: Math.max(0, (guide.y - guide.h * m) / s),
      w: Math.min(full.width, (guide.w * (1 + 2 * m)) / s),
      h: Math.min(full.height, (guide.h * (1 + 2 * m)) / s),
    };
    card = crop(full, r);
    if (card.width > CARD_W) card = resize(card, CARD_W, Math.round((card.height * CARD_W) / card.width));
  }
  card = enhance(card);
  return { cardImage: await encodeJpeg(card, MEDIA.idCard.quality), cardPixels: card, detected };
}

/** صورة الوجه من الهوية لتكون الصورة الشخصية: كبيرة واضحة (٦٤٠) + صغيرة للقوائم (١٦٠) */
export async function faceImageFrom(card: Img, faceBox: Rect | null | undefined): Promise<{ faceImage: string; faceSmall: string }> {
  const face = faceFromCard(card, faceBox ?? null, MEDIA.face.size);
  const small = resize(face, MEDIA.faceSmall.size, MEDIA.faceSmall.size);
  return { faceImage: await encodeJpeg(face, MEDIA.face.quality), faceSmall: await encodeJpeg(small, MEDIA.faceSmall.quality) };
}

/** معاينة محلية للقرار (القرار النهائي على الخادم) */
export function previewDecision(typedName: string, read: IdReadResult | null): VerifyResult {
  return verifyRegistration({ typedName, card: read?.card ?? null, roster: ROSTER });
}
