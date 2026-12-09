import { mergeMessages, type ChatMessage } from '@albuomar/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './backend';

/** هامش أمان للرسائل التي كُتبت في نفس اللحظة تقريباً (تُدمج بلا تكرار) */
const OVERLAP_MS = 5000;

/**
 * رسائل محادثة مع تحديث لحظي موفّر للتنزيل (خطة Supabase المجانية):
 *   • رسالة جديدة ← تُجلب الرسائل الأحدث فقط، لا المحادثة كلها.
 *   • تفاعل أو حذف ← تُجلب تلك الرسالة وحدها.
 *   • تغيير بلا تفاصيل ← إعادة تحميل كاملة (احتياط).
 * والروابط المؤقتة للصور تبقى كما هي عند الدمج، فلا يعيد الهاتف تنزيل صورة نزّلها.
 */
export function useChatMessages(id: string) {
  const [data, setData] = useState<ChatMessage[] | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const list = useRef<ChatMessage[]>([]);
  const alive = useRef(true);

  const apply = useCallback((incoming: ChatMessage[]) => {
    if (!alive.current) return;
    list.current = mergeMessages(list.current, incoming);
    setData(list.current);
  }, []);

  const reload = useCallback(async () => {
    try {
      apply(await api().listMessages(id));
    } catch {
      // يبقى المعروض كما هو؛ السحب للتحديث أو العودة للشاشة يعيد المحاولة
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [id, apply]);

  useEffect(() => {
    alive.current = true;
    list.current = [];
    setData(undefined);
    setLoading(true);
    void reload();
    return () => { alive.current = false; };
  }, [reload]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let wantFull = false;
    let wantNew = false;
    const ids = new Set<string>();
    const flush = async () => {
      timer = null;
      const full = wantFull, fresh = wantNew, some = [...ids];
      wantFull = wantNew = false;
      ids.clear();
      try {
        if (full) return void (await reload());
        if (fresh) {
          const last = list.current.at(-1)?.createdAt;
          const after = last ? new Date(Date.parse(last) - OVERLAP_MS).toISOString() : undefined;
          apply(after ? await api().listMessages(id, undefined, { after }) : await api().listMessages(id));
        }
        if (some.length) apply(await api().listMessages(id, undefined, { ids: some }));
      } catch {
        // تفوت هذه الدفعة؛ التالية أو إعادة الفتح تكمل
      }
    };
    const schedule = () => { if (!timer) timer = setTimeout(() => void flush(), 80); };
    const off = api().subscribe((topic, d) => {
      if (topic !== 'chat') return;
      if (!d?.op) { wantFull = true; return schedule(); }
      if (d.op === 'read') return;
      if (d.conversationId && d.conversationId !== id) return;
      const known = !!d.messageId && list.current.some((m) => m.id === d.messageId);
      if (d.op === 'insert') {
        if (known) return;
        wantNew = true;
      } else if (d.messageId) {
        // تفاعل بلا معرّف محادثة: يهمنا فقط إن كانت الرسالة معروضة هنا
        if (!d.conversationId && !known) return;
        ids.add(d.messageId);
      } else return;
      schedule();
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [id, apply, reload]);

  return { data, loading, reload, add: (m: ChatMessage) => apply([m]) };
}
