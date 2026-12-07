import { router } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/components/icon';
import { PressScale, tap } from '@/components/motion';
import { T } from '@/components/ui';
import { useTheme } from './theme';

/** إشعار داخل التطبيق (أعلى الشاشة): يظهر عند وصول إشعار والتطبيق مفتوح، أو لتأكيد عملية */
export interface ToastInput { title: string; body?: string; icon?: IconName; link?: string | null; tone?: 'ok' | 'info' | 'error' }
interface Toast extends ToastInput { id: number }

let current: Toast | null = null;
let n = 0;
const ls = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

export function toast(t: ToastInput) {
  current = { ...t, id: ++n };
  ls.forEach((l) => l());
  tap(t.tone === 'error' ? 'medium' : 'success');
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    current = null;
    ls.forEach((l) => l());
  }, 4200);
}

export function Toasts() {
  const t = useSyncExternalStore((cb) => { ls.add(cb); return () => { ls.delete(cb); }; }, () => current);
  return t ? <ToastView key={t.id} t={t} /> : null;
}

function ToastView({ t }: { t: Toast }) {
  const { c, status } = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => () => undefined, []);
  const color = t.tone === 'error' ? status.unpaid.ink : t.tone === 'ok' ? status.paid.ink : c.accent;
  return (
    <Animated.View entering={FadeInUp.duration(200)} exiting={FadeOutUp.duration(160)}
      style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, zIndex: 90, alignItems: 'center' }}>
      <PressScale
        scaleTo={0.98}
        onPress={() => {
          current = null;
          ls.forEach((l) => l());
          if (t.link) router.push(t.link as never);
        }}
        style={{
          width: '100%', maxWidth: 520, flexDirection: 'row', gap: 12, alignItems: 'center', padding: 14, borderRadius: 20,
          backgroundColor: c.card, borderWidth: 1, borderColor: c.line,
          shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6,
        }}>
        <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={t.icon ?? (t.tone === 'error' ? 'info' : 'bell')} size={21} color={color} />
        </View>
        <View style={{ flex: 1 }}>
          <T weight="bold" size={15} lines={1}>{t.title}</T>
          {t.body ? <T dim size={13} lines={2}>{t.body}</T> : null}
        </View>
      </PressScale>
    </Animated.View>
  );
}
