import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { LogoMark } from './icon';
import { Button, T } from './ui';

const KEY = 'albuomar.lock';
export const lockEnabled = async () => (await AsyncStorage.getItem(KEY).catch(() => null)) === '1';
export async function setLockEnabled(on: boolean): Promise<boolean> {
  if (on) {
    const ok = await LocalAuthentication.hasHardwareAsync() && await LocalAuthentication.isEnrolledAsync();
    if (!ok) return false;
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'تأكيد القفل بالبصمة', cancelLabel: 'إلغاء' });
    if (!r.success) return false;
  }
  await AsyncStorage.setItem(KEY, on ? '1' : '0');
  return true;
}

/** قفل التطبيق بالبصمة/الوجه (اختياري من الإعدادات): يُطلب عند الفتح وعند العودة بعد دقيقة في الخلفية */
export function AppLock() {
  const { c } = useTheme();
  const [locked, setLocked] = useState(false);
  const leftAt = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'افتح البو عمر', cancelLabel: 'إلغاء' }).catch(() => null);
    if (r?.success) setLocked(false);
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    lockEnabled().then((on) => {
      if (on) {
        setLocked(true);
        unlock();
      }
    });
    const sub = AppState.addEventListener('change', async (s) => {
      if (s === 'background') leftAt.current = Date.now();
      if (s === 'active' && leftAt.current && Date.now() - leftAt.current > 60_000 && (await lockEnabled())) {
        setLocked(true);
        unlock();
      }
    });
    return () => sub.remove();
  }, [unlock]);

  if (!locked) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 95, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 }]}>
      <LogoMark size={72} ink={c.accent} dot={c.goldBright} />
      <T display size={26}>التطبيق مقفل</T>
      <Button title="افتح بالبصمة" icon="lock" onPress={unlock} />
    </View>
  );
}
