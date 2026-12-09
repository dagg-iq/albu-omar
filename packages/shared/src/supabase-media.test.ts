import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { SupabaseBackend } from './supabase-backend';

/** عميل Supabase مزيّف: يكفي لاختبار رفع الوسائط وروابطها المؤقتة دون خادم */
function fakeClient() {
  const calls = { signed: [] as string[][], uploads: [] as string[], rpc: [] as [string, Record<string, unknown>][], channels: 0 };
  const rows = [
    { id: 'm1', conversation_id: 'c', sender_id: 'p', kind: 'image', body: '', media_url: 'chat:c/p/a.jpg', created_at: '2026-01-01T10:00:00Z', reactions: {} },
    { id: 'm2', conversation_id: 'c', sender_id: 'p', kind: 'voice', body: '', media_url: 'chat:c/p/v.m4a', created_at: '2026-01-01T10:01:00Z', reactions: {} },
    { id: 'm3', conversation_id: 'c', sender_id: 'p', kind: 'image', body: '', media_url: 'chat:c/p/old.jpg', created_at: '2026-01-01T10:02:00Z', reactions: {} },
  ];
  const channel = { on: () => channel, subscribe: () => channel };
  const sb = {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), getSession: async () => ({ data: { session: { user: { id: 'p' } } } }) },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.rpc.push([fn, args]);
      if (fn === 'send_message') return { data: { ...rows[0], id: 'm9', media_url: args.p_media_url }, error: null };
      return { data: rows, error: null };
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => {
          calls.signed.push(paths);
          // old.t.jpg غير موجودة (رسالة قديمة بلا معاينة)
          return { data: paths.map((p) => (p.endsWith('old.t.jpg') ? { path: p, signedUrl: null, error: 'not found' } : { path: p, signedUrl: `https://s/${p}?token=${calls.signed.length}`, error: null })), error: null };
        },
        upload: async (path: string) => { calls.uploads.push(path); return { error: null }; },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x/storage/v1/object/public/avatars/${path}` } }),
      }),
    },
    channel: () => { calls.channels++; return channel; },
    removeChannel: async () => {},
  };
  return { sb: sb as unknown as SupabaseClient, calls };
}

describe('SupabaseBackend: الوسائط على الخطة المجانية', () => {
  it('المعاينة للصور فقط، والكاملة بمفتاح ثابت، ورسالة قديمة بلا معاينة تعرض الكاملة', async () => {
    const { sb } = fakeClient();
    const [img, voice, old] = await new SupabaseBackend(sb).listMessages('c');
    expect(img!.mediaKey).toBe('chat:c/p/a.jpg');
    expect(img!.thumbKey).toBe('chat:c/p/a.t.jpg');
    expect(img!.thumbUrl).toContain('c/p/a.t.jpg');
    expect(voice!.thumbUrl).toBeNull();
    expect(old!.thumbUrl).toBeNull();
    expect(old!.mediaUrl).toContain('c/p/old.jpg');
  });
  it('الرابط المؤقت نفسه يُعاد ما دام صالحاً (لا إعادة تنزيل)', async () => {
    const { sb, calls } = fakeClient();
    const b = new SupabaseBackend(sb);
    const first = await b.listMessages('c');
    const second = await b.listMessages('c');
    expect(second[0]!.mediaUrl).toBe(first[0]!.mediaUrl);
    // الطلب الثاني لا يوقّع إلا ما فشل أول مرة (المعاينة غير الموجودة)
    expect(calls.signed[1]).toEqual(['c/p/old.t.jpg']);
  });
  it('جلب الأحدث أو رسائل محددة يمرّر المعاملات للخادم', async () => {
    const { sb, calls } = fakeClient();
    const b = new SupabaseBackend(sb);
    await b.listMessages('c', undefined, { after: '2026-01-01T10:00:00Z' });
    await b.listMessages('c', undefined, { ids: ['m1'] });
    expect(calls.rpc[0]).toEqual(['list_messages', { p_conv: 'c', p_before: null, p_after: '2026-01-01T10:00:00Z', p_ids: null }]);
    expect(calls.rpc[1]![1]).toMatchObject({ p_ids: ['m1'], p_after: null });
  });
  it('إرسال صورة يرفع الكاملة ومعاينتها بجانبها', async () => {
    const { sb, calls } = fakeClient();
    await new SupabaseBackend(sb).sendMessage('c', { body: '', kind: 'image', mediaUrl: 'data:image/jpeg;base64,AAAA', thumbUrl: 'data:image/jpeg;base64,BBBB' });
    expect(calls.uploads).toHaveLength(2);
    expect(calls.uploads[1]).toBe(calls.uploads[0]!.replace(/\.jpg$/, '.t.jpg'));
  });
  it('قناة Realtime واحدة لكل الشاشات', () => {
    const { sb, calls } = fakeClient();
    const b = new SupabaseBackend(sb);
    const offs = [b.subscribe(() => {}), b.subscribe(() => {}), b.subscribe(() => {})];
    expect(calls.channels).toBe(1);
    offs.forEach((off) => off());
    b.subscribe(() => {});
    expect(calls.channels).toBe(2);
  });
});
