import { arDigits } from '@albuomar/shared';
import { useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { T } from './ui';

/** إدخال الرمز السري: ٦ خانات كبيرة واضحة (لكبار السن)، ولوحة أرقام النظام */
export function PinInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const { c } = useTheme();
  const ref = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable onPress={() => ref.current?.focus()} accessibilityLabel="الرمز السري" style={{ direction: 'ltr' }}>
      <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center', direction: 'ltr' }}>
        {Array.from({ length: 6 }, (_, i) => {
          const filled = i < value.length;
          const active = focused && i === Math.min(value.length, 5);
          return (
            <View key={i} style={{
              width: 46, height: 56, borderRadius: 14, borderWidth: active ? 2 : 1, borderColor: active ? c.accent : c.line,
              backgroundColor: c.card, alignItems: 'center', justifyContent: 'center',
            }}>
              {filled ? <T display size={24}>{show(value[i]!)}</T> : null}
            </View>
          );
        })}
      </View>
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(t) => onChange(t.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        maxLength={6}
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        secureTextEntry={false}
        caretHidden
        style={{ position: 'absolute', opacity: 0.01, width: '100%', height: '100%' }}
        accessibilityLabel="أدخل الرمز السري"
      />
    </Pressable>
  );
}
// نُظهر نقطة بدل الرقم (الرمز سري)
const show = (_d: string) => arDigits('•');
