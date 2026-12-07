import { DEMO_ACCOUNTS, DEMO_PIN, normalizePhone } from '@albuomar/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { PinInput } from '@/components/pin-input';
import { Button, Card, Chip, Field, Header, Row, Screen, T } from '@/components/ui';
import { isMock } from '@/lib/backend';
import { Alert } from '@/lib/dialog';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { errorText } from '@/lib/util';

export default function Login() {
  const { c, status } = useTheme();
  const { signIn } = useSession();
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const go = async (p = phone, k = pin) => {
    setErr(null);
    if (!normalizePhone(p)) return setErr('اكتب رقم هاتفك كاملاً، مثل 07701234567');
    if (k.length !== 6) return setErr('الرمز السري ٦ أرقام');
    setBusy(true);
    try {
      await signIn(p, k);
      router.replace('/');
    } catch (e) {
      setErr(errorText(e));
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="الدخول" subtitle="برقم هاتفك والرمز السري الذي اخترته عند التسجيل" />
      <Field label="رقم الهاتف" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="07XXXXXXXXX" autoComplete="tel"
        style={{ textAlign: 'left', writingDirection: 'ltr' }} maxLength={16} />
      <View style={{ gap: 8 }}>
        <T weight="bold" size={14}>الرمز السري</T>
        <PinInput value={pin} onChange={(v) => { setPin(v); if (v.length === 6 && normalizePhone(phone)) go(phone, v); }} />
      </View>
      {err ? <T size={14} color={status.unpaid.ink} center>{err}</T> : null}
      <Button title="دخول" onPress={() => go()} loading={busy} />
      <Button title="نسيت الرمز؟" variant="ghost" onPress={() => Alert.alert('نسيت الرمز؟', 'تواصل مع الشيخ أو مسؤول التطبيق ليعيد تعيين رمزك، ثم ادخل بالرمز الجديد وغيّره من الإعدادات.')} />

      {isMock() ? (
        <Card tone="soft" style={{ gap: 10 }}>
          <T weight="bold" size={14} color={c.softInk}>نسخة تجريبية — ادخل بحساب جاهز</T>
          <Row gap={8} style={{ flexWrap: 'wrap' }}>
            {DEMO_ACCOUNTS.map((a) => (
              <Chip key={a.phone} label={a.label} onPress={() => { setPhone(a.phone); setPin(DEMO_PIN); go(a.phone, DEMO_PIN); }} />
            ))}
          </Row>
        </Card>
      ) : null}
    </Screen>
  );
}
