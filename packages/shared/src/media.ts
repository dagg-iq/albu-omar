import type { ChatMessage } from './model';

/**
 * أحجام الصور والصوت — قرار محمد (٢٠٢٦-١٢-٠٩): خطة Supabase المجانية، بصور واضحة التفاصيل.
 * الحد الحقيقي في المجاني هو التنزيل الشهري (٥ غيغا)، لذلك:
 *   • صورة الدردشة الكاملة تُنزَّل فقط لمن يفتحها، والفقاعة تعرض معاينة صغيرة حادة.
 *   • صورة الحساب: نسخة كبيرة لصفحة الشخص، ونسخة صغيرة للقوائم والدردشة.
 *   • كل ملف يُنزَّل مرة واحدة لكل هاتف (مفتاح ثابت = مساره في التخزين).
 */
export const MEDIA = {
  /** صورة الدردشة الكاملة: ~٢٥٠–٣٥٠ ك.ب */
  chatImage: { width: 1600, quality: 0.82 },
  /** معاينة الصورة في الفقاعة: ~٤٠–٧٠ ك.ب — حادة على شاشة الهاتف (الفقاعة ٢٢٠ نقطة) */
  chatPreview: { width: 640, quality: 0.72 },
  /** صورة الهوية المحفوظة (للمسؤول فقط) */
  idCard: { width: 1500, quality: 0.88 },
  /** صورة الوجه (الصورة الشخصية) */
  face: { size: 640, quality: 0.9 },
  /** النسخة الصغيرة للقوائم والدردشة (حتى ٥٦ نقطة على الشاشة) */
  faceSmall: { size: 160, quality: 0.85 },
  /** أقصى طول للرسالة الصوتية */
  voiceMaxMs: 180_000,
  /** معدل الصوت: AAC أحادي ~٢٤ ك.ب/ث ≈ ١٨٠ ك.ب للدقيقة، يعمل على أندرويد والآيفون */
  voiceBitRate: 24_000,
} as const;

/** حدود خطة Supabase المجانية (للعرض فقط؛ الخادم يرسل حدوده مع الاستهلاك) */
export const FREE_LIMITS = { dbBytes: 500 * 1024 ** 2, filesBytes: 1024 ** 3, egressBytes: 5 * 1024 ** 3 } as const;
/** نسب التنبيه */
export const STORAGE_ALERTS = [70, 90] as const;

/** مسار المعاينة من مسار الصورة الكاملة: a/b/c.jpg ← a/b/c.t.jpg */
export function thumbPath(path: string): string {
  const i = path.lastIndexOf('.');
  const slash = path.lastIndexOf('/');
  return i > slash ? `${path.slice(0, i)}.t${path.slice(i)}` : `${path}.t`;
}

/** مسار النسخة الصغيرة من صورة الحساب: …/face-x.jpg ← …/face-x.s.jpg */
export function smallAvatarPath(path: string): string {
  const i = path.lastIndexOf('.');
  const slash = path.lastIndexOf('/');
  return i > slash ? `${path.slice(0, i)}.s${path.slice(i)}` : `${path}.s`;
}

/**
 * رابط النسخة الصغيرة لصورة حساب مرفوعة في التخزين (رابط عام ينتهي بـ .jpg).
 * غير ذلك (صورة تجريبية أو data URL أو نسخة صغيرة أصلاً) يُعاد كما هو. الشاشة ترجع للكبيرة إن لم توجد الصغيرة.
 */
export function smallAvatarUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('data:') || !url.includes('/storage/v1/object/public/avatars/')) return url;
  const [base, query] = url.split('?', 2) as [string, string | undefined];
  if (!/\.jpe?g$/i.test(base) || /\.s\.jpe?g$/i.test(base)) return url;
  return smallAvatarPath(base) + (query ? `?${query}` : '');
}

/**
 * دمج رسائل جديدة أو محدَّثة في قائمة المحادثة (الأقدم أولاً): تُستبدل الموجودة بنفس المعرّف، وتُضاف الجديدة بترتيبها.
 * يحفظ الروابط المؤقتة القديمة إن لم يتغير الملف (حتى لا يعيد الهاتف تنزيله).
 */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (!incoming.length) return current;
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) {
    const old = byId.get(m.id);
    byId.set(m.id, old && old.mediaKey && old.mediaKey === m.mediaKey ? { ...m, mediaUrl: old.mediaUrl, thumbUrl: old.thumbUrl } : m);
  }
  return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
}

/** حجم بالبايت ← نص عربي مختصر (ك.ب / م.ب / غ.ب) */
export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(0, Math.round(n / 1024))} ك.ب`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} م.ب`;
  return `${(n / 1024 ** 3).toFixed(n % 1024 ** 3 === 0 ? 0 : 2)} غ.ب`;
}
