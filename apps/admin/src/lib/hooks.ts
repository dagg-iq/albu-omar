import { BackendError, type ChangeTopic } from '@albuomar/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { backend } from './backend';

/** رسالة خطأ عربية مفهومة من أي خطأ */
export function errorText(e: unknown): string {
  if (e instanceof BackendError) return e.message;
  if (e instanceof Error && /[؀-ۿ]/.test(e.message)) return e.message;
  return 'حدث خطأ غير متوقع. حاول مرة أخرى.';
}

export interface Query<T> {
  data: T | undefined;
  error: string | null;
  /** أول تحميل فقط (لا يومض عند إعادة التحميل بعد تغيير) */
  loading: boolean;
  reload: () => Promise<void>;
}

/**
 * يحمّل بيانات من الخادم ويعيد تحميلها تلقائياً عند وصول تغيير في أحد المواضيع (يعادل Realtime).
 * التغييرات المتتابعة تُجمع في إعادة تحميل واحدة.
 */
export function useQuery<T>(fn: () => Promise<T>, deps: readonly unknown[], topics: readonly ChangeTopic[] = []): Query<T> {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const ref = useRef(fn);
  ref.current = fn;
  const seq = useRef(0);
  const run = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const result = await ref.current();
      if (mine !== seq.current) return;
      setData(result);
      setError(null);
    } catch (e) {
      if (mine !== seq.current) return;
      setError(errorText(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const topicKey = topics.join(',');
  useEffect(() => {
    if (!topicKey) return;
    const wanted = new Set(topicKey.split(',') as ChangeTopic[]);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = backend.subscribe((t) => {
      if (!wanted.has(t) || timer) return;
      timer = setTimeout(() => {
        timer = null;
        void run();
      }, 30);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [topicKey, run]);

  return { data, error, loading, reload: run };
}

/** قيمة تتأخر قليلاً (للبحث أثناء الكتابة) */
export function useDebounced<T>(value: T, ms = 150): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** يحفظ قيمة في localStorage */
export function useStored<T extends string>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => (localStorage.getItem(key) as T | null) ?? initial);
  const set = useCallback((x: T) => {
    localStorage.setItem(key, x);
    setV(x);
  }, [key]);
  return [v, set];
}
