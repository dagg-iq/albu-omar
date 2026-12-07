// Web Push (VAPID) للآيفون كتطبيق ويب مثبّت (PWA) وللمتصفحات.
// الأسرار: VAPID_PUBLIC_KEY و VAPID_PRIVATE_KEY (من: npx web-push generate-vapid-keys) و VAPID_SUBJECT (mailto:…)
// الرمز المحفوظ في push_tokens.token = اشتراك المتصفح بصيغة JSON ({endpoint, keys:{p256dh, auth}}).
import webpush from 'npm:web-push@3.6.7';
import type { PushMessage } from './fcm.ts';

let ready: boolean | null = null;
function configure(): boolean {
  if (ready !== null) return ready;
  const pub = Deno.env.get('VAPID_PUBLIC_KEY');
  const priv = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!pub || !priv) return (ready = false);
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@albuomar.local', pub, priv);
  return (ready = true);
}

/** يعيد الاشتراكات المنتهية (لحذفها) */
export async function sendWebPush(messages: PushMessage[]): Promise<string[]> {
  if (!messages.length || !configure()) return [];
  const dead: string[] = [];
  await Promise.all(messages.map(async (m) => {
    let sub: { endpoint: string; keys: { p256dh: string; auth: string } };
    try {
      sub = JSON.parse(m.token);
      if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('bad');
    } catch {
      dead.push(m.token);
      return;
    }
    try {
      await webpush.sendNotification(sub, JSON.stringify({ title: m.title, body: m.body, data: m.data, tag: m.tag }), { TTL: 86400, urgency: 'high' });
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) dead.push(m.token);
      else console.error('webpush', status, String(e).slice(0, 300));
    }
  }));
  return dead;
}
