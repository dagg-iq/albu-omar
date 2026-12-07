import { type Session } from '@albuomar/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './backend';

interface SessionValue {
  /** undefined = لم يُعرف بعد */
  session: Session | null | undefined;
  refresh: () => Promise<Session | null>;
  signIn: (phone: string, pin: string) => Promise<Session>;
  signOut: () => Promise<void>;
  setSession: (s: Session | null) => void;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  const refresh = useCallback(async () => {
    try {
      const s = await api().session();
      setSession(s);
      return s;
    } catch {
      setSession(null);
      return null;
    }
  }, []);

  useEffect(() => {
    refresh();
    // تغيّر الحساب (قبول، دور جديد، إيقاف) يُحدّث الجلسة فوراً
    return api().subscribe((t) => {
      if (t === 'profiles' || t === 'verifications') refresh();
    });
  }, [refresh]);

  const value = useMemo<SessionValue>(() => ({
    session,
    refresh,
    setSession,
    signIn: async (phone, pin) => {
      const s = await api().signIn(phone, pin);
      setSession(s);
      return s;
    },
    signOut: async () => {
      await api().signOut();
      setSession(null);
    },
  }), [session, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside provider');
  return v;
}

/** الجلسة المؤكدة داخل الأقسام (بعد الدخول والموافقة) */
export function useMe(): Session {
  const { session } = useSession();
  if (!session) throw new Error('no session');
  return session;
}
