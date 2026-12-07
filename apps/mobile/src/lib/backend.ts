import AsyncStorage from '@react-native-async-storage/async-storage';
import { MockBackend, SupabaseBackend, type Backend, type MockState } from '@albuomar/shared';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { AppState, DevSettings, Platform } from 'react-native';

/**
 * مصدر البيانات الوحيد للتطبيق. الآن: خادم تجريبي في الذاكرة يُحفظ على الجهاز (حتى تبقى التجربة بعد إعادة الفتح).
 * إن وُجد EXPO_PUBLIC_SUPABASE_URL (يُضبط عند بناء APK) يُستعمل SupabaseBackend بنفس الواجهة (الشاشات لا تتغير).
 */
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

async function createSupabase(): Promise<Backend> {
  if (Platform.OS !== 'web') await import('react-native-url-polyfill/auto');
  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  });
  // تجديد الجلسة فقط والتطبيق ظاهر (توصية Supabase للهاتف)
  if (Platform.OS !== 'web') {
    AppState.addEventListener('change', (s) => (s === 'active' ? sb.auth.startAutoRefresh() : sb.auth.stopAutoRefresh()));
  }
  return new SupabaseBackend(sb, { appVersion: Constants.expoConfig?.version ?? '1.0.0' });
}
const KEY = 'albuomar.mock.v1';

let instance: Backend | null = null;
let ready: Promise<Backend> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function persist(state: MockState) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
  }, 300);
}

export function initBackend(): Promise<Backend> {
  if (ready) return ready;
  ready = (async () => {
    if (SUPABASE_URL && SUPABASE_ANON_KEY) {
      instance = await createSupabase();
      return instance;
    }
    let state: MockState | undefined;
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (raw) state = JSON.parse(raw) as MockState;
    } catch {
      state = undefined;
    }
    instance = new MockBackend({ state, latencyMs: 150, onChange: persist });
    return instance;
  })();
  return ready;
}

/** الخادم بعد التهيئة (الجذر ينتظر initBackend قبل عرض أي شاشة) */
export function api(): Backend {
  if (!instance) throw new Error('backend not ready');
  return instance;
}

export const isMock = () => api().kind === 'mock';

/** يمسح البيانات التجريبية ويعيد تشغيل التطبيق ببيانات جديدة */
export async function resetMock() {
  if (saveTimer) clearTimeout(saveTimer);
  await AsyncStorage.removeItem(KEY);
  if (Platform.OS === 'web') {
    window.location.assign('/');
    return;
  }
  await Updates.reloadAsync().catch(() => DevSettings.reload());
}
