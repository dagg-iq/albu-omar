import { isStaff, type Role, type Session } from '@albuomar/shared';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { backend } from './backend';

interface AuthValue {
  ready: boolean;
  session: Session | null;
  /** دخل بحساب ليس للمسؤولين (فرد أو مسؤول أسرة) */
  denied: Role | null;
  signIn: (phone: string, pin: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** الشيخ والمدير: الإعدادات وتعيين الأدوار */
  isAdmin: boolean;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [denied, setDenied] = useState<Role | null>(null);

  useEffect(() => {
    let alive = true;
    backend.session()
      .then(async (s) => {
        if (!alive) return;
        // جلسة محفوظة لحساب غير مسؤول (أو موقوف/غير معتمد): لا تُفتح اللوحة
        if (s && (!isStaff(s.profile.role) || s.profile.status !== 'approved')) {
          await backend.signOut();
          setSession(null);
        } else setSession(s);
      })
      .catch(() => alive && setSession(null))
      .finally(() => alive && setReady(true));
    return () => { alive = false; };
  }, []);

  const signIn = useCallback(async (phone: string, pin: string) => {
    setDenied(null);
    const s = await backend.signIn(phone, pin);
    if (!isStaff(s.profile.role) || s.profile.status !== 'approved') {
      await backend.signOut();
      setDenied(s.profile.role);
      return;
    }
    setSession(s);
  }, []);

  const signOut = useCallback(async () => {
    await backend.signOut();
    setSession(null);
    setDenied(null);
  }, []);

  const role = session?.profile.role;
  return (
    <Ctx.Provider value={{ ready, session, denied, signIn, signOut, isAdmin: role === 'owner' || role === 'admin' }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider missing');
  return v;
}

/** الحساب الحالي (داخل اللوحة: موجود دائماً) */
export function useMe() {
  const { session } = useAuth();
  if (!session) throw new Error('no session');
  return session.profile;
}
