import * as Linking from 'expo-linking';
import { Pressable, View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { Icon, LogoMark, type IconName } from './icon';
import { T } from './ui';

const DEVELOPER_LINKS: { icon: IconName; label: string; url: string; color: string }[] = [
  { icon: 'whatsapp', label: 'واتساب', url: 'https://wa.me/9647771821250', color: '#25D366' },
  { icon: 'telegram', label: 'تلغرام', url: 'https://t.me/dagg_iq', color: '#229ED9' },
  { icon: 'instagram', label: 'إنستغرام', url: 'https://instagram.com/tiipf', color: '#E1306C' },
  { icon: 'facebook', label: 'فيسبوك', url: 'https://www.facebook.com/mohammed.al.ahmed.23957', color: '#1877F2' },
];

/** بطاقة صانع التطبيق — نفس تصميم «سعي» بألوان البو عمر (بلا ذكر «سعي») */
export function DeveloperCard() {
  const { c } = useTheme();
  return (
    <View style={{ borderRadius: 22, overflow: 'hidden', borderWidth: 1, borderColor: c.line, backgroundColor: c.card, width: '100%', maxWidth: 420, alignSelf: 'center' }}>
      <View style={{ backgroundColor: c.heroBg, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 28, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <T size={12} color={c.heroInk2}>صانع التطبيق</T>
          <T display size={22} color={c.heroInk}>محمد حازم احمد</T>
        </View>
        <View style={{ width: 54, height: 54, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
          <LogoMark size={34} ink={c.heroInk} dot={c.heroInk2} />
        </View>
      </View>
      <View style={{ marginTop: -14, marginHorizontal: 12, borderRadius: 16, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, paddingVertical: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="heart" size={16} color={c.accent} />
        <T size={12} weight="bold" style={{ flex: 1 }}>من أبناء البو عمر · صنع تطبيق «البو عمر» لعشيرته</T>
      </View>
      <View style={{ padding: 12, gap: 8 }}>
        <T dim size={12}>عندك فكرة أو وجدت خطأ؟ راسلني مباشرة:</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {DEVELOPER_LINKS.map((l) => (
            <Pressable key={l.url} onPress={() => Linking.openURL(l.url).catch(() => {})} accessibilityRole="link" accessibilityLabel={l.label}
              style={({ pressed }) => ({ flexGrow: 1, flexBasis: '45%', flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 12, borderRadius: 14,
                backgroundColor: `${l.color}1A`, borderWidth: 1, borderColor: `${l.color}40`, opacity: pressed ? 0.7 : 1 })}>
              <View style={{ width: 28, height: 28, borderRadius: 9, backgroundColor: l.color, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={l.icon} size={16} color="#FFFFFF" />
              </View>
              <T size={14} weight="bold">{l.label}</T>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}
