import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import type * as NotificationsModule from 'expo-notifications';
import { Platform } from 'react-native';
import { onWebNotificationTap, subscribeWebPush } from './web-push';

/**
 * الإشعارات الفورية. مكتبة الإشعارات لا تعمل داخل Expo Go على أندرويد ومجرد استيرادها يوقف التطبيق،
 * لذلك تُحمَّل عند الحاجة فقط. رمز الجهاز (FCM) يُسجَّل في الخادم بعد كل منح للإذن.
 */
const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let cached: typeof NotificationsModule | null | undefined;
export function notifications(): typeof NotificationsModule | null {
  if (cached !== undefined) return cached;
  if (isExpoGo || Platform.OS === 'web') {
    cached = null;
    return cached;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require('expo-notifications') as typeof NotificationsModule;
    cached.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }),
    });
  } catch {
    cached = null;
  }
  return cached;
}

export async function setupChannels() {
  const N = notifications();
  if (!N || Platform.OS !== 'android') return;
  await N.setNotificationChannelAsync('dues', { name: 'المبالغ والمناسبات', importance: N.AndroidImportance.MAX, enableVibrate: true });
  await N.setNotificationChannelAsync('default', { name: 'الأخبار والتنبيهات', importance: N.AndroidImportance.HIGH });
  await N.setNotificationChannelAsync('chat', { name: 'الرسائل', importance: N.AndroidImportance.HIGH });
}

const DOWNLOAD_CHANNEL = 'app-update';
const DOWNLOAD_ID = 'app-update-progress';

/** إشعار تقدم تحميل التحديث (يُحدَّث في مكانه، وصامت). done = اكتمل أو فشل ← تنبيه مرة واحدة */
export async function notifyDownload(title: string, body: string, done: boolean) {
  const N = notifications();
  if (!N || Platform.OS !== 'android') return;
  try {
    const { status } = await N.getPermissionsAsync();
    if (status !== 'granted') return;
    const channel = done ? `${DOWNLOAD_CHANNEL}-done` : DOWNLOAD_CHANNEL;
    await N.setNotificationChannelAsync(channel, { name: done ? 'نتيجة تحميل التحديث' : 'تحميل التحديثات', importance: done ? N.AndroidImportance.HIGH : N.AndroidImportance.LOW, showBadge: false });
    await N.scheduleNotificationAsync({
      identifier: DOWNLOAD_ID,
      content: { title, body, sticky: !done, autoDismiss: done, data: { url: '/about' } },
      trigger: { channelId: channel },
    });
  } catch { /* الإشعار تحسين فقط */ }
}

export type PushResult = 'ok' | 'denied' | 'unsupported' | 'needs-install' | 'error' | 'disabled';
const OFF_KEY = 'albuomar.push.off';

export async function pushDisabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(OFF_KEY).catch(() => null)) === '1';
}
export async function setPushDisabled(off: boolean) {
  await AsyncStorage.setItem(OFF_KEY, off ? '1' : '0');
}

/** يطلب الإذن، ويعيد رمز الجهاز (FCM) بعد تسجيله في الخادم لحساب المستخدم الحالي */
export async function registerPush(opts: { auto?: boolean } = {}): Promise<{ result: PushResult; token?: string }> {
  if (Platform.OS === 'web') {
    if (opts.auto && (await pushDisabled())) return { result: 'disabled' };
    const r = await subscribeWebPush(!!opts.auto);
    if (r.token) {
      const { api } = await import('./backend');
      await api().registerPushToken(r.token, 'web').catch(() => {});
    }
    return r;
  }
  const N = notifications();
  if (!N || !Device.isDevice) return { result: 'unsupported' };
  if (opts.auto && (await pushDisabled())) return { result: 'disabled' };
  try {
    await setupChannels();
    let { status } = await N.getPermissionsAsync();
    if (status !== 'granted') status = (await N.requestPermissionsAsync()).status;
    if (status !== 'granted') return { result: 'denied' };
    const t = await N.getDevicePushTokenAsync().catch(() => null);
    const token = t ? String(t.data) : undefined;
    if (token) {
      const { api } = await import('./backend');
      await api().registerPushToken(token, Platform.OS === 'ios' ? 'ios' : 'android').catch(() => {});
    }
    return { result: 'ok', token };
  } catch {
    return { result: 'error' };
  }
}

/** ضغط إشعار ← المسار المكتوب فيه */
export function onNotificationTap(go: (url: string) => void): () => void {
  if (Platform.OS === 'web') return onWebNotificationTap(go);
  const N = notifications();
  if (!N) return () => {};
  const sub = N.addNotificationResponseReceivedListener((r) => {
    const url = r.notification.request.content.data?.url;
    if (typeof url === 'string') go(url);
  });
  return () => sub.remove();
}
