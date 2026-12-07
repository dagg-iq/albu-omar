/**
 * الإشعارات في نسخة الويب (آيفون مثبّت على الشاشة الرئيسية، أو متصفح أندرويد/حاسوب) عبر Web Push.
 * - عامل الخدمة public/sw.js يعرض الإشعار ويفتح الصفحة عند الضغط.
 * - الاشتراك (JSON) يُحفظ في الخادم كرمز من نوع webpush، ودالة push ترسل له بمفاتيح VAPID.
 * - الآيفون: الإشعارات تعمل فقط بعد «إضافة إلى الشاشة الرئيسية» (iOS 16.4+)، وطلب الإذن لازم يكون بضغطة من المستخدم.
 */
type PushOutcome = 'ok' | 'denied' | 'unsupported' | 'needs-install' | 'error';

/** مسار نشر نسخة الويب (مثل /app) — يُضبط عند البناء */
export const WEB_BASE = (process.env.EXPO_PUBLIC_WEB_BASE ?? '').replace(/\/+$/, '');
const VAPID = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY ?? '';

const hasWindow = () => typeof window !== 'undefined' && typeof navigator !== 'undefined';

export function isIos(): boolean {
  if (!hasWindow()) return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  if (!hasWindow()) return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

let swReg: Promise<ServiceWorkerRegistration | null> | null = null;

/** يُستدعى مرة عند الإقلاع (نسخة الإنتاج فقط؛ أثناء التطوير يربك إعادة التحميل) */
export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (swReg) return swReg;
  if (!hasWindow() || !('serviceWorker' in navigator) || __DEV__) return (swReg = Promise.resolve(null));
  swReg = navigator.serviceWorker
    .register(`${WEB_BASE}/sw.js`, { scope: `${WEB_BASE}/` })
    .catch(() => null);
  return swReg;
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function webPushAvailable(): boolean {
  return hasWindow() && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!VAPID;
}

/**
 * يشترك ويعيد الاشتراك (JSON) ليُسجَّل في الخادم.
 * auto = عند فتح التطبيق: لا يطلب الإذن (المتصفح يرفض الطلب بلا ضغطة)، فقط يجدّد اشتراكاً مأذوناً من قبل.
 */
export async function subscribeWebPush(auto: boolean): Promise<{ result: PushOutcome; token?: string }> {
  if (!webPushAvailable()) return { result: isIos() && !isStandalone() ? 'needs-install' : 'unsupported' };
  try {
    let perm = Notification.permission;
    if (perm === 'denied') return { result: 'denied' };
    if (perm !== 'granted') {
      if (auto) return { result: 'unsupported' };
      perm = await Notification.requestPermission();
      if (perm !== 'granted') return { result: 'denied' };
    }
    const reg = await Promise.race([
      registerServiceWorker().then((r) => (r ? navigator.serviceWorker.ready : null)),
      new Promise<null>((res) => setTimeout(() => res(null), 10_000)),
    ]);
    if (!reg) return { result: 'unsupported' };
    const sub = (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) }));
    return { result: 'ok', token: JSON.stringify(sub.toJSON()) };
  } catch {
    return { result: 'error' };
  }
}

/** ضغط إشعار والتطبيق مفتوح ← عامل الخدمة يرسل المسار */
export function onWebNotificationTap(go: (url: string) => void): () => void {
  if (!hasWindow() || !('serviceWorker' in navigator)) return () => {};
  const handler = (ev: MessageEvent) => {
    const d = ev.data as { type?: string; url?: unknown } | null;
    if (d?.type === 'albuomar:open' && typeof d.url === 'string') go(d.url);
  };
  navigator.serviceWorker.addEventListener('message', handler);
  return () => navigator.serviceWorker.removeEventListener('message', handler);
}
