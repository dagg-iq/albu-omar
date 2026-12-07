import {
  analyzeFrame, crop, enhance, faceFromCard, guideRect, resize, ROSTER, verifyRegistration,
  type IdReadResult, type Img, type Rect, type VerifyResult,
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
  read: IdReadResult | null;
  /** هل وُجدت حواف البطاقة آلياً؟ */
  detected: boolean;
}

const EMPTY: RegState = { typedName: '', cardImage: null, cardPixels: null, faceImage: null, read: null, detected: false };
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
/** أقصى عرض لصورة الهوية المحفوظة */
const CARD_W = 1100;

/**
 * من صورة كاملة (كاميرا أو معرض) إلى صورة هوية مقصوصة ومحسّنة.
 * guideFrac: الإطار الموجّه بنِسَب الصورة (من الكاميرا)؛ بدونه يُفترض في الوسط.
 */
export async function processCapture(uri: string, guideFrac?: Rect | null): Promise<{ cardImage: string; cardPixels: Img; detected: boolean }> {
  const full = await decodeImage(uri, 1600);
  const s = ANALYSIS_W / full.width;
  const small = resize(full, ANALYSIS_W, Math.max(1, Math.round(full.height * s)));
  const guide = guideFrac
    ? { x: guideFrac.x * small.width, y: guideFrac.y * small.height, w: guideFrac.w * small.width, h: guideFrac.h * small.height }
    : guideRect(small.width, small.height);
  const a = analyzeFrame(small, { guide, minSharpness: 0 });
  const detected = !!a.rect && a.confidence >= 0.5;
  // هامش ٢٪ حول الحواف المكتشفة حتى لا تُقص الحروف، أو الإطار الموجّه بهامش أوسع
  const base = detected ? a.rect! : guide;
  const m = detected ? 0.02 : 0.04;
  const r: Rect = {
    x: Math.max(0, (base.x - base.w * m) / s),
    y: Math.max(0, (base.y - base.h * m) / s),
    w: Math.min(full.width, (base.w * (1 + 2 * m)) / s),
    h: Math.min(full.height, (base.h * (1 + 2 * m)) / s),
  };
  let card = crop(full, r);
  if (card.width > CARD_W) card = resize(card, CARD_W, Math.round((card.height * CARD_W) / card.width));
  card = enhance(card);
  return { cardImage: await encodeJpeg(card, 0.88), cardPixels: card, detected };
}

/** صورة الوجه من الهوية (مربع ٥١٢) لتكون الصورة الشخصية */
export async function faceImageFrom(card: Img, faceBox: Rect | null | undefined): Promise<string> {
  return encodeJpeg(faceFromCard(card, faceBox ?? null, 512), 0.9);
}

/** معاينة محلية للقرار (القرار النهائي على الخادم) */
export function previewDecision(typedName: string, read: IdReadResult | null): VerifyResult {
  return verifyRegistration({ typedName, card: read?.card ?? null, roster: ROSTER });
}
