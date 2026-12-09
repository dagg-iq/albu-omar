import type { ChangeDetail, ChangeTopic } from '@albuomar/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './backend';

export interface LoadOptions {
  /** يُعاد التحميل بصمت عند تغيّر هذه المواضيع (Realtime) */
  topics?: ChangeTopic[];
  /** تجاهل بعض التغييرات (مثلاً: تفاعل على رسالة لا يغيّر قائمة المحادثات) */
  ignore?: (topic: ChangeTopic, detail?: ChangeDetail) => boolean;
}

/** تحميل بيانات مع سحب للتحديث، وإعادة تحميل صامتة عند وصول تغيير من الخادم */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = [], opts: LoadOptions = {}) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const alive = useRef(true);
  const hasData = useRef(false);
  const gen = useRef(0);

  const run = useCallback(async (mode: 'load' | 'refresh' | 'silent') => {
    const g = gen.current;
    if (mode === 'refresh') setRefreshing(true);
    if (mode === 'load' && !hasData.current) setLoading(true);
    try {
      const result = await fnRef.current();
      if (alive.current && g === gen.current) {
        hasData.current = true;
        setData(result);
        setError(null);
      }
    } catch (e) {
      if (alive.current && g === gen.current && !hasData.current) setError(e instanceof Error ? e.message : 'حدث خطأ');
    } finally {
      if (alive.current && g === gen.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    gen.current += 1;
    hasData.current = false;
    setError(null);
    run('load');
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const topics = opts.topics?.join(',') ?? '';
  const ignoreRef = useRef(opts.ignore);
  ignoreRef.current = opts.ignore;
  useEffect(() => {
    if (!topics) return;
    const wanted = new Set(topics.split(','));
    let t: ReturnType<typeof setTimeout> | null = null;
    const off = api().subscribe((topic, detail) => {
      if (!wanted.has(topic) || ignoreRef.current?.(topic, detail)) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => alive.current && run('silent'), 60);
    });
    return () => {
      off();
      if (t) clearTimeout(t);
    };
  }, [topics, run]);

  return {
    data,
    setData,
    error,
    loading,
    refreshing,
    reload: () => run('silent'),
    refresh: () => run('refresh'),
  };
}
