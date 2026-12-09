import { normalizePhone, pinProblem } from '@albuomar/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { PinInput } from '@/components/pin-input';
import { RegSteps } from '@/components/reg-steps';
import { Button, Card, Field, Header, Screen, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { getReg, resetReg, useReg } from '@/lib/registration';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { errorText } from '@/lib/util';

export default function Credentials() {
  const { c, status } = useTheme();
  const reg = useReg();
  const { refresh } = useSession();
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [stage, setStage] = useState<'pin' | 'confirm'>('pin');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (confirm: string) => {
    setErr(null);
    if (!normalizePhone(phone)) return setErr('اكتب رقم هاتفك كاملاً، مثل 07701234567');
    if (confirm !== pin) {
      setPin2('');
      return setErr('الرمزان غير متطابقين، أعد كتابة التأكيد.');
    }
    const r = getReg();
    if (!r.typedName) return router.replace('/name');
    setBusy(true);
    try {
      const out = await api().register({
        typedName: r.typedName,
        phone,
        pin,
        card: r.read?.card ?? null,
        cardImage: r.cardImage,
        faceImage: r.faceImage,
        faceSmall: r.faceSmall,
      });
      await refresh();
      resetReg();
      router.replace(out.profile.status === 'approved' ? '/' : '/pending');
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const onPin = (v: string) => {
    setPin(v);
    setErr(null);
    if (v.length === 6) {
      const p = pinProblem(v);
      if (p) return setErr(p);
      setStage('confirm');
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="حسابك" subtitle={`تسجيل ${reg.typedName || ''}`.trim()} />
      <RegSteps at={3} />
      <Field
        label="رقم الهاتف"
        value={phone}
        onChangeText={(v) => { setPhone(v); setErr(null); }}
        keyboardType="phone-pad"
        placeholder="07XXXXXXXXX"
        autoComplete="tel"
        maxLength={16}
        style={{ textAlign: 'left', writingDirection: 'ltr' }}
        hint="تدخل به للتطبيق، ويظهر للمسؤولين فقط."
      />
      {stage === 'pin' ? (
        <View style={{ gap: 8 }}>
          <T weight="bold" size={14}>اختر رمزاً سرياً من ٦ أرقام</T>
          <PinInput value={pin} onChange={onPin} />
          <T dim size={12}>لا تستعمل أرقاماً متكررة أو متسلسلة، ولا تخبر به أحداً.</T>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <T weight="bold" size={14}>أكّد الرمز السري</T>
          <PinInput value={pin2} autoFocus onChange={(v) => { setPin2(v); setErr(null); if (v.length === 6) submit(v); }} />
          <Button title="تغيير الرمز" variant="ghost" small onPress={() => { setStage('pin'); setPin(''); setPin2(''); }} />
        </View>
      )}
      {err ? <T size={14} color={status.unpaid.ink} center>{err}</T> : null}
      <View style={{ flex: 1 }} />
      <Card tone="soft">
        <T size={13} color={c.softInk}>
          بالضغط على «إنشاء الحساب» توافق على أن يطّلع الشيخ والمسؤولون على صورة هويتك للتحقق فقط. صورتك الشخصية تُؤخذ من الهوية، ويمكنك تغييرها لاحقاً.
        </T>
      </Card>
      <Button title="إنشاء الحساب" icon="check" loading={busy} disabled={stage !== 'confirm' || pin2.length !== 6} onPress={() => submit(pin2)} />
    </Screen>
  );
}
