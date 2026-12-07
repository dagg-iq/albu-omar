import { Switch, View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { T } from './ui';

export function Toggle({ title, subtitle, value, onChange, disabled }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
      <View style={{ flex: 1 }}>
        <T weight="bold" size={16}>{title}</T>
        {subtitle ? <T dim size={13}>{subtitle}</T> : null}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: c.accent, false: c.line }} thumbColor="#FFFFFF" accessibilityLabel={title} />
    </View>
  );
}
