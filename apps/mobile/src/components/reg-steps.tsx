import { View } from 'react-native';
import { T } from '@/components/ui';
import { useTheme } from '@/lib/theme';

const STEPS = ['الاسم', 'الهوية', 'التحقق', 'الحساب'];

/** شريط خطوات التسجيل الأربع */
export function RegSteps({ at }: { at: 0 | 1 | 2 | 3 }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 6 }} accessibilityLabel={`الخطوة ${at + 1} من ٤: ${STEPS[at]}`}>
      {STEPS.map((s, i) => (
        <View key={s} style={{ flex: 1, gap: 6 }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: i <= at ? c.accent : c.line }} />
          <T size={12} weight={i === at ? 'bold' : 'regular'} color={i <= at ? c.ink : c.ink3}>{s}</T>
        </View>
      ))}
    </View>
  );
}
