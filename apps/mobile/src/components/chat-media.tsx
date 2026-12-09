import type { ChatMessage } from '@albuomar/shared';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/icon';
import { Portal } from '@/components/portal';
import { T } from '@/components/ui';
import { useTheme } from '@/lib/theme';

/** مصدر صورة بمفتاح ثابت: الهاتف يحفظ الملف مرة واحدة حتى لو تغيّر الرابط المؤقت */
export const keyed = (uri: string, key?: string | null) => (key ? { uri, cacheKey: key } : { uri });

/**
 * صورة في فقاعة الدردشة: المعاينة الصغيرة الحادة (~٥٠ ك.ب) — والكاملة لا تُنزَّل إلا عند الضغط.
 * رسائل قديمة بلا معاينة تعرض الكاملة.
 */
export function ChatImage({ m, mine, onOpen }: { m: ChatMessage; mine: boolean; onOpen: () => void }) {
  const { c } = useTheme();
  const [useFull, setUseFull] = useState(!m.thumbUrl);
  if (!m.mediaUrl) {
    return (
      <View style={{ width: 220, height: 90, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: mine ? 'rgba(255,255,255,0.12)' : c.soft }}>
        <Icon name="image" size={22} color={mine ? c.bubbleMineInk : c.ink3} />
        <T size={12} color={mine ? c.bubbleMineInk : c.ink3}>انتهت مدة حفظ هذه الصورة</T>
      </View>
    );
  }
  const src = useFull || !m.thumbUrl ? keyed(m.mediaUrl, m.mediaKey) : keyed(m.thumbUrl, m.thumbKey);
  return (
    <Pressable onPress={onOpen} accessibilityRole="imagebutton" accessibilityLabel="فتح الصورة">
      <Image source={src} cachePolicy="disk" recyclingKey={m.id} transition={120} onError={() => setUseFull(true)}
        style={{ width: 220, height: 220, borderRadius: 14, backgroundColor: c.soft }} contentFit="cover" />
    </Pressable>
  );
}

/** عارض الصورة الكاملة (١٦٠٠ بكسل): تظهر المعاينة فوراً ثم الكاملة فوقها حين تصل */
export function ImageViewer({ m, onClose }: { m: ChatMessage | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!m || Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [m, onClose]);
  if (!m?.mediaUrl) return null;
  return (
    <Portal>
      <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="إغلاق الصورة">
          <Image source={keyed(m.mediaUrl, m.mediaKey)} placeholder={m.thumbUrl ? keyed(m.thumbUrl, m.thumbKey) : undefined}
            placeholderContentFit="contain" cachePolicy="disk" contentFit="contain" transition={160} style={{ flex: 1 }} />
        </Pressable>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="إغلاق"
          style={{ position: 'absolute', top: insets.top + 10, left: 14, width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" size={22} color="#fff" />
        </Pressable>
      </Animated.View>
    </Portal>
  );
}
