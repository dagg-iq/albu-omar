import AsyncStorage from '@react-native-async-storage/async-storage';
import { MockBackend, type Backend, type MockState } from '@albuomar/shared';
import * as Updates from 'expo-updates';
import { DevSettings, Platform } from 'react-native';

/**
 * مصدر البيانات الوحيد للتطبيق. الآن: خادم تجريبي في الذاكرة يُحفظ على الجهاز (حتى تبقى التجربة بعد إعادة الفتح).
 * المرحلة الأخيرة: إن وُجد EXPO_PUBLIC_SUPABASE_URL يُستعمل SupabaseBackend بنفس الواجهة (الشاشات لا تتغير).
 */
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
