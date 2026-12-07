import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

/**
 * التحديث الصغير في الخلفية (OTA): يُنزَّل الكود المتغيّر فقط بصمت، ويُطبَّق عند الفتح التالي،
 * أو فوراً بزر «أعد التشغيل» إن رغب الفرد. لا يعمل في وضع التطوير ولا على الويب (الويب يتحدث وحده).
 */
export function useOtaUpdate() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) return;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const r = await Updates.checkForUpdateAsync();
        if (r.isAvailable) {
          const f = await Updates.fetchUpdateAsync();
          if (f.isNew) setReady(true);
        }
      } catch {
        // بلا إنترنت أو الخادم غير متاح: نحاول لاحقاً
      } finally {
        busy = false;
      }
    };
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, []);
  return { ready, apply: () => Updates.reloadAsync().catch(() => {}) };
}

export const otaInfo = () => ({
  enabled: Platform.OS !== 'web' && Updates.isEnabled,
  updateId: Updates.updateId ?? null,
  channel: Updates.channel ?? null,
  createdAt: Updates.createdAt ? Updates.createdAt.toISOString() : null,
  runtimeVersion: Updates.runtimeVersion ?? null,
});
