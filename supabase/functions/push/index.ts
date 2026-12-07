// يستقبل إدراج notifications أو messages من مشغّل pg_net (migration ٧) ويرسل الإشعار لأجهزة المعنيين:
// fcm ← Firebase (أندرويد)، webpush ← VAPID (آيفون PWA والمتصفح)، expo ← Expo Push (احتياطي).
// الحماية: الترويسة x-webhook-secret = السر PUSH_WEBHOOK_SECRET (نفس القيمة في private.settings.push_secret).
import { json } from '../_shared/cors.ts';
import { sendFcm, type PushMessage } from '../_shared/fcm.ts';
import { sendWebPush } from '../_shared/webpush.ts';
import { admin } from '../_shared/supabase.ts';

interface Token { profile_id: string; token: string; kind: 'fcm' | 'webpush' | 'expo' }

async function sendPush(profileIds: string[], title: string, body: string, data: Record<string, unknown>, channelId = 'default', tag?: string) {
  if (!profileIds.length) return;
  const tokens: Token[] = [];
  for (let i = 0; i < profileIds.length; i += 200) {
    const { data: rows } = await admin.from('push_tokens').select('profile_id, token, kind').in('profile_id', profileIds.slice(i, i + 200));
    tokens.push(...((rows ?? []) as Token[]));
  }
  const msg = (t: Token): PushMessage => ({ token: t.token, title, body, data, channelId, tag });
  const dead = [
    ...(await sendFcm(tokens.filter((t) => t.kind === 'fcm').map(msg)).catch((e) => (console.error(e), [] as string[]))),
    ...(await sendWebPush(tokens.filter((t) => t.kind === 'webpush').map(msg)).catch((e) => (console.error(e), [] as string[]))),
  ];
  const expo = tokens.filter((t) => t.kind === 'expo');
  for (let i = 0; i < expo.length; i += 100) {
    const batch = expo.slice(i, i + 100);
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(batch.map((t) => ({ to: t.token, title, body, data, sound: 'default', channelId }))),
    }).catch(() => null);
    const out = await res?.json().catch(() => null);
    (out?.data ?? []).forEach((r: { status: string; details?: { error?: string } }, j: number) => {
      if (r.status === 'error' && r.details?.error === 'DeviceNotRegistered') dead.push(batch[j]!.token);
    });
  }
  if (dead.length) await admin.from('push_tokens').delete().in('token', dead);
}

/** من يصله إشعار رسالة في محادثة (عدا المرسل) */
async function audience(conversationId: string, senderId: string): Promise<{ ids: string[]; kind: string; title: string }> {
  const { data: conv } = await admin.from('conversations').select('id, kind, title, branch').eq('id', conversationId).single();
  if (!conv) return { ids: [], kind: '', title: '' };
  let ids: string[] = [];
  if (conv.kind === 'group' || conv.kind === 'direct') {
    const { data } = await admin.from('conversation_members').select('profile_id').eq('conversation_id', conversationId);
    ids = (data ?? []).map((r) => r.profile_id as string);
  } else {
    const { data } = await admin.from('profiles').select('id, role, members(branch)').eq('status', 'approved');
    ids = (data ?? [])
      .filter((p) => conv.kind !== 'branch' || ['owner', 'admin', 'treasurer'].includes(p.role as string) ||
        (p.members as unknown as { branch: string } | null)?.branch === conv.branch)
      .map((p) => p.id as string);
  }
  return { ids: ids.filter((id) => id !== senderId), kind: conv.kind as string, title: conv.title as string };
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('PUSH_WEBHOOK_SECRET');
  if (!secret || req.headers.get('x-webhook-secret') !== secret) return json({ error: 'unauthorized' }, 401);
  const payload = await req.json().catch(() => null);
  if (payload?.type !== 'INSERT') return json({ ok: true });
  const r = payload.record;

  if (payload.table === 'notifications') {
    const channel = r.kind === 'chat' ? 'chat' : r.kind === 'due' || r.kind === 'reminder' ? 'dues' : 'default';
    await sendPush([r.profile_id], r.title, String(r.body ?? '').slice(0, 500), { kind: r.kind, link: r.link, id: r.id }, channel);
  }

  if (payload.table === 'messages' && r.kind !== 'system') {
    const [{ ids, kind, title }, { data: sender }] = await Promise.all([
      audience(r.conversation_id, r.sender_id),
      admin.from('profiles').select('display_name').eq('id', r.sender_id).single(),
    ]);
    const name = sender?.display_name ?? 'رسالة جديدة';
    const preview = r.kind === 'voice' ? 'رسالة صوتية' : r.kind === 'image' ? 'صورة' : String(r.body ?? '').trim();
    await sendPush(ids, kind === 'direct' ? name : title, (kind === 'direct' ? preview : `${name}: ${preview}`).slice(0, 500),
      { kind: 'chat', link: `/chat/${r.conversation_id}`, conversation_id: r.conversation_id }, kind === 'announcements' ? 'default' : 'chat', r.conversation_id);
  }
  return json({ ok: true });
});
