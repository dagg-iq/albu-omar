import { ThemeProvider, DarkTheme, DefaultTheme, Stack, router, useSegments } from 'expo-router';
import type { ErrorBoundaryProps } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { I18nManager, Platform, ScrollView, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Intro } from '@/components/intro';
import { PortalProvider } from '@/components/portal';
import { UpdateSheet } from '@/components/update-sheet';
import { AppLock } from '@/components/app-lock';
import { initBackend } from '@/lib/backend';
import { DialogHost } from '@/lib/dialog';
import { SessionProvider, useSession } from '@/lib/session';
import { AppThemeProvider, fontAssets, useTheme } from '@/lib/theme';
import { Toasts } from '@/lib/toast';
import { registerServiceWorker } from '@/lib/web-push';

// التطبيق عربي بالكامل: من اليمين لليسار
if (Platform.OS !== 'web') {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(true);
  I18nManager.swapLeftAndRightInRTL(true);
} else if (typeof document !== 'undefined') {
  document.documentElement.dir = 'rtl';
  document.documentElement.lang = 'ar';
  // عامل الخدمة: الإشعارات + الفتح بلا إنترنت (نسخة الويب/الآيفون)
  registerServiceWorker();
}

SplashScreen.preventAutoHideAsync().catch(() => {});
// شبكة أمان: لا تبقى شاشة البداية أكثر من ١٠ ثوانٍ مهما حدث
setTimeout(() => SplashScreen.hideAsync().catch(() => {}), 10000);

/** بدل التجمد: نعرض الخطأ بوضوح مع زر إعادة المحاولة */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 28, gap: 14, backgroundColor: '#F6F3EC' }}>
      <Text style={{ fontSize: 24, fontWeight: '700', color: '#141210', textAlign: 'center' }}>حدث خطأ غير متوقع</Text>
      <Text selectable style={{ fontSize: 13, color: '#5E5A52', textAlign: 'left', writingDirection: 'ltr' }}>{error.message}</Text>
      <Text onPress={retry} style={{ fontSize: 17, fontWeight: '700', color: '#0F4C3A', textAlign: 'center', padding: 12 }}>إعادة المحاولة</Text>
    </ScrollView>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const [backendReady, setBackendReady] = useState(false);
  useEffect(() => {
    initBackend().then(() => setBackendReady(true));
  }, []);
  // إذا فشل تحميل الخط نكمل بخط النظام بدل التجمد
  if ((!fontsLoaded && !fontError) || !backendReady) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppThemeProvider>
          <SessionProvider>
            <Navigator />
          </SessionProvider>
        </AppThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** المسارات المفتوحة بلا دخول */
const PUBLIC = new Set(['welcome', 'login', 'name', 'scan-id', 'verify', 'credentials', 'install-ios']);

function Navigator() {
  const [introDone, setIntroDone] = useState(false);
  const { session } = useSession();
  const { c, dark } = useTheme();
  const segments = useSegments();
  const ready = session !== undefined;

  // بوابة الدخول: إلى أين يذهب المستخدم حسب حالته
  useEffect(() => {
    if (!ready) return;
    const hide = setTimeout(() => SplashScreen.hideAsync().catch(() => {}), 250);
    const segs = segments as string[];
    const group = segs[0];
    const page = segs[1] ?? '';
    if (!session) {
      if (group !== '(auth)' || !PUBLIC.has(page)) router.replace('/welcome');
    } else if (session.profile.status !== 'approved') {
      if (page !== 'pending') router.replace('/pending');
    } else if (group === '(auth)') {
      router.replace('/');
    }
    return () => clearTimeout(hide);
  }, [ready, session, segments]);

  const approved = session?.profile.status === 'approved';
  const navTheme = {
    ...(dark ? DarkTheme : DefaultTheme),
    colors: { ...(dark ? DarkTheme : DefaultTheme).colors, background: c.bg, card: c.card, text: c.ink, border: c.line, primary: c.accent },
  };

  return (
    <ThemeProvider value={navTheme}>
      <PortalProvider>
        <StatusBar style={dark ? 'light' : 'dark'} />
        {!ready ? <View style={{ flex: 1, backgroundColor: c.bg }} /> : (
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'ios_from_left' }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
            <Stack.Screen name="collect" options={{ animation: 'fade_from_bottom' }} />
            <Stack.Screen name="receipt/[id]" options={{ animation: 'fade_from_bottom' }} />
          </Stack>
        )}
        <UpdateSheet enabled={ready && introDone && approved} />
        {ready && approved ? <AppLock /> : null}
        <Toasts />
        {!introDone ? <Intro ready={ready} onDone={() => setIntroDone(true)} /> : null}
        <DialogHost />
      </PortalProvider>
    </ThemeProvider>
  );
}
