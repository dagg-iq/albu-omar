import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Icon } from '@/components/icon';
import { T } from '@/components/ui';
import { isIos, isStandalone } from '@/lib/web-push';
import { useTheme } from '@/lib/theme';

/** آيفون يفتح نسخة الويب من Safari: نرشده لتثبيتها (الإشعارات لا تعمل في الآيفون إلا بعد التثبيت) */
export function InstallHint() {
  const { c } = useTheme();
  const [hidden, setHidden] = useState(false);
  if (Platform.OS !== 'web' || hidden || !isIos() || isStandalone()) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: c.soft }}>
      <Icon name="share" size={22} color={c.accent} />
      <T size={13} color={c.softInk} style={{ flex: 1 }}>
        للتثبيت على الآيفون: اضغط «مشاركة» في أسفل Safari ثم «إضافة إلى الشاشة الرئيسية»، وافتح التطبيق من أيقونته لتصلك الإشعارات.
      </T>
      <Pressable onPress={() => setHidden(true)} hitSlop={10} accessibilityLabel="إخفاء">
        <Icon name="close" size={18} color={c.ink3} />
      </Pressable>
    </View>
  );
}
